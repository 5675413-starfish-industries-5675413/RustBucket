use crate::model::{Request, Summary};

pub fn run(input: Request) -> Result<Summary, String> {
    let mut selected = Vec::new();
    let mut total = 0.0;
    for item in input.readings {
        if item.label.is_empty() {
            return Err("empty label".into());
        }
        if item.active && item.value >= input.min_value {
            total += item.value;
            selected.push(item);
        }
    }
    Ok(Summary {
        selected,
        total,
        calibration: input.calibration,
    })
}
