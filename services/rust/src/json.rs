//! Iterative duplicate-aware JSON decoder. Flat arena avoids recursive parsing/drop.
use crate::errors::Result;
use std::collections::HashSet;

#[derive(Debug)]
pub enum Node {
    String(String),
    Scalar,
    Array(Vec<usize>),
    Object(Vec<(String, usize)>),
}
#[derive(Debug)]
struct Frame {
    node: usize,
    state: u8,
    keys: HashSet<String>,
    key: Option<String>,
}
#[derive(Debug)]
pub struct Document {
    pub nodes: Vec<Node>,
    pub root: usize,
}

pub fn parse(bytes: &[u8]) -> Result<Document> {
    let text = std::str::from_utf8(bytes).map_err(|_| "bad_request")?;
    let mut nodes = Vec::new();
    let mut frames: Vec<Frame> = Vec::new();
    let mut root = None;
    let mut i = 0;
    while i < bytes.len() {
        if matches!(bytes[i], b' ' | b'\n' | b'\r' | b'\t') {
            i += 1;
            continue;
        }
        if let Some(frame) = frames.last_mut() {
            match (&mut nodes[frame.node], frame.state) {
                (Node::Object(_), 0 | 4) => {
                    if bytes[i] == b'}' && frame.state == 0 {
                        frames.pop();
                        i += 1;
                        continue;
                    }
                    if bytes[i] != b'"' {
                        return Err("bad_request");
                    }
                    let key = string(text, &mut i)?;
                    if !frame.keys.insert(key.clone()) {
                        return Err("bad_request");
                    }
                    frame.key = Some(key);
                    frame.state = 1;
                    continue;
                }
                (Node::Object(_), 1) => {
                    if bytes[i] != b':' {
                        return Err("bad_request");
                    }
                    frame.state = 2;
                    i += 1;
                    continue;
                }
                (Node::Object(_), 3) => {
                    match bytes[i] {
                        b'}' => {
                            frames.pop();
                        }
                        b',' => {
                            frame.state = 4;
                        }
                        _ => return Err("bad_request"),
                    }
                    i += 1;
                    continue;
                }
                (Node::Array(_), 0) if bytes[i] == b']' => {
                    frames.pop();
                    i += 1;
                    continue;
                }
                (Node::Array(_), 3) => {
                    match bytes[i] {
                        b']' => {
                            frames.pop();
                        }
                        b',' => {
                            frame.state = 2;
                        }
                        _ => return Err("bad_request"),
                    }
                    i += 1;
                    continue;
                }
                _ => {}
            }
        } else if root.is_some() {
            return Err("bad_request");
        }
        let container = matches!(bytes[i], b'{' | b'[');
        let node = match bytes[i] {
            b'{' => {
                i += 1;
                Node::Object(Vec::new())
            }
            b'[' => {
                i += 1;
                Node::Array(Vec::new())
            }
            b'"' => Node::String(string(text, &mut i)?),
            b't' => {
                literal(bytes, &mut i, b"true")?;
                Node::Scalar
            }
            b'f' => {
                literal(bytes, &mut i, b"false")?;
                Node::Scalar
            }
            b'n' => {
                literal(bytes, &mut i, b"null")?;
                Node::Scalar
            }
            b'-' | b'0'..=b'9' => {
                number(bytes, &mut i)?;
                Node::Scalar
            }
            _ => return Err("bad_request"),
        };
        let index = nodes.len();
        nodes.push(node);
        if let Some(frame) = frames.last_mut() {
            match &mut nodes[frame.node] {
                Node::Object(entries) if frame.state == 2 => {
                    entries.push((frame.key.take().ok_or("bad_request")?, index))
                }
                Node::Array(values) if frame.state == 0 || frame.state == 2 => values.push(index),
                _ => return Err("bad_request"),
            }
            frame.state = 3;
        } else {
            root = Some(index);
        }
        if container {
            frames.push(Frame {
                node: index,
                state: 0,
                keys: HashSet::new(),
                key: None,
            });
        }
    }
    if !frames.is_empty() {
        return Err("bad_request");
    }
    Ok(Document {
        nodes,
        root: root.ok_or("bad_request")?,
    })
}
fn literal(bytes: &[u8], i: &mut usize, expected: &[u8]) -> Result<()> {
    if !bytes[*i..].starts_with(expected) {
        return Err("bad_request");
    }
    *i += expected.len();
    Ok(())
}
fn string(text: &str, i: &mut usize) -> Result<String> {
    let start = *i;
    let bytes = text.as_bytes();
    *i += 1;
    while *i < bytes.len() {
        match bytes[*i] {
            b'\\' => {
                *i += 2;
            }
            b'"' => {
                *i += 1;
                return serde_json::from_str(&text[start..*i]).map_err(|_| "bad_request");
            }
            _ => {
                *i += 1;
            }
        }
    }
    Err("bad_request")
}
fn number(bytes: &[u8], i: &mut usize) -> Result<()> {
    if bytes.get(*i) == Some(&b'-') {
        *i += 1;
    }
    match bytes.get(*i) {
        Some(b'0') => *i += 1,
        Some(b'1'..=b'9') => {
            while bytes.get(*i).is_some_and(u8::is_ascii_digit) {
                *i += 1;
            }
        }
        _ => return Err("bad_request"),
    }
    if bytes.get(*i) == Some(&b'.') {
        *i += 1;
        let start = *i;
        while bytes.get(*i).is_some_and(u8::is_ascii_digit) {
            *i += 1;
        }
        if start == *i {
            return Err("bad_request");
        }
    }
    if matches!(bytes.get(*i), Some(b'e' | b'E')) {
        *i += 1;
        if matches!(bytes.get(*i), Some(b'+' | b'-')) {
            *i += 1;
        }
        let start = *i;
        while bytes.get(*i).is_some_and(u8::is_ascii_digit) {
            *i += 1;
        }
        if start == *i {
            return Err("bad_request");
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn duplicate_decoded_nested_keys() {
        assert!(parse(br#"{"x":{"a":1,"\u0061":2}}"#).is_err());
    }
    #[test]
    fn rejects_invalid_grammar_and_unicode() {
        for bytes in [
            b"[1,]".as_slice(),
            b"{\"x\":1,}",
            b"01",
            b"1e",
            b"true false",
            br#""\ud800""#,
            b"\xff",
        ] {
            assert!(parse(bytes).is_err(), "{:?}", bytes);
        }
        assert!(parse(br#"{"m":"\ud83e\udd80"}"#).is_ok());
    }
    #[test]
    fn deep_nesting_does_not_recurse_or_overflow_on_drop() {
        let text = format!("{}0{}", "[".repeat(50_000), "]".repeat(50_000));
        assert!(parse(text.as_bytes()).is_ok());
    }
}
