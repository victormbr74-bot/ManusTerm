use std::{collections::HashMap, io, path::PathBuf};

use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tokio::{
    fs::{File, OpenOptions},
    io::AsyncWriteExt,
    sync::Mutex,
};

use crate::{domain::AppResult, session::Sessions};

#[derive(Default)]
pub struct SessionLogs(Mutex<HashMap<u32, File>>);

impl SessionLogs {
    pub async fn stop(&self, id: u32) {
        self.0.lock().await.remove(&id);
    }
}

#[tauri::command]
pub async fn terminal_log_start(
    app: AppHandle,
    logs: State<'_, SessionLogs>,
    sessions: State<'_, Sessions>,
    id: u32,
) -> AppResult<bool> {
    if !sessions.contains(id) {
        return Err("sessionClosed".into());
    }
    let selected = tokio::task::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_file_name(format!("manusterm-session-{id}.log"))
            .add_filter("Text", &["log", "txt"])
            .blocking_save_file()
            .map(|file| file.into_path().map_err(|_| "sessionLog"))
            .transpose()
    })
    .await
    .map_err(|_| "sessionLog")??;
    let Some(path): Option<PathBuf> = selected else {
        return Ok(false);
    };
    let mut active = logs.0.lock().await;
    if !sessions.contains(id) {
        return Err("sessionClosed".into());
    }
    if active.contains_key(&id) {
        return Ok(true);
    }
    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .await
        .map_err(|error| {
            if error.kind() == io::ErrorKind::AlreadyExists {
                "transcriptExists"
            } else {
                "sessionLog"
            }
        })?;
    active.insert(id, file);
    Ok(true)
}

#[tauri::command]
pub async fn terminal_log_append(
    logs: State<'_, SessionLogs>,
    id: u32,
    text: String,
) -> AppResult<()> {
    if text.len() > 512 * 1024 {
        return Err("sessionLog".into());
    }
    let mut active = logs.0.lock().await;
    if let Some(file) = active.get_mut(&id) {
        if file.write_all(text.as_bytes()).await.is_err() || file.flush().await.is_err() {
            active.remove(&id);
            return Err("sessionLog".into());
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn terminal_log_stop(logs: State<'_, SessionLogs>, id: u32) -> AppResult<()> {
    logs.stop(id).await;
    Ok(())
}
