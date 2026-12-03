//! Independent calendar arithmetic guards the post-baseline date-library change.
//! No time/chrono API is used to construct expected values.
use rustbucket::validation::{canonical, timestamp};

#[test]
fn every_supported_day_matches_epoch_arithmetic_and_canonical_output() {
    let mut expected_ms = 0_i64;
    let mut days = 0_u64;
    for year in 1970..=9999 {
        let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
        for (index, length) in [
            31,
            if leap { 29 } else { 28 },
            31,
            30,
            31,
            30,
            31,
            31,
            30,
            31,
            30,
            31,
        ]
        .into_iter()
        .enumerate()
        {
            let month = index + 1;
            for day in 1..=length {
                let midnight = format!("{year:04}-{month:02}-{day:02}T00:00:00");
                assert_eq!(timestamp(&format!("{midnight}Z")), Some(expected_ms));
                assert_eq!(canonical(expected_ms), format!("{midnight}.000Z"));
                let end = format!("{year:04}-{month:02}-{day:02}T23:59:59.999Z");
                assert_eq!(timestamp(&end), Some(expected_ms + 86_399_999));
                assert_eq!(canonical(expected_ms + 86_399_999), end);
                expected_ms += 86_400_000;
                days += 1;
            }
            assert_eq!(
                timestamp(&format!("{year:04}-{month:02}-{:02}T00:00:00Z", length + 1)),
                None
            );
        }
    }
    assert_eq!(days, 2_932_897);
    assert_eq!(expected_ms - 1, 253_402_300_799_999);
}

#[test]
fn fractions_are_exact_and_invalid_forms_are_not_normalized() {
    for (fraction, millis) in [
        ("1", 100),
        ("01", 10),
        ("001", 1),
        ("010", 10),
        ("100", 100),
        ("999", 999),
    ] {
        assert_eq!(
            timestamp(&format!("1970-01-01T00:00:00.{fraction}Z")),
            Some(millis)
        );
        assert_eq!(
            canonical(millis),
            format!("1970-01-01T00:00:00.{millis:03}Z")
        );
    }
    for invalid in [
        "1969-12-31T23:59:59.999Z",
        "10000-01-01T00:00:00Z",
        "2000-00-01T00:00:00Z",
        "2000-13-01T00:00:00Z",
        "2000-01-00T00:00:00Z",
        "2100-02-29T00:00:00Z",
        "2000-01-01T24:00:00Z",
        "2000-01-01T00:60:00Z",
        "2000-01-01T00:00:60Z",
        "1970-01-01T00:00:00.Z",
        "1970-01-01T00:00:00.0001Z",
        "1970-01-01T00:00:00+00:00",
        "1970-01-01T00:00:00.１Z",
        "1970-01-01T00:00:00.1z",
    ] {
        assert_eq!(timestamp(invalid), None, "{invalid}");
    }
}
