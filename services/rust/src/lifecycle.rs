use std::sync::{
    Arc,
    atomic::{AtomicU8, Ordering},
};
use tokio::sync::Notify;
pub const STARTING: u8 = 0;
pub const READY: u8 = 1;
pub const DRAINING: u8 = 2;
pub const FAILED: u8 = 3;
pub const STOPPED: u8 = 4;
pub struct Lifecycle {
    state: AtomicU8,
    pub changed: Notify,
}
impl Lifecycle {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            state: AtomicU8::new(STARTING),
            changed: Notify::new(),
        })
    }
    pub fn get(&self) -> u8 {
        self.state.load(Ordering::SeqCst)
    }
    pub fn ready(&self) {
        self.state.store(READY, Ordering::SeqCst);
    }
    pub fn drain(&self) {
        let _ = self
            .state
            .compare_exchange(READY, DRAINING, Ordering::SeqCst, Ordering::SeqCst);
        self.changed.notify_one();
    }
    pub fn fail(&self) {
        self.state.store(FAILED, Ordering::SeqCst);
        self.changed.notify_one();
    }
    pub fn stop(&self) {
        self.state.store(STOPPED, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repeated_drain_cannot_clear_fatal_failure() {
        let life = Lifecycle::new();
        life.ready();
        life.drain();
        life.drain();
        assert_eq!(life.get(), DRAINING);
        life.fail();
        life.drain();
        assert_eq!(life.get(), FAILED);
    }
}
