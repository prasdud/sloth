use std::sync::Mutex;

use crate::error::{AppError, Result};

pub const KEYCHAIN_SERVICE: &str = "app.slothnote.desktop";
pub const DEEPSEEK_ACCOUNT: &str = "deepseek";

/// Secret storage. The macOS implementation talks to the Keychain; tests use
/// the in-memory variant. Secrets never touch SQLite, the config file, or logs.
pub trait SecretStore: Send + Sync {
    fn set(&self, account: &str, secret: &str) -> Result<()>;
    fn get(&self, account: &str) -> Result<Option<String>>;
    fn delete(&self, account: &str) -> Result<()>;
}

#[derive(Debug, Default)]
pub struct MemorySecrets {
    values: Mutex<std::collections::HashMap<String, String>>,
}

impl MemorySecrets {
    pub fn new() -> Self {
        Self::default()
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, std::collections::HashMap<String, String>> {
        self.values
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

impl SecretStore for MemorySecrets {
    fn set(&self, account: &str, secret: &str) -> Result<()> {
        self.lock().insert(account.to_string(), secret.to_string());
        Ok(())
    }

    fn get(&self, account: &str) -> Result<Option<String>> {
        Ok(self.lock().get(account).cloned())
    }

    fn delete(&self, account: &str) -> Result<()> {
        self.lock().remove(account);
        Ok(())
    }
}

/// The real Keychain. `security-framework` reports "not found" as an error code,
/// which is a normal state (no key configured), not a failure.
pub struct MacKeychain {
    service: String,
}

impl MacKeychain {
    pub fn new() -> Self {
        Self {
            service: KEYCHAIN_SERVICE.to_string(),
        }
    }
}

impl Default for MacKeychain {
    fn default() -> Self {
        Self::new()
    }
}

impl SecretStore for MacKeychain {
    fn set(&self, account: &str, secret: &str) -> Result<()> {
        use security_framework::passwords::set_generic_password;

        set_generic_password(&self.service, account, secret.as_bytes()).map_err(|error| {
            AppError::Keychain(format!("could not store the key (status {})", error.code()))
        })
    }

    fn get(&self, account: &str) -> Result<Option<String>> {
        use security_framework::passwords::get_generic_password;

        match get_generic_password(&self.service, account) {
            Ok(bytes) => String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| AppError::Keychain("the stored key is not valid UTF-8".into())),
            Err(error) if error.code() == -25300 => Ok(None),
            Err(error) => Err(AppError::Keychain(format!(
                "could not read the key (status {})",
                error.code()
            ))),
        }
    }

    fn delete(&self, account: &str) -> Result<()> {
        use security_framework::passwords::delete_generic_password;

        match delete_generic_password(&self.service, account) {
            Ok(()) => Ok(()),
            Err(error) if error.code() == -25300 => Ok(()),
            Err(error) => Err(AppError::Keychain(format!(
                "could not delete the key (status {})",
                error.code()
            ))),
        }
    }
}
