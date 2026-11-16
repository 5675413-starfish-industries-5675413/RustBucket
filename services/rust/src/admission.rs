use std::sync::{Arc, Mutex};
#[derive(Debug)]
pub struct Budget {
    max_count: usize,
    max_bytes: usize,
    held: Mutex<(usize, usize)>,
}
#[derive(Debug)]
pub struct Permit {
    budget: Arc<Budget>,
    bytes: usize,
}
impl Budget {
    pub fn new(max_count: usize, max_bytes: usize) -> Arc<Self> {
        Arc::new(Self {
            max_count,
            max_bytes,
            held: Mutex::new((0, 0)),
        })
    }
    pub fn acquire(self: &Arc<Self>, bytes: usize) -> Option<Permit> {
        let mut held = self.held.lock().expect("budget lock");
        if held.0 >= self.max_count || bytes > self.max_bytes - held.1 {
            return None;
        }
        held.0 += 1;
        held.1 += bytes;
        Some(Permit {
            budget: self.clone(),
            bytes,
        })
    }
    pub fn count(&self) -> usize {
        self.held.lock().expect("budget lock").0
    }
    pub fn bytes(&self) -> usize {
        self.held.lock().expect("budget lock").1
    }
}
impl Drop for Permit {
    fn drop(&mut self) {
        let mut held = self.budget.held.lock().expect("budget lock");
        held.0 -= 1;
        held.1 -= self.bytes;
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn count_and_bytes_cover_owned_work() {
        let b = Budget::new(2, 10);
        let a = b.acquire(8).unwrap();
        assert!(b.acquire(3).is_none());
        let c = b.acquire(2).unwrap();
        assert!(b.acquire(0).is_none());
        drop(a);
        assert_eq!((b.count(), b.bytes()), (1, 2));
        drop(c);
        assert_eq!((b.count(), b.bytes()), (0, 0));
    }
    #[test]
    fn owned_permit_outlives_caller() {
        let b = Budget::new(1, 10);
        let p = b.acquire(10).unwrap();
        let t = std::thread::spawn(move || drop(p));
        t.join().unwrap();
        assert_eq!(b.count(), 0);
    }
}
