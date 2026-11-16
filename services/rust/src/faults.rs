//! Compiled only into the explicit fault-injection test build.
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::{self, BufRead, Write},
    sync::{Mutex, OnceLock, mpsc},
};
use tokio::sync::oneshot;
enum Release {
    Async(oneshot::Sender<()>),
    Blocking(mpsc::SyncSender<()>),
}
struct Control {
    name: String,
    waiters: Mutex<HashMap<String, Release>>,
}
static CONTROL: OnceLock<Control> = OnceLock::new();
pub fn initialize() {
    let _ = CONTROL.set(Control {
        name: std::env::var("RUSTBUCKET_FAULT").unwrap_or_default(),
        waiters: Mutex::new(HashMap::new()),
    });
    std::thread::spawn(|| {
        for line in io::stdin()
            .lock()
            .lines()
            .map_while(std::result::Result::ok)
        {
            if let Ok(v) = serde_json::from_str::<Value>(&line) {
                if v["action"] != "release" {
                    continue;
                }
                let id = v["requestId"]
                    .as_str()
                    .map(str::to_string)
                    .unwrap_or_else(|| v["requestId"].to_string());
                let key = format!("{}:{id}", v["name"].as_str().unwrap_or(""));
                if let Some(release) = CONTROL.get().unwrap().waiters.lock().unwrap().remove(&key) {
                    match release {
                        Release::Async(tx) => {
                            let _ = tx.send(());
                        }
                        Release::Blocking(tx) => {
                            let _ = tx.send(());
                        }
                    }
                }
            }
        }
    });
}
pub fn selected(name: &str) -> bool {
    CONTROL.get().is_some_and(|c| c.name == name)
}
fn emit(name: &str, id: &str) {
    println!("{}", json!({"event":"barrier","name":name,"requestId":id}));
    let _ = io::stdout().flush();
}
pub async fn barrier(name: &str, id: &str) {
    if !selected(name) {
        return;
    }
    let (tx, rx) = oneshot::channel();
    CONTROL
        .get()
        .unwrap()
        .waiters
        .lock()
        .unwrap()
        .insert(format!("{name}:{id}"), Release::Async(tx));
    emit(name, id);
    let _ = rx.await;
}
pub fn blocking(name: &str, id: &str) {
    if !selected(name) {
        return;
    }
    let (tx, rx) = mpsc::sync_channel(1);
    CONTROL
        .get()
        .unwrap()
        .waiters
        .lock()
        .unwrap()
        .insert(format!("{name}:{id}"), Release::Blocking(tx));
    emit(name, id);
    rx.recv_timeout(std::time::Duration::from_secs(10))
        .expect("fault handshake deadline");
}
