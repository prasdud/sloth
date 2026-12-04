//! Fractional index keys for sibling ordering.
//!
//! A position is a string over a 62-character alphabet that sorts
//! lexicographically, so "insert between two siblings" rewrites exactly one
//! row instead of renumbering the whole sibling set. Keys never end in '0':
//! that digit is the additive identity of the fraction, so it would make two
//! distinct strings compare as equal values.

use crate::error::{AppError, Result};

const DIGITS: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

fn digit_index(byte: u8) -> Result<usize> {
    DIGITS
        .iter()
        .position(|candidate| *candidate == byte)
        .ok_or_else(|| AppError::InvalidInput("position contains an invalid character".into()))
}

/// Returns a key that sorts strictly after `previous` and strictly before
/// `next`. `None` means "no neighbour on that side".
pub fn between(previous: Option<&str>, next: Option<&str>) -> Result<String> {
    let previous = normalise(previous)?;
    let next = normalise(next)?;

    match (&previous, &next) {
        (Some(a), Some(b)) if a.as_str() >= b.as_str() => {
            return Err(AppError::InvalidInput(
                "position neighbours are out of order".into(),
            ));
        }
        _ => {}
    }

    midpoint(previous.as_deref().unwrap_or(""), next.as_deref())
}

fn normalise(value: Option<&str>) -> Result<Option<String>> {
    let Some(value) = value else {
        return Ok(None);
    };

    for byte in value.bytes() {
        digit_index(byte)?;
    }

    let trimmed = value.trim_end_matches('0');
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("position is empty".into()));
    }
    Ok(Some(trimmed.to_string()))
}

/// Lexicographic midpoint of two base-62 fractions.
fn midpoint(a: &str, b: Option<&str>) -> Result<String> {
    if let Some(b) = b {
        let a_bytes = a.as_bytes();
        let b_bytes = b.as_bytes();
        let mut shared = 0;
        while shared < a_bytes.len() && shared < b_bytes.len() && a_bytes[shared] == b_bytes[shared]
        {
            shared += 1;
        }
        if shared > 0 {
            let tail = midpoint(&a[shared..], Some(&b[shared..]))?;
            return Ok(format!("{}{}", &b[..shared], tail));
        }
    }

    let digit_a = match a.as_bytes().first() {
        Some(byte) => digit_index(*byte)?,
        None => 0,
    };
    let digit_b = match b {
        Some(b) => digit_index(b.as_bytes()[0])?,
        None => DIGITS.len(),
    };

    if digit_b - digit_a > 1 {
        let mid = (digit_a + digit_b) / 2;
        return Ok((DIGITS[mid] as char).to_string());
    }

    match b {
        // The gap is inside the next key's own digits, and that digit is
        // strictly above ours, so a one-character prefix already lands between.
        Some(b) if digit_b > digit_a && b.len() > 1 => Ok(b[..1].to_string()),
        _ => {
            let head = (DIGITS[digit_a] as char).to_string();
            let tail = if a.is_empty() {
                match b {
                    // Same leading digit (only reachable with '0'): stay below
                    // the rest of the next key instead of jumping past it.
                    Some(b) if b.len() > 1 => midpoint("", Some(&b[1..]))?,
                    _ => midpoint("", None)?,
                }
            } else {
                midpoint(&a[1..], None)?
            };
            Ok(head + &tail)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_sorted(keys: &[String]) {
        for pair in keys.windows(2) {
            assert!(
                pair[0] < pair[1],
                "keys are out of order: {:?} then {:?} (index {:?})",
                pair[0],
                pair[1],
                keys.iter().position(|key| key == &pair[0])
            );
        }
    }

    #[test]
    fn appends_after_the_last_key() {
        let first = between(None, None).expect("first key");
        let second = between(Some(&first), None).expect("second key");
        assert!(first < second, "{first} should sort before {second}");

        let third = between(Some(&second), None).expect("third key");
        assert!(second < third, "{second} should sort before {third}");
    }

    #[test]
    fn inserts_before_the_first_key() {
        let first = between(None, None).expect("first key");
        let before = between(None, Some(&first)).expect("key before first");
        assert!(before < first, "{before} should sort before {first}");
    }

    #[test]
    fn inserts_between_neighbours() {
        let a = between(None, None).expect("a");
        let c = between(Some(&a), None).expect("c");
        let b = between(Some(&a), Some(&c)).expect("b");
        assert!(a < b && b < c, "{a} < {b} < {c}");
    }

    #[test]
    fn inserts_between_adjacent_digits() {
        let a = "V".to_string();
        let b = "W".to_string();
        let middle = between(Some(&a), Some(&b)).expect("middle");
        assert!(a < middle && middle < b, "{a} < {middle} < {b}");
    }

    #[test]
    fn stays_ordered_under_repeated_insertion_at_the_front() {
        let mut keys = vec![between(None, None).expect("seed")];
        for _ in 0..500 {
            let first = keys[0].clone();
            let key = between(None, Some(&first)).expect("prepend");
            keys.insert(0, key);
        }
        assert_sorted(&keys);
    }

    #[test]
    fn stays_ordered_under_repeated_insertion_in_the_middle() {
        let mut keys = vec![
            between(None, None).expect("a"),
            between(Some("V"), None).expect("z"),
        ];
        for _ in 0..500 {
            let left = keys[0].clone();
            let right = keys[1].clone();
            let key = between(Some(&left), Some(&right)).expect("insert");
            keys.insert(1, key);
        }
        assert_sorted(&keys);
    }

    #[test]
    fn rejects_out_of_order_and_malformed_input() {
        assert!(between(Some("b"), Some("a")).is_err());
        assert!(between(Some("b"), Some("b")).is_err());
        assert!(between(Some("a!"), None).is_err());
        assert!(between(Some("0"), Some("a")).is_err());
    }

    #[test]
    fn strips_insignificant_trailing_zeros() {
        let key = between(Some("a0"), None).expect("normalised");
        assert!(key.as_str() > "a0");
    }
}
