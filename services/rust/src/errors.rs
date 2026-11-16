use axum::{
    body::Body,
    http::{Response, StatusCode},
};
use serde_json::{Value, json};
use std::sync::OnceLock;

static CATALOG: OnceLock<Value> = OnceLock::new();
pub type Result<T> = std::result::Result<T, &'static str>;
pub fn initialize() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let text = std::fs::read_to_string("spec/error-catalog.json")?;
    CATALOG
        .set(serde_json::from_str(&text)?)
        .map_err(|_| "catalog already initialized")?;
    Ok(())
}
pub fn json_response(status: u16, value: Value) -> Response<Body> {
    Response::builder()
        .status(status)
        .header("content-type", "application/json; charset=utf-8")
        .body(Body::from(value.to_string()))
        .expect("valid constant response")
}
pub fn error(code: &'static str) -> Response<Body> {
    let entry = &CATALOG.get().expect("initialized error catalog")[code];
    json_response(
        entry["status"]
            .as_u64()
            .unwrap_or(StatusCode::INTERNAL_SERVER_ERROR.as_u16() as u64) as u16,
        json!({"error":{"code":code,"message":entry["message"]}}),
    )
}
