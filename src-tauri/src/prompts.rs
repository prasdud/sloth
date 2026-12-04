// Keep the default prompt text next to the code that loads it, so the shipped
// defaults can never drift from what the app sends. Phase 5 and Phase 6 own the
// real prompt content; these placeholders exist so the wiring compiles.
pub const REVIEW_PROMPT: &str = include_str!("../prompts/review.md");
pub const REFACTOR_PROMPT: &str = include_str!("../prompts/refactor.md");
