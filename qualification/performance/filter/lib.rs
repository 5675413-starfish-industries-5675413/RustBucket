//! Request-local predicates on live JS objects. Never retain handles across calls.
use neon::prelude::*;
use neon::types::buffer::TypedArray;
type ValueRef<'a> = Handle<'a, JsValue>;

enum Test<'a> {
    All(Vec<Self>),
    Any(Vec<Self>),
    Field(Handle<'a, JsString>, Vec<Self>),
    Nested(Handle<'a, JsString>, Vec<Self>),
    Compare(String, ValueRef<'a>, Handle<'a, JsFunction>),
    Never,
}

fn decode<'a>(
    cx: &mut FunctionContext<'a>,
    list: Handle<'a, JsArray>,
    depth: u32,
) -> NeonResult<Vec<Test<'a>>> {
    if depth > 100 {
        return cx.throw_range_error("predicate nesting exceeds plan limit");
    }
    let mut tests = vec![];
    for i in 0..list.len(cx) {
        let node: Handle<JsObject> = list.get(cx, i)?;
        let kind = node.get::<JsString, _, _>(cx, "kind")?.value(cx);
        let key = node.get::<JsString, _, _>(cx, "key")?;
        tests.push(match kind.as_str() {
            "never" => Test::Never,
            "or" | "and" | "field" | "nested" => {
                let children = node.get(cx, "children")?;
                let tests = decode(cx, children, depth + 1)?;
                match kind.as_str() {
                    "or" => Test::Any(tests),
                    "and" => Test::All(tests),
                    "nested" => Test::Nested(key, tests),
                    _ => Test::Field(key, tests),
                }
            }
            _ => Test::Compare(kind, node.get(cx, "operand")?, node.get(cx, "check")?),
        });
    }
    Ok(tests)
}

fn all<'a>(cx: &mut Cx<'a>, tests: &[Test<'a>], x: ValueRef<'a>) -> NeonResult<bool> {
    for test in tests {
        if !test.matches(cx, x)? {
            return Ok(false);
        }
    }
    Ok(true)
}

impl<'a> Test<'a> {
    fn matches(&self, cx: &mut Cx<'a>, x: ValueRef<'a>) -> NeonResult<bool> {
        match self {
            Self::Never => Ok(false),
            Self::All(tests) => all(cx, tests, x),
            Self::Any(tests) => {
                for t in tests {
                    if t.matches(cx, x)? {
                        return Ok(true);
                    }
                }
                Ok(false)
            }
            Self::Field(key, tests) | Self::Nested(key, tests) => {
                let obj = x.downcast_or_throw::<JsObject, _>(cx)?;
                let field: ValueRef = obj.get(cx, *key)?;
                if matches!(self, Self::Nested(..)) {
                    if !field.is_a::<JsObject, _>(cx)
                        || field.is_a::<JsArray, _>(cx)
                        || field.is_a::<JsFunction, _>(cx)
                    {
                        return Ok(true);
                    }
                } else if field.is_a::<JsUndefined, _>(cx) {
                    return Ok(false);
                }
                all(cx, tests, field)
            }
            Self::Compare(op, y, check) => {
                match op.as_str() {
                    "eq" => return Ok(x.strict_equals(cx, *y)),
                    "ne" => return Ok(!x.strict_equals(cx, *y)),
                    "lt" | "lte" | "gt" | "gte" => {
                        if let (Ok(a), Ok(b)) =
                            (x.downcast::<JsNumber, _>(cx), y.downcast::<JsNumber, _>(cx))
                        {
                            let (a, b) = (a.value(cx), b.value(cx));
                            return Ok(match op.as_str() {
                                "lt" => a < b,
                                "lte" => a <= b,
                                "gt" => a > b,
                                _ => a >= b,
                            });
                        }
                    }
                    _ => {}
                }
                // Preserve JS conversions, membership and Unicode string operations.
                let this = cx.undefined();
                Ok(check
                    .call(cx, this, [x])?
                    .downcast_or_throw::<JsBoolean, _>(cx)?
                    .value(cx))
            }
        }
    }
}

fn select(mut cx: FunctionContext) -> JsResult<JsUint32Array> {
    let rows = cx.argument::<JsArray>(0)?;
    let start = cx.argument::<JsNumber>(1)?.value(&mut cx) as u32;
    let list = cx.argument::<JsArray>(2)?;
    let plan = decode(&mut cx, list, 0)?;
    let end = start.saturating_add(4096).min(rows.len(&mut cx));
    let mut selected = Vec::new();
    for base in (start..end).step_by(64) {
        cx.execute_scoped(|mut inner| -> NeonResult<()> {
            for i in base..base.saturating_add(64).min(end) {
                let row = rows.get(&mut inner, i)?;
                if all(&mut inner, &plan, row)? {
                    selected.push(i);
                }
            }
            Ok(())
        })?;
    }
    let mut result = JsUint32Array::new(&mut cx, selected.len())?;
    result.as_mut_slice(&mut cx).copy_from_slice(&selected);
    Ok(result)
}
#[neon::main]
fn main(mut cx: ModuleContext) -> NeonResult<()> {
    cx.export_function("select", select)
}
