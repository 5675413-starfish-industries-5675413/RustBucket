use crate::model::{Query, Scores};

// TypeDoc's weighted UTF-16 metric restricted to ASCII. Reuse one row per batch.
pub fn run(input: Query) -> Result<Scores, String> {
    let valid = |s: &str| s.is_ascii() && s.len() <= 256;
    if !valid(&input.query) || input.values.len() > 64 || !input.values.iter().all(|s| valid(s)) {
        return Err("outside ASCII scoring boundary".into());
    }
    let query = input.query.as_bytes();
    let mut row = [0_u16; 257];
    let mut scores = Vec::with_capacity(input.values.len());
    for value in input.values {
        for (i, cell) in row[..=query.len()].iter_mut().enumerate() {
            *cell = i as u16;
        }
        for (i, a) in value.bytes().enumerate() {
            let mut diagonal = row[0];
            row[0] = (i + 1) as u16;
            for (j, &b) in query.iter().enumerate() {
                let cost = if a == b {
                    0
                } else if a.eq_ignore_ascii_case(&b) {
                    1
                } else {
                    3
                };
                let above = row[j + 1];
                row[j + 1] = (1 + above.min(row[j])).min(diagonal + cost);
                diagonal = above;
            }
        }
        scores.push(f64::from(row[query.len()]));
    }
    Ok(Scores { scores })
}
