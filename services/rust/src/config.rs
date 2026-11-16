use serde_json::Value;
use std::{env, path::PathBuf};
pub struct Config {
    pub host: String,
    pub port: u16,
    pub db: PathBuf,
    pub schema: String,
    pub limits: Limits,
}
#[derive(Clone)]
pub struct Limits {
    pub body: usize,
    pub global: usize,
    pub writes: usize,
    pub write_bytes: usize,
    pub reads: usize,
    pub shutdown_ms: u64,
}
impl Config {
    pub fn load() -> Result<Self, Box<dyn std::error::Error>> {
        let v: Value =
            serde_json::from_str(&std::fs::read_to_string("spec/runtime-defaults.json")?)?;
        let n = |key: &str| -> Result<u64, Box<dyn std::error::Error>> {
            v[key]
                .as_u64()
                .ok_or_else(|| format!("Invalid default {key}").into())
        };
        let host = env::var("HOST").unwrap_or_else(|_| "127.0.0.1".into());
        if !matches!(host.as_str(), "127.0.0.1" | "::1") {
            return Err("HOST must be loopback".into());
        }
        let port = env::var("PORT").unwrap_or_else(|_| n("port").unwrap_or(3000).to_string());
        if port.is_empty()
            || !port.bytes().all(|b| b.is_ascii_digit())
            || (port.len() > 1 && port.starts_with('0'))
        {
            return Err("Invalid PORT".into());
        }
        let port = port.parse()?;
        let db = env::var("DB_PATH").unwrap_or_else(|_| "rustbucket.db".into());
        if db.is_empty() || db == ":memory:" || db.contains('\0') {
            return Err("Invalid DB_PATH".into());
        }
        Ok(Self {
            host,
            port,
            db: std::path::absolute(db)?,
            schema: std::fs::read_to_string("storage/schema.sql")?,
            limits: Limits {
                body: n("maxBodyBytes")? as usize,
                global: n("maxActiveRequests")? as usize,
                writes: n("maxOutstandingWrites")? as usize,
                write_bytes: n("maxOutstandingWriteBytes")? as usize,
                reads: n("maxOutstandingReads")? as usize,
                shutdown_ms: n("shutdownGraceMs")?,
            },
        })
    }
}
