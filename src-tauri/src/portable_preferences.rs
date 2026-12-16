use std::{collections::BTreeMap, io::Write, path::PathBuf, sync::Mutex};

use tauri::{AppHandle, Manager};

use crate::domain::AppResult;

pub struct PortablePreferences {
    path: PathBuf,
    values: Mutex<BTreeMap<String, String>>,
}

impl PortablePreferences {
    #[cfg(any(target_os = "macos", test))]
    pub fn open(path: PathBuf) -> std::io::Result<Self> {
        let values = match std::fs::read(&path) {
            Ok(bytes) if bytes.len() <= 8 * 1024 * 1024 => serde_json::from_slice(&bytes)?,
            Ok(_) => {
                return Err(std::io::Error::other(
                    "Arquivo de preferências excede o limite",
                ));
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
            Err(error) => return Err(error),
        };
        Ok(Self {
            path,
            values: Mutex::new(values),
        })
    }

    fn write(&self, key: String, value: Option<String>) -> AppResult<()> {
        if !key.starts_with("manusterm.")
            || key.len() > 128
            || value
                .as_ref()
                .is_some_and(|value| value.len() > 4 * 1024 * 1024)
        {
            return Err("portablePreferences".into());
        }
        let mut values = self.values.lock().map_err(|_| "portablePreferences")?;
        if values.get(&key) == value.as_ref() {
            return Ok(());
        }
        let mut updated = values.clone();
        if let Some(value) = value {
            updated.insert(key, value);
        } else {
            updated.remove(&key);
        }
        let saved = serde_json::to_vec(&updated).map_err(|_| "portablePreferences")?;
        if saved.len() > 8 * 1024 * 1024 {
            return Err("portablePreferences".into());
        }
        let directory = self.path.parent().ok_or("portablePreferences")?;
        let mut file =
            tempfile::NamedTempFile::new_in(directory).map_err(|_| "portablePreferences")?;
        file.write_all(&saved).map_err(|_| "portablePreferences")?;
        file.as_file()
            .sync_all()
            .map_err(|_| "portablePreferences")?;
        file.persist(&self.path)
            .map_err(|_| "portablePreferences")?;
        *values = updated;
        Ok(())
    }
}

#[tauri::command]
pub fn portable_preferences_read(app: AppHandle) -> AppResult<BTreeMap<String, String>> {
    let preferences = app
        .try_state::<PortablePreferences>()
        .ok_or("portablePreferences")?;
    let values = preferences
        .values
        .lock()
        .map_err(|_| "portablePreferences")?;
    Ok(values.clone())
}

#[tauri::command]
pub async fn portable_preferences_write(
    app: AppHandle,
    key: String,
    value: Option<String>,
) -> AppResult<()> {
    tokio::task::spawn_blocking(move || {
        let preferences = app
            .try_state::<PortablePreferences>()
            .ok_or("portablePreferences")?;
        preferences.write(key, value)
    })
    .await
    .map_err(|_| "portablePreferences")?
}

#[cfg(test)]
mod tests {
    use super::PortablePreferences;

    #[test]
    fn persists_preferences_with_the_portable_folder() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("preferences.json");
        let preferences = PortablePreferences::open(path.clone()).unwrap();
        preferences
            .write("manusterm.theme".into(), Some("dark".into()))
            .unwrap();
        preferences
            .write("manusterm.language".into(), Some("pt-BR".into()))
            .unwrap();
        preferences
            .write("manusterm.language".into(), None)
            .unwrap();
        let reopened = PortablePreferences::open(path).unwrap();
        let values = reopened.values.lock().unwrap();
        assert_eq!(
            values.get("manusterm.theme").map(String::as_str),
            Some("dark")
        );
        assert!(!values.contains_key("manusterm.language"));
    }
}
