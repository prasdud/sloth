/// Removes anything that looks like a credential before a string reaches a log,
/// an error payload, or the UI. Provider errors are the highest risk: they can
/// echo the Authorization header.
pub fn redact(text: &str) -> String {
    let mut output = String::with_capacity(text.len());
    output.push_str(text);

    // Bearer tokens first, so the generic key pattern does not eat them.
    output = redact_bearer(&output);

    let mut result = String::with_capacity(output.len());
    let mut index = 0;
    let bytes = output.as_bytes();

    let mut previous_is_word = false;
    while index < bytes.len() {
        // Only start a match on a word boundary, so "desk-abcdefgh" is prose and
        // not a secret.
        if !previous_is_word {
            if let Some(length) = secret_prefix_at(&output[index..]) {
                result.push_str("[redacted]");
                index += length;
                previous_is_word = false;
                continue;
            }
        }

        let Some(character) = output[index..].chars().next() else {
            break;
        };
        previous_is_word = character.is_alphanumeric() || character == '-' || character == '_';
        result.push(character);
        index += character.len_utf8();
    }

    result
}

fn secret_prefix_at(text: &str) -> Option<usize> {
    for prefix in ["sk-", "key-", "token-"] {
        if let Some(rest) = text.strip_prefix(prefix) {
            let length: usize = rest
                .chars()
                .take_while(|character| {
                    character.is_ascii_alphanumeric() || *character == '-' || *character == '_'
                })
                .map(|character| character.len_utf8())
                .sum();

            if length >= 8 {
                return Some(prefix.len() + length);
            }
        }
    }
    None
}

fn redact_bearer(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut rest = text;

    while let Some(position) = rest.to_ascii_lowercase().find("bearer ") {
        result.push_str(&rest[..position + "bearer ".len()]);
        rest = &rest[position + "bearer ".len()..];

        let end = rest
            .find(|character: char| {
                character.is_whitespace() || character == '"' || character == '\''
            })
            .unwrap_or(rest.len());
        result.push_str("[redacted]");
        rest = &rest[end..];
    }

    result.push_str(rest);
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_provider_shaped_keys() {
        assert_eq!(
            redact("401 for key sk-abcdef1234567890"),
            "401 for key [redacted]"
        );
        assert_eq!(redact("key-aaaaaaaaaaaa"), "[redacted]");
        assert_eq!(redact("token-bbbbbbbbbbbb trailing"), "[redacted] trailing");
    }

    #[test]
    fn leaves_short_fragments_alone() {
        assert_eq!(redact("sk-short"), "sk-short");
        assert_eq!(redact("desk-abcdefgh"), "desk-abcdefgh");
    }

    #[test]
    fn removes_bearer_headers() {
        assert_eq!(
            redact("Authorization: Bearer abc.def-123"),
            "Authorization: Bearer [redacted]"
        );
    }

    #[test]
    fn keeps_ordinary_prose_intact() {
        let text = "The draft is 40% done; no source for that figure.";
        assert_eq!(redact(text), text);
    }

    #[test]
    fn handles_utf8_without_splitting_characters() {
        assert_eq!(
            redact("héllo sk-abcdef1234567890 wörld"),
            "héllo [redacted] wörld"
        );
    }
}
