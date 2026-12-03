use crate::{
    errors::Result,
    json::{self, Node},
};
use std::collections::HashSet;
use time::{Date, Month, OffsetDateTime, Time};

#[derive(Debug, Clone)]
pub struct Event {
    pub id: String,
    pub timestamp_ms: i64,
    pub service: String,
    pub level: String,
    pub message: String,
}
#[derive(Debug, Default, Clone)]
pub struct Query {
    pub service: Option<String>,
    pub level: Option<String>,
    pub from: Option<i64>,
    pub to: Option<i64>,
    pub limit: i64,
}
fn service(s: &str) -> bool {
    let bytes = s.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 64
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|x| x.is_ascii_lowercase() || x.is_ascii_digit() || matches!(x, b'_' | b'-'))
}
fn identifier(s: &str) -> bool {
    let bytes = s.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 128
        && bytes[0].is_ascii_alphanumeric()
        && bytes
            .iter()
            .all(|x| x.is_ascii_alphanumeric() || matches!(x, b'.' | b'_' | b':' | b'-'))
}
fn level(s: &str) -> bool {
    matches!(s, "debug" | "info" | "warn" | "error")
}
pub fn timestamp(s: &str) -> Option<i64> {
    let b = s.as_bytes();
    if !matches!(b.len(), 20 | 22 | 23 | 24) || b.last() != Some(&b'Z') {
        return None;
    }
    for (i, c) in [(4, b'-'), (7, b'-'), (10, b'T'), (13, b':'), (16, b':')] {
        if b[i] != c {
            return None;
        }
    }
    for i in [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18] {
        if !b[i].is_ascii_digit() {
            return None;
        }
    }
    let n = |a: usize, z: usize| s[a..z].parse::<u32>().ok();
    let year = n(0, 4)?;
    if !(1970..=9999).contains(&year) {
        return None;
    }
    let millis = if b.len() > 20 {
        if b[19] != b'.' || !b[20..b.len() - 1].iter().all(u8::is_ascii_digit) {
            return None;
        }
        s[20..b.len() - 1].parse::<u32>().ok()? * 10u32.pow((24 - b.len()) as u32)
    } else {
        0
    };
    let (hour, minute, second) = (n(11, 13)?, n(14, 16)?, n(17, 19)?);
    if hour > 23 || minute > 59 || second > 59 {
        return None;
    }
    let date = Date::from_calendar_date(
        year as i32,
        Month::try_from(n(5, 7)? as u8).ok()?,
        n(8, 10)? as u8,
    )
    .ok()?;
    let time = Time::from_hms_milli(hour as u8, minute as u8, second as u8, millis as u16).ok()?;
    Some(OffsetDateTime::new_utc(date, time).unix_timestamp() * 1000 + i64::from(millis))
}
pub fn canonical(ms: i64) -> String {
    let d = OffsetDateTime::from_unix_timestamp_nanos(i128::from(ms) * 1_000_000)
        .expect("validated timestamp");
    assert!((1970..=9999).contains(&d.year()));
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
        d.year(),
        d.month() as u8,
        d.day(),
        d.hour(),
        d.minute(),
        d.second(),
        d.millisecond()
    )
}
pub fn batch(bytes: &[u8]) -> Result<Vec<Event>> {
    let doc = json::parse(bytes)?;
    let Node::Object(root) = &doc.nodes[doc.root] else {
        return Err("invalid_batch");
    };
    if root.len() != 1 || root[0].0 != "events" {
        return Err("invalid_batch");
    }
    let Node::Array(events) = &doc.nodes[root[0].1] else {
        return Err("invalid_batch");
    };
    if events.is_empty() || events.len() > 100 {
        return Err("invalid_batch");
    }
    events
        .iter()
        .map(|index| {
            let Node::Object(fields) = &doc.nodes[*index] else {
                return Err("invalid_event");
            };
            if fields.len() != 5 {
                return Err("invalid_event");
            }
            let get = |key: &str| -> Result<&str> {
                let (_, idx) = fields
                    .iter()
                    .find(|(k, _)| k == key)
                    .ok_or("invalid_event")?;
                match &doc.nodes[*idx] {
                    Node::String(s) => Ok(s),
                    _ => Err("invalid_event"),
                }
            };
            let (id, time, svc, lvl, message) = (
                get("id")?,
                get("timestamp")?,
                get("service")?,
                get("level")?,
                get("message")?,
            );
            if !identifier(id)
                || !service(svc)
                || !level(lvl)
                || message.is_empty()
                || message.len() > 2048
            {
                return Err("invalid_event");
            }
            Ok(Event {
                id: id.into(),
                timestamp_ms: timestamp(time).ok_or("invalid_event")?,
                service: svc.into(),
                level: lvl.into(),
                message: message.into(),
            })
        })
        .collect()
}
fn decode(s: &str) -> Result<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'+' => out.push(b' '),
            b'%' => {
                let hex = b.get(i + 1..i + 3).ok_or("bad_request")?;
                let text = std::str::from_utf8(hex).map_err(|_| "bad_request")?;
                out.push(u8::from_str_radix(text, 16).map_err(|_| "bad_request")?);
                i += 2;
            }
            x => out.push(x),
        }
        i += 1;
    }
    String::from_utf8(out).map_err(|_| "bad_request")
}
pub fn query(raw: &str) -> Result<Query> {
    let mut q = Query {
        limit: 100,
        ..Query::default()
    };
    if raw.is_empty() {
        return Ok(q);
    }
    let mut seen = HashSet::new();
    for pair in raw.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        let k = decode(k)?;
        let v = decode(v)?;
        if !seen.insert(k.clone()) {
            return Err("bad_request");
        }
        match k.as_str() {
            "service" if service(&v) => q.service = Some(v),
            "level" if level(&v) => q.level = Some(v),
            "from" => q.from = Some(timestamp(&v).ok_or("bad_request")?),
            "to" => q.to = Some(timestamp(&v).ok_or("bad_request")?),
            "limit" => {
                if v.is_empty() || v.starts_with('0') || !v.bytes().all(|b| b.is_ascii_digit()) {
                    return Err("bad_request");
                }
                q.limit = v.parse().map_err(|_| "bad_request")?;
                if !(1..=500).contains(&q.limit) {
                    return Err("bad_request");
                }
            }
            _ => return Err("bad_request"),
        }
    }
    if let (Some(from), Some(to)) = (q.from, q.to)
        && from >= to
    {
        return Err("bad_request");
    }
    Ok(q)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn calendar_boundaries() {
        assert_eq!(timestamp("1970-01-01T00:00:00.001Z"), Some(1));
        assert_eq!(timestamp("2023-02-29T00:00:00Z"), None);
        assert_eq!(timestamp("9999-12-31T23:59:59.999Z"), Some(253402300799999));
        assert_eq!(canonical(1), "1970-01-01T00:00:00.001Z");
    }
    #[test]
    fn queries_reject_encoded_duplicates_and_noncanonical_limits() {
        for s in [
            "service=x&serv%69ce=y",
            "limit=01",
            "limit=2?x",
            "limit=+2",
            "service=%FF",
        ] {
            assert!(query(s).is_err());
        }
    }
}
