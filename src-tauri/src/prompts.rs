// Keep the default prompt text next to the code that loads it, so the shipped
// defaults can never drift from what the app sends. Phase 5 and Phase 6 own the
// real prompt content; these placeholders exist so the wiring compiles.
use crate::error::{AppError, Result};
use crate::library::Library;

pub const REVIEW_PROMPT: &str = include_str!("../prompts/review.md");
pub const REFACTOR_PROMPT: &str = include_str!("../prompts/refactor.md");

pub const REVIEW: &str = "review";
pub const REFACTOR: &str = "refactor";
const MAX_PROMPT_CHARS: usize = 20_000;

pub fn default_for(kind: &str) -> Option<&'static str> {
    match kind {
        REVIEW => Some(REVIEW_PROMPT),
        REFACTOR => Some(REFACTOR_PROMPT),
        _ => None,
    }
}

fn override_key(kind: &str) -> Option<&'static str> {
    match kind {
        REVIEW => Some("prompt.review"),
        REFACTOR => Some("prompt.refactor"),
        _ => None,
    }
}

pub struct PromptView {
    pub text: String,
    pub is_default: bool,
}

pub fn get(library: &Library, kind: &str) -> Result<PromptView> {
    let default = default_for(kind)
        .ok_or_else(|| AppError::InvalidInput(format!("unknown prompt kind: {kind}")))?;
    let key = override_key(kind).expect("known kinds have keys");

    match library.settings().get(key)? {
        Some(text) if !text.trim().is_empty() => Ok(PromptView {
            text,
            is_default: false,
        }),
        _ => Ok(PromptView {
            text: default.to_string(),
            is_default: true,
        }),
    }
}

pub fn set(library: &Library, kind: &str, text: &str) -> Result<()> {
    let key = override_key(kind)
        .ok_or_else(|| AppError::InvalidInput(format!("unknown prompt kind: {kind}")))?;

    if text.chars().count() > MAX_PROMPT_CHARS {
        return Err(AppError::InvalidInput(
            "the prompt is longer than 20,000 characters".into(),
        ));
    }

    let default = default_for(kind).expect("known kinds have defaults");
    if text.trim().is_empty() || text == default {
        // Saving the default as an override would freeze it; treat it as reset.
        return library.settings().delete(key);
    }

    library.settings().set(key, text)
}

pub fn reset(library: &Library, kind: &str) -> Result<()> {
    let key = override_key(kind)
        .ok_or_else(|| AppError::InvalidInput(format!("unknown prompt kind: {kind}")))?;
    library.settings().delete(key)
}

#[cfg(test)]
mod tests {
    use crate::library::Library;

    #[test]
    fn defaults_and_overrides_round_trip() {
        let dir = tempfile::tempdir().expect("temp dir");
        let library = Library::open(dir.path()).expect("library");

        let initial = super::get(&library, super::REVIEW).expect("get");
        assert!(initial.is_default);
        assert!(initial.text.contains("Review"));

        super::set(&library, super::REVIEW, "custom rules").expect("set");
        let custom = super::get(&library, super::REVIEW).expect("get");
        assert!(!custom.is_default);
        assert_eq!(custom.text, "custom rules");

        super::reset(&library, super::REVIEW).expect("reset");
        assert!(super::get(&library, super::REVIEW).expect("get").is_default);
    }

    #[test]
    fn saving_the_default_text_clears_the_override() {
        let dir = tempfile::tempdir().expect("temp dir");
        let library = Library::open(dir.path()).expect("library");

        super::set(&library, super::REVIEW, "custom").expect("set");
        super::set(&library, super::REVIEW, super::REVIEW_PROMPT).expect("set default");
        assert!(super::get(&library, super::REVIEW).expect("get").is_default);
    }

    #[test]
    fn rejects_unknown_kinds_and_oversized_prompts() {
        let dir = tempfile::tempdir().expect("temp dir");
        let library = Library::open(dir.path()).expect("library");

        assert!(super::get(&library, "nope").is_err());
        assert!(super::set(&library, "nope", "x").is_err());
        assert!(super::set(&library, super::REVIEW, &"x".repeat(20_001)).is_err());
    }
}
