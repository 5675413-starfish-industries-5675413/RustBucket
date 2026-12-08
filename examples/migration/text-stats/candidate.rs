// Standalone port using only the Rust standard library.
use std::io::{self, Read};
fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.len() != 1 || !["stats", "write", "read"].contains(&args[0].as_str()) {
        eprintln!("usage: text-stats stats|write|read");
        std::process::exit(64);
    }
    if run(&args[0]).is_err() {
        eprintln!("io-error");
        std::process::exit(2);
    }
}
fn run(command: &str) -> io::Result<()> {
    let mut bytes = Vec::new();
    if command == "read" {
        bytes = std::fs::read("state.txt")?;
    } else {
        io::stdin().read_to_end(&mut bytes)?;
    }
    if command == "write" {
        std::fs::write("state.txt", &bytes)?;
    }
    let mut lines = 0;
    let mut words = 0;
    let mut inside = false;
    for b in &bytes {
        if *b == 10 {
            lines += 1;
        }
        let space = *b == 32 || (9..=13).contains(b);
        if !space && !inside {
            words += 1;
        }
        inside = !space;
    }
    println!("{} {lines} {words}", bytes.len());
    Ok(())
}
