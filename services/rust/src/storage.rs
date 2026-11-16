use crate::{
    admission::Permit,
    errors::Result,
    lifecycle::{Lifecycle, STARTING},
    validation::{Event, Query, canonical},
};
use rusqlite::{Connection, OpenFlags, params, params_from_iter, types::Value as SqlValue};
use serde_json::{Value, json};
use std::{
    path::Path,
    sync::{
        Arc, Mutex,
        mpsc::{self, SyncSender},
    },
    thread::{self, JoinHandle},
};
use tokio::sync::oneshot;

pub enum Operation {
    Write(Vec<Event>),
    Read(Query),
    Stop,
    #[cfg(feature = "fault-injection")]
    Crash,
}
pub struct Job {
    pub operation: Operation,
    pub response: Option<oneshot::Sender<Result<Value>>>,
    pub permit: Option<Permit>,
    pub id: String,
}
pub struct Worker {
    sender: SyncSender<Job>,
    pub join: Mutex<Option<JoinHandle<()>>>,
}
impl Worker {
    pub async fn start(
        db: &Path,
        schema: &str,
        reader: bool,
        capacity: usize,
        life: Arc<Lifecycle>,
    ) -> std::result::Result<Self, String> {
        let (sender, receiver) = mpsc::sync_channel::<Job>(capacity);
        let (initialized, ready) = oneshot::channel();
        let db = db.to_owned();
        let schema = schema.to_owned();
        let join = thread::spawn(move || {
            let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let connection = match open(&db, &schema, reader) {
                    Ok((connection, metadata)) => {
                        eprintln!(
                            "{}",
                            json!({"event":"storage_ready","role":if reader{"reader"}else{"writer"},"metadata":metadata})
                        );
                        let _ = initialized.send(Ok(()));
                        connection
                    }
                    Err(e) => {
                        let _ = initialized.send(Err(e));
                        return;
                    }
                };
                while let Ok(job) = receiver.recv() {
                    let Job {
                        operation,
                        response,
                        permit,
                        id,
                    } = job;
                    let result = match operation {
                        Operation::Stop => break,
                        #[cfg(feature = "fault-injection")]
                        Operation::Crash => {
                            life.fail();
                            break;
                        }
                        Operation::Write(events) => write(&connection, &events, &id),
                        Operation::Read(query) => read(&connection, &query),
                    };
                    let fatal = result.as_ref().err() == Some(&"service_unavailable");
                    if let Some(response) = response {
                        let _ = response.send(result);
                    }
                    drop(permit);
                    if fatal {
                        life.fail();
                        break;
                    }
                }
            }));
            if outcome.is_err() {
                life.fail();
            }
            if life.get() == STARTING {
                life.changed.notify_one();
            }
        });
        ready
            .await
            .map_err(|_| "Worker died before readiness".to_string())??;
        Ok(Self {
            sender,
            join: Mutex::new(Some(join)),
        })
    }
    pub fn request(
        &self,
        operation: Operation,
        permit: Permit,
        id: String,
    ) -> Result<oneshot::Receiver<Result<Value>>> {
        let (response, receiver) = oneshot::channel();
        self.sender
            .try_send(Job {
                operation,
                response: Some(response),
                permit: Some(permit),
                id,
            })
            .map_err(|_| "service_unavailable")?;
        Ok(receiver)
    }
    pub fn stop(&self) {
        let _ = self.sender.try_send(Job {
            operation: Operation::Stop,
            response: None,
            permit: None,
            id: String::new(),
        });
    }
    #[cfg(feature = "fault-injection")]
    pub fn crash(&self) {
        let _ = self.sender.try_send(Job {
            operation: Operation::Crash,
            response: None,
            permit: None,
            id: String::new(),
        });
    }
}
fn open(
    path: &Path,
    schema: &str,
    reader: bool,
) -> std::result::Result<(Connection, Value), String> {
    let work = || -> std::result::Result<(Connection, Value), Box<dyn std::error::Error>> {
        if !reader && path.exists() {
            std::fs::OpenOptions::new().write(true).open(path)?;
        }
        let flags = if reader {
            OpenFlags::SQLITE_OPEN_READ_ONLY
        } else {
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE
        };
        let db = Connection::open_with_flags(path, flags | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
        if !reader {
            let count: i64 = db.query_row(
                "SELECT count(*) FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'",
                [],
                |r| r.get(0),
            )?;
            let version: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
            if count == 0 && version == 0 {
                db.execute_batch(
                    "PRAGMA page_size=4096; PRAGMA journal_mode=WAL; BEGIN IMMEDIATE;",
                )?;
                if let Err(e) = db.execute_batch(schema) {
                    let _ = db.execute_batch("ROLLBACK");
                    return Err(e.into());
                }
                db.execute_batch("COMMIT")?;
            }
        }
        let version: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        let page_size: i64 = db.query_row("PRAGMA page_size", [], |r| r.get(0))?;
        if version != 1 || page_size != 4096 {
            return Err("Incompatible database".into());
        }
        let normalize = |text: &str| {
            text.replace("IF NOT EXISTS ", "")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        };
        let mut expected = schema
            .split(';')
            .map(str::trim)
            .filter(|s| s.starts_with("CREATE "))
            .map(normalize)
            .collect::<Vec<_>>();
        expected.sort();
        let mut actual=db.prepare("SELECT sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND type IN ('table','index','trigger','view')")?.query_map([],|r|r.get::<_,String>(0))?.collect::<std::result::Result<Vec<_>,_>>()?.iter().map(|s|normalize(s)).collect::<Vec<_>>();
        actual.sort();
        if expected != actual {
            return Err("Incompatible schema".into());
        }
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; PRAGMA cache_size=-2048; PRAGMA wal_autocheckpoint=1000;")?;
        if reader {
            db.execute_batch("PRAGMA query_only=ON")?;
        } else {
            db.execute_batch("BEGIN IMMEDIATE; ROLLBACK;")?;
        }
        let mode: String = db.query_row("PRAGMA journal_mode", [], |r| r.get(0))?;
        if mode != "wal" {
            return Err("WAL mismatch".into());
        }
        let mut settings = json!({"journal_mode":mode});
        for (key, value) in [
            ("synchronous", 2),
            ("busy_timeout", 5000),
            ("cache_size", -2048),
            ("wal_autocheckpoint", 1000),
            ("page_size", 4096),
            ("user_version", 1),
        ] {
            let actual: i64 = db.query_row(&format!("PRAGMA {key}"), [], |r| r.get(0))?;
            if actual != value {
                return Err("SQLite setting mismatch".into());
            }
            settings[key] = json!(actual);
        }
        if reader {
            let enabled: i64 = db.query_row("PRAGMA query_only", [], |r| r.get(0))?;
            if enabled != 1 {
                return Err("Reader not query-only".into());
            }
            settings["query_only"] = json!(1);
        }
        let version: String = db.query_row("SELECT sqlite_version()", [], |r| r.get(0))?;
        let options = db
            .prepare("PRAGMA compile_options")?
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .map(|s| json!({"compile_options":s}))
            .collect::<Vec<_>>();
        Ok((
            db,
            json!({"version":version,"settings":settings,"compileOptions":options}),
        ))
    };
    work().map_err(|e| e.to_string())
}
fn write(db: &Connection, events: &[Event], _id: &str) -> Result<Value> {
    let work = || -> rusqlite::Result<()> {
        db.execute_batch("BEGIN IMMEDIATE")?;
        let result = (|| {
            let mut statement = db.prepare_cached(
                "INSERT INTO logs (id,timestamp_ms,service,level,message) VALUES (?,?,?,?,?)",
            )?;
            for (_i, e) in events.iter().enumerate() {
                statement.execute(params![e.id, e.timestamp_ms, e.service, e.level, e.message])?;
                #[cfg(feature = "fault-injection")]
                if _i == 0 {
                    crate::faults::blocking("during_transaction", _id);
                }
            }
            db.execute_batch("COMMIT")?;
            Ok(())
        })();
        if result.is_err() && !db.is_autocommit() {
            let _ = db.execute_batch("ROLLBACK");
        }
        result
    };
    match work() {
        Ok(()) => {
            #[cfg(feature = "fault-injection")]
            crate::faults::blocking("after_commit", _id);
            Ok(json!({"accepted":events.len()}))
        }
        Err(rusqlite::Error::SqliteFailure(e, _)) if matches!(e.extended_code, 1555 | 2067) => {
            Err("duplicate_event_id")
        }
        Err(_) => Err("service_unavailable"),
    }
}
fn read(db: &Connection, q: &Query) -> Result<Value> {
    let mut clauses = Vec::new();
    let mut values: Vec<SqlValue> = Vec::new();
    if let Some(v) = &q.service {
        clauses.push("service = ?");
        values.push(v.clone().into());
    }
    if let Some(v) = &q.level {
        clauses.push("level = ?");
        values.push(v.clone().into());
    }
    if let Some(v) = q.from {
        clauses.push("timestamp_ms >= ?");
        values.push(v.into());
    }
    if let Some(v) = q.to {
        clauses.push("timestamp_ms < ?");
        values.push(v.into());
    }
    values.push(q.limit.into());
    let filter = if clauses.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", clauses.join(" AND "))
    };
    let sql = format!(
        "SELECT id,timestamp_ms,service,level,message FROM logs{filter} ORDER BY timestamp_ms DESC,id COLLATE BINARY DESC LIMIT ?"
    );
    let mut statement = db.prepare(&sql).map_err(|_| "service_unavailable")?;
    let rows=statement.query_map(params_from_iter(values),|r|Ok(json!({"id":r.get::<_,String>(0)?,"timestamp":canonical(r.get(1)?),"service":r.get::<_,String>(2)?,"level":r.get::<_,String>(3)?,"message":r.get::<_,String>(4)?}))).map_err(|_|"service_unavailable")?.collect::<std::result::Result<Vec<_>,_>>().map_err(|_|"service_unavailable")?;
    Ok(json!({"events":rows}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn incompatible_version_does_not_change_journal_mode() {
        let path =
            std::env::temp_dir().join(format!("rustbucket-schema-{}.db", std::process::id()));
        struct Cleanup(std::path::PathBuf);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                for suffix in ["", "-wal", "-shm"] {
                    let _ = std::fs::remove_file(format!("{}{}", self.0.display(), suffix));
                }
            }
        }
        let _cleanup = Cleanup(path.clone());
        let db = Connection::open(&path).unwrap();
        let schema = include_str!("../../../storage/schema.sql");
        db.execute_batch(schema).unwrap();
        db.execute_batch("PRAGMA user_version=2").unwrap();
        drop(db);
        assert!(open(&path, schema, false).is_err());
        let db = Connection::open(&path).unwrap();
        assert_eq!(
            db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert_eq!(
            db.query_row("PRAGMA journal_mode", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "delete"
        );
    }
}
