use keyring::Entry;

const KEYRING_SERVICE: &str = "org.voxchat.desktop";

pub struct KeyringSecretStore;

impl KeyringSecretStore {
    fn entry_for(server_url: &str) -> Result<Entry, String> {
        let account_key = format!("refresh_token::{server_url}");
        Entry::new(KEYRING_SERVICE, &account_key)
            .map_err(|e| format!("Failed to access OS keyring: {e}"))
    }

    pub fn save_refresh_token(server_url: &str, refresh_token: &str) -> Result<(), String> {
        let entry = Self::entry_for(server_url)?;
        entry
            .set_password(refresh_token)
            .map_err(|e| format!("Failed to store refresh token in OS keyring: {e}"))
    }

    pub fn load_refresh_token(server_url: &str) -> Result<Option<String>, String> {
        let entry = Self::entry_for(server_url)?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("Failed to read refresh token from OS keyring: {e}")),
        }
    }

    pub fn delete_refresh_token(server_url: &str) -> Result<(), String> {
        let entry = Self::entry_for(server_url)?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!(
                "Failed to remove refresh token from OS keyring: {e}"
            )),
        }
    }
}
