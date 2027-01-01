// LosslessCut 3.70.3 interval detection adapter. See README.md for provenance.
use crate::model::{Detection, Interval, Optional, Transition};

fn take<'a>(line: &mut &'a str, predicate: impl Fn(char) -> bool) -> Option<&'a str> {
    let remainder = line.trim_start_matches(predicate);
    let token = &line[..line.len() - remainder.len()];
    *line = remainder;
    (!token.is_empty()).then_some(token)
}

// Upstream matches [digits and dots]+ then uses parseFloat on the matched token.
fn decimal(line: &mut &str) -> Option<f64> {
    let token = take(line, |c| c.is_ascii_digit() || c == '.')?;
    let mut dot = false;
    let end = token.find(|c| c == '.' && std::mem::replace(&mut dot, true));
    token[..end.unwrap_or(token.len())].parse().ok()
}

fn interval(line: &str, silence: bool) -> Option<(f64, f64)> {
    let prefix = if silence {
        "[Parsed_silencedetect_"
    } else {
        "[Parsed_blackdetect_"
    };
    let mut rest = line.strip_prefix(prefix)?;
    take(&mut rest, |c| c.is_ascii_digit())?;
    rest = rest.strip_prefix(" @ ")?;
    rest = rest.strip_prefix("0x").unwrap_or(rest);
    take(&mut rest, |c| c.is_ascii_hexdigit())?;
    let (start, end) = if silence {
        rest = rest.strip_prefix("] silence_end: ")?;
        let end = decimal(&mut rest)?;
        // ECMAScript whitespace includes BOM but excludes NEXT LINE.
        take(&mut rest, |c| {
            c == '|' || c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}')
        })?;
        rest = rest.strip_prefix("silence_duration: ")?;
        ((end - decimal(&mut rest)?).max(0.0), end)
    } else {
        rest = rest.strip_prefix("] black_start:")?;
        let start = decimal(&mut rest)?;
        rest = rest.strip_prefix(" black_end:")?;
        let end = decimal(&mut rest)?;
        rest = rest.strip_prefix(" black_duration:")?;
        take(&mut rest, |c| c.is_ascii_digit() || c == '.')?;
        (start, end)
    };
    (start >= 0.0 && end > start).then_some((start, end))
}

pub fn run(input: Detection) -> Result<Transition, String> {
    use Optional::{Missing, Present};
    let mut previous = input.previous;
    let segment = if input.finish {
        match previous {
            Present(last) if !input.bounding => Present(Interval {
                start: input.from + last,
                end: input.to,
            }),
            _ => Missing,
        }
    } else if let Some((start, end)) = interval(&input.line, input.silence) {
        if input.bounding {
            Present(Interval {
                start: input.from + start,
                end: input.from + end,
            })
        } else {
            let last = match previous {
                Missing => 0.0,
                Present(value) => value,
            };
            let midpoint = start + (end - start) / 2.0;
            previous = Present(midpoint);
            Present(Interval {
                start: input.from + last,
                end: input.from + midpoint,
            })
        }
    } else {
        Missing
    };
    Ok(Transition { segment, previous })
}
