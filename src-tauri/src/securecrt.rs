//! Reads a SecureCRT `Sessions` folder chosen in the native dialog. The folder picker of the web view differs between
//! WebView2 and WKWebView, so the Windows and macOS builds (installed and portable) share this native path.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri_plugin_dialog::DialogExt;

use crate::domain::AppResult;

const MAX_FILES: usize = 2000;
const MAX_FILE_SIZE: u64 = 1024 * 1024;
const MAX_TOTAL_SIZE: u64 = 32 * 1024 * 1024;
const MAX_DEPTH: usize = 16;

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct IniFile {
    /// Path relative to the parent of the chosen folder, with `/` separators (for example `Sessions/Lab/r1.ini`).
    pub path: String,
    pub text: String,
}

#[derive(Debug, Serialize)]
pub struct IniFolder {
    pub files: Vec<IniFile>,
    /// Files left out because of the size, count or depth limits.
    pub limited: bool,
}

pub fn decode(bytes: &[u8]) -> String {
    if let Some(rest) = bytes.strip_prefix(&[0xff, 0xfe]) {
        let units: Vec<u16> = rest.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
        return String::from_utf16_lossy(&units);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xfe, 0xff]) {
        let units: Vec<u16> = rest.chunks_exact(2).map(|pair| u16::from_be_bytes([pair[0], pair[1]])).collect();
        return String::from_utf16_lossy(&units);
    }
    let bytes = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes);
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        // Older SecureCRT versions wrote the ANSI code page; Latin-1 keeps the ASCII fields intact.
        Err(_) => bytes.iter().map(|&byte| byte as char).collect(),
    }
}

pub fn read_folder(root: &Path) -> IniFolder {
    let prefix = root.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
    let mut result = IniFolder { files: Vec::new(), limited: false };
    let mut total = 0;
    let mut pending: Vec<(PathBuf, String, usize)> = vec![(root.to_path_buf(), prefix, 0)];
    while let Some((directory, relative, depth)) = pending.pop() {
        let Ok(entries) = std::fs::read_dir(&directory) else { continue };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|entry| entry.file_name());
        for entry in entries {
            // symlink_metadata does not follow links, so a link cannot lead the walk outside the chosen folder.
            let Ok(metadata) = entry.path().symlink_metadata() else { continue };
            let name = entry.file_name().to_string_lossy().into_owned();
            let child = if relative.is_empty() { name.clone() } else { format!("{relative}/{name}") };
            if metadata.is_dir() {
                if depth + 1 > MAX_DEPTH { result.limited = true; } else { pending.push((entry.path(), child, depth + 1)); }
                continue;
            }
            if !metadata.is_file() || !name.to_ascii_lowercase().ends_with(".ini") {
                continue;
            }
            if result.files.len() >= MAX_FILES || metadata.len() > MAX_FILE_SIZE || total + metadata.len() > MAX_TOTAL_SIZE {
                result.limited = true;
                continue;
            }
            let Ok(bytes) = std::fs::read(entry.path()) else { continue };
            total += bytes.len() as u64;
            result.files.push(IniFile { path: child, text: decode(&bytes) });
        }
    }
    result
}

#[tauri::command]
pub async fn securecrt_sessions_pick(app: tauri::AppHandle) -> AppResult<Option<IniFolder>> {
    tokio::task::spawn_blocking(move || {
        let Some(folder) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
        let path = folder.into_path().map_err(|_| "secureCrtFolder")?;
        Ok(Some(read_folder(&path)))
    })
    .await
    .map_err(|_| "secureCrtFolder")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_nested_session_files_with_relative_paths() {
        let directory = tempfile::tempdir().unwrap();
        let sessions = directory.path().join("Sessions");
        std::fs::create_dir_all(sessions.join("Lab")).unwrap();
        std::fs::write(sessions.join("Lab").join("r1.ini"), b"\xef\xbb\xbfS:\"Hostname\"=r1").unwrap();
        std::fs::write(sessions.join("notes.txt"), b"ignored").unwrap();
        let utf16: Vec<u8> = [0xff, 0xfe].into_iter()
            .chain("S:\"Hostname\"=r2".encode_utf16().flat_map(u16::to_le_bytes)).collect();
        std::fs::write(sessions.join("r2.ini"), utf16).unwrap();
        let folder = read_folder(&sessions);
        let mut files: Vec<_> = folder.files.iter().map(|file| (file.path.as_str(), file.text.as_str())).collect();
        files.sort();
        assert_eq!(files, [("Sessions/Lab/r1.ini", "S:\"Hostname\"=r1"), ("Sessions/r2.ini", "S:\"Hostname\"=r2")]);
        assert!(!folder.limited);
    }
}
