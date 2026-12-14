//! JSON Server's predicate evaluator. Operate on live V8 values so strict equality
//! preserves reference identity and strings retain their UTF-16 code units.
use neon::prelude::*;
use std::cmp::Ordering;

type ValueRef<'a> = Handle<'a, JsValue>;
type ObjectRef<'a> = Handle<'a, JsObject>;
type CxRef<'a> = FunctionContext<'a>;

const OPS: [&str; 10] = [
    "lt",
    "lte",
    "gt",
    "gte",
    "eq",
    "ne",
    "in",
    "contains",
    "startsWith",
    "endsWith",
];

fn record<'a>(cx: &mut CxRef<'a>, value: ValueRef<'a>) -> Option<ObjectRef<'a>> {
    if value.is_a::<JsArray, _>(cx) || value.is_a::<JsFunction, _>(cx) {
        return None;
    }
    value.downcast::<JsObject, _>(cx).ok()
}

// Retain ECMAScript's own conversion rules for JSON numbers, strings and arrays.
struct Host<'a> {
    keys: Handle<'a, JsFunction>,
    primitive: Handle<'a, JsFunction>,
    number: Handle<'a, JsFunction>,
    lower: Handle<'a, JsFunction>,
}

fn convert<'a>(
    cx: &mut CxRef<'a>,
    function: Handle<'a, JsFunction>,
    v: ValueRef<'a>,
) -> JsResult<'a, JsValue> {
    let this = cx.undefined();
    function.call(cx, this, [v])
}

impl<'a> Host<'a> {
    fn compare(
        &self,
        cx: &mut CxRef<'a>,
        x: ValueRef<'a>,
        y: ValueRef<'a>,
    ) -> NeonResult<Option<Ordering>> {
        let a = convert(cx, self.primitive, x)?;
        let b = convert(cx, self.primitive, y)?;
        if let (Ok(a), Ok(b)) = (a.downcast::<JsString, _>(cx), b.downcast::<JsString, _>(cx)) {
            return Ok(Some(a.to_utf16(cx).cmp(&b.to_utf16(cx))));
        }
        let num = |cx: &mut CxRef<'a>, v| -> NeonResult<f64> {
            Ok(convert(cx, self.number, v)?
                .downcast_or_throw::<JsNumber, _>(cx)?
                .value(cx))
        };
        Ok(num(cx, a)?.partial_cmp(&num(cx, b)?))
    }

    fn test(
        &self,
        cx: &mut CxRef<'a>,
        op: &str,
        x: ValueRef<'a>,
        y: ValueRef<'a>,
    ) -> NeonResult<bool> {
        use Ordering::*;
        Ok(match op {
            "eq" => x.strict_equals(cx, y),
            "ne" => !x.strict_equals(cx, y),
            "in" => {
                if let Ok(values) = y.downcast::<JsArray, _>(cx) {
                    for i in 0..values.len(cx) {
                        let v: ValueRef = values.get(cx, i)?;
                        if x.strict_equals(cx, v) {
                            return Ok(true);
                        }
                    }
                    false
                } else {
                    x.strict_equals(cx, y)
                }
            }
            "lt" => self.compare(cx, x, y)? == Some(Less),
            "lte" => matches!(self.compare(cx, x, y)?, Some(Less | Equal)),
            "gt" => self.compare(cx, x, y)? == Some(Greater),
            "gte" => matches!(self.compare(cx, x, y)?, Some(Greater | Equal)),
            _ => {
                if !x.is_a::<JsString, _>(cx) {
                    return Ok(false);
                }
                let lower = |cx: &mut CxRef<'a>, v| -> NeonResult<Vec<u16>> {
                    Ok(convert(cx, self.lower, v)?
                        .downcast_or_throw::<JsString, _>(cx)?
                        .to_utf16(cx))
                };
                let s = lower(cx, x)?;
                let pattern = lower(cx, y)?;
                match op {
                    "startsWith" => s.starts_with(&pattern),
                    "endsWith" => s.ends_with(&pattern),
                    _ => pattern.is_empty() || s.windows(pattern.len()).any(|part| part == pattern),
                }
            }
        })
    }

    fn all(
        &self,
        cx: &mut CxRef<'a>,
        row: ObjectRef<'a>,
        query: ObjectRef<'a>,
    ) -> NeonResult<Frame<'a>> {
        let keys = convert(cx, self.keys, query.upcast())?.downcast_or_throw::<JsArray, _>(cx)?;
        Ok(Frame {
            row,
            query: Some(query),
            keys,
            index: 0,
        })
    }
}

// A conjunction iterates keys. A disjunction iterates its subqueries. Keeping the
// continuation here avoids consuming the native call stack on deeply nested JSON.
struct Frame<'a> {
    row: ObjectRef<'a>,
    query: Option<ObjectRef<'a>>,
    keys: Handle<'a, JsArray>,
    index: u32,
}

fn evaluate<'a>(
    cx: &mut CxRef<'a>,
    host: Host<'a>,
    row: ObjectRef<'a>,
    query: ObjectRef<'a>,
) -> NeonResult<bool> {
    let mut stack = vec![host.all(cx, row, query)?];
    let mut result = true;
    while let Some(top) = stack.last_mut() {
        let all = top.query.is_some();
        if result != all || top.index == top.keys.len(cx) {
            stack.pop();
            continue;
        }
        let key: ValueRef = top.keys.get(cx, top.index)?;
        top.index += 1;
        let row = top.row;
        let Some(query) = top.query else {
            if let Some(sub) = record(cx, key) {
                stack.push(host.all(cx, row, sub)?);
                result = true;
            }
            continue;
        };
        let condition: ValueRef = query.get(cx, key)?;
        if key.downcast_or_throw::<JsString, _>(cx)?.value(cx) == "or" {
            result = false;
            if let Ok(keys) = condition.downcast::<JsArray, _>(cx) {
                stack.push(Frame {
                    row,
                    query: None,
                    keys,
                    index: 0,
                });
            }
            continue;
        }
        let Some(spec) = record(cx, condition) else {
            result = false;
            continue;
        };
        let field: ValueRef = row.get(cx, key)?;
        let mut known = false;
        for op in OPS {
            let operand: ValueRef = spec.get(cx, op)?;
            if operand.is_a::<JsUndefined, _>(cx) {
                continue;
            }
            known = true;
            if field.is_a::<JsUndefined, _>(cx) || !host.test(cx, op, field, operand)? {
                result = false;
                break;
            }
        }
        // Upstream ignores a nested predicate on a missing or non-object field.
        if !known && let Some(child) = record(cx, field) {
            stack.push(host.all(cx, child, spec)?);
        }
    }
    Ok(result)
}

fn matches_where(mut cx: FunctionContext) -> JsResult<JsBoolean> {
    let row = cx.argument::<JsObject>(0)?;
    let query = cx.argument::<JsObject>(1)?;
    let host = Host {
        keys: cx.argument(2)?,
        primitive: cx.argument(3)?,
        number: cx.argument(4)?,
        lower: cx.argument(5)?,
    };
    let matched = evaluate(&mut cx, host, row, query)?;
    Ok(cx.boolean(matched))
}

#[neon::main]
fn main(mut cx: ModuleContext) -> NeonResult<()> {
    cx.export_function("matchesWhere", matches_where)
}
