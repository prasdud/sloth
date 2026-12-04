// Kept in its own test binary: environment variables are process-global, and
// these tests must not race the library tests that run in parallel.
use std::ffi::OsString;

use sloth_note_lib::library::{default_library_dir, LIBRARY_DIR_ENV};

struct EnvGuard {
    key: &'static str,
    previous: Option<OsString>,
}

impl EnvGuard {
    fn set(key: &'static str, value: &str) -> Self {
        let previous = std::env::var_os(key);
        std::env::set_var(key, value);
        Self { key, previous }
    }

    fn remove(key: &'static str) -> Self {
        let previous = std::env::var_os(key);
        std::env::remove_var(key);
        Self { key, previous }
    }
}

impl Drop for EnvGuard {
    fn drop(&mut self) {
        match self.previous.take() {
            Some(value) => std::env::set_var(self.key, value),
            None => std::env::remove_var(self.key),
        }
    }
}

#[test]
fn env_override_wins_over_documents() {
    let _guard = EnvGuard::set(LIBRARY_DIR_ENV, "/tmp/sloth-test-library");

    let dir = default_library_dir().expect("resolve library dir");
    assert_eq!(dir, std::path::PathBuf::from("/tmp/sloth-test-library"));
}

#[test]
fn default_is_documents_sloth_note() {
    let _guard = EnvGuard::remove(LIBRARY_DIR_ENV);

    let dir = default_library_dir().expect("resolve library dir");
    assert!(
        dir.ends_with("Documents/Sloth Note"),
        "got {}",
        dir.display()
    );
}
