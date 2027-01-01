mod bridge;
mod component;
pub mod model;

use bridge::{Budget, Wire};
use neon::prelude::*;

fn invoke(mut cx: FunctionContext) -> JsResult<JsValue> {
    let value = cx.argument(0)?;
    let input = model::InputValue::read(&mut cx, value)?;
    let output: model::OutputValue = match component::run(input) {
        Ok(value) => value,
        Err(message) => return cx.throw_error(message),
    };
    output.write(&mut cx, &mut Budget::new())
}

#[neon::main]
fn main(mut cx: ModuleContext) -> NeonResult<()> {
    let identity = cx.string(model::IDENTITY);
    cx.export_value("identity", identity)?;
    cx.export_function("invoke", invoke)
}
