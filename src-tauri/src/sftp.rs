use std::path::Path;

use russh_sftp::protocol::OpenFlags;
use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tokio::{fs::File, io::AsyncWriteExt};

use crate::{domain::AppResult, session::Sessions};

#[derive(Serialize)]
pub struct Listing {
    path: String,
    entries: Vec<Entry>,
    limited: bool,
}

#[derive(Serialize)]
pub struct Entry {
    name: String,
    directory: bool,
    file: bool,
    size: Option<u64>,
}

fn valid_path(path: &str) -> bool {
    !path.is_empty() && path.len() <= 4096 && !path.chars().any(char::is_control)
}

fn valid_name(name: &str) -> bool {
    valid_path(name) && !name.contains('/') && name != "." && name != ".."
}

#[tauri::command]
pub async fn sftp_list(sessions: State<'_, Sessions>, id: u32, path: String) -> AppResult<Listing> {
    if !valid_path(&path) {
        return Err("sftp".into());
    }
    let connection = sessions.ssh_connection(id)?;
    let sftp = connection.sftp().await?;
    let canonical = sftp.canonicalize(path).await.map_err(|_| "sftp")?;
    if !valid_path(&canonical) {
        return Err("sftp".into());
    }
    let remote = sftp.read_dir(&canonical).await.map_err(|_| "sftp")?;
    let mut limited = false;
    let mut entries = Vec::new();
    for entry in remote {
        if entries.len() == 5000 {
            limited = true;
            break;
        }
        let name = entry.file_name();
        if !valid_name(&name) {
            limited = true;
            continue;
        }
        let metadata = entry.metadata();
        entries.push(Entry {
            name,
            directory: metadata.is_dir(),
            file: metadata.file_type().is_file(),
            size: metadata.size,
        });
    }
    entries.sort_by(|left, right| {
        right
            .directory
            .cmp(&left.directory)
            .then_with(|| left.name.cmp(&right.name))
    });
    Ok(Listing {
        path: canonical,
        entries,
        limited,
    })
}

#[tauri::command]
pub async fn sftp_upload(
    app: AppHandle,
    sessions: State<'_, Sessions>,
    id: u32,
    path: String,
) -> AppResult<bool> {
    if !valid_path(&path) {
        return Err("sftp".into());
    }
    let selection = tokio::task::spawn_blocking(move || app.dialog().file().blocking_pick_file())
        .await
        .map_err(|_| "sftp")?;
    let Some(selection) = selection else {
        return Ok(false);
    };
    let local = selection.into_path().map_err(|_| "sftp")?;
    let name = local
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| valid_name(name))
        .ok_or("sftp")?;
    let mut source = File::open(&local).await.map_err(|_| "sftp")?;
    if !source.metadata().await.map_err(|_| "sftp")?.is_file() {
        return Err("sftp".into());
    }
    let connection = sessions.ssh_connection(id)?;
    let sftp = connection.sftp().await?;
    let directory = sftp.canonicalize(path).await.map_err(|_| "sftp")?;
    let remote = format!("{}/{name}", directory.trim_end_matches('/'));
    let mut target = sftp
        .open_with_flags(
            &remote,
            OpenFlags::WRITE | OpenFlags::CREATE | OpenFlags::EXCLUDE,
        )
        .await
        .map_err(|_| "sftp")?;
    let copied = tokio::io::copy(&mut source, &mut target).await;
    let closed = target.close().await;
    if copied.is_err() || closed.is_err() {
        let _ = sftp.remove_file(&remote).await;
        return Err("sftp".into());
    }
    Ok(true)
}

#[tauri::command]
pub async fn sftp_download(
    app: AppHandle,
    sessions: State<'_, Sessions>,
    id: u32,
    path: String,
) -> AppResult<bool> {
    if !valid_path(&path) {
        return Err("sftp".into());
    }
    let suggested: String = path
        .rsplit('/')
        .next()
        .unwrap_or_default()
        .chars()
        .map(|character| {
            if "\\:*?\"<>|".contains(character) {
                '_'
            } else {
                character
            }
        })
        .take(120)
        .collect();
    if !valid_name(&suggested) {
        return Err("sftp".into());
    }
    let selection = tokio::task::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_file_name(suggested)
            .blocking_save_file()
    })
    .await
    .map_err(|_| "sftp")?;
    let Some(selection) = selection else {
        return Ok(false);
    };
    let local = selection.into_path().map_err(|_| "sftp")?;
    if local.try_exists().map_err(|_| "sftp")? {
        return Err("transcriptExists".into());
    }
    let parent = local
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    let temporary = tempfile::NamedTempFile::new_in(parent).map_err(|_| "sftp")?;
    let mut target = File::from_std(temporary.reopen().map_err(|_| "sftp")?);
    let connection = sessions.ssh_connection(id)?;
    let sftp = connection.sftp().await?;
    if !sftp
        .metadata(&path)
        .await
        .map_err(|_| "sftp")?
        .file_type()
        .is_file()
    {
        return Err("sftp".into());
    }
    let mut source = sftp.open(path).await.map_err(|_| "sftp")?;
    tokio::io::copy(&mut source, &mut target)
        .await
        .map_err(|_| "sftp")?;
    target.flush().await.map_err(|_| "sftp")?;
    drop(target);
    source.close().await.map_err(|_| "sftp")?;
    temporary.persist_noclobber(local).map_err(|error| {
        if error.error.kind() == std::io::ErrorKind::AlreadyExists {
            "transcriptExists"
        } else {
            "sftp"
        }
    })?;
    Ok(true)
}
