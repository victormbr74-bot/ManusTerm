//! Reads a SecureCRT `Sessions` folder chosen in the native dialog. The folder picker of the
//! web view differs between WebView2 and WKWebView, so the Windows and macOS builds (installed
//! and portable) share this native path.

use std::path::Path;

use serde::Serialize;
use tauri_plugin_dialog::DialogExt;

use crate::domain::AppResult;

const MAX_FILES: usize = 2000;
const MAX_FILE_SIZE: u64 = 1024 * 1024;
const MAX_TOTAL_SIZE: u64 = 32 * 1024 * 1024;
const MAX_DEPTH: usize = 16;

#[derive(Debug, Serialize)]
pub struct IniFile {
    /// Path relative to the parent of the chosen folder, with `/` separators.
    pub path: String,
    pub text: String,
}

#[derive(Debug, Serialize)]
pub struct IniFolder {
    pub files: Vec<IniFile>,
    /// Files left out because of the size, count or depth limits.
    pub limited: bool,
}

fn utf16(bytes: &[u8], read: fn([u8; 2]) -> u16) -> String {
    let units: Vec<u16> = bytes
        .chunks_exact(2)
        .map(|pair| read([pair[0], pair[1]]))
        .collect();
    String::from_utf16_lossy(&units)
}

pub fn decode(bytes: &[u8]) -> String {
    if let Some(rest) = bytes.strip_prefix(&[0xff, 0xfe]) {
        return utf16(rest, u16::from_le_bytes);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xfe, 0xff]) {
        return utf16(rest, u16::from_be_bytes);
    }
    let bytes = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes);
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        // Older SecureCRT versions wrote the ANSI code page; Latin-1 keeps ASCII fields intact.
        Err(_) => bytes.iter().map(|&byte| byte as char).collect(),
    }
}

pub fn read_folder(root: &Path) -> IniFolder {
    let prefix = match root.file_name() {
        Some(name) => name.to_string_lossy().into_owned(),
        None => String::new(),
    };
    let mut result = IniFolder {
        files: Vec::new(),
        limited: false,
    };
    let mut total = 0;
    let mut pending = vec![(root.to_path_buf(), prefix, 0)];
    while let Some((directory, relative, depth)) = pending.pop() {
        let Ok(entries) = std::fs::read_dir(&directory) else {
            continue;
        };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|entry| entry.file_name());
        for entry in entries {
            // symlink_metadata does not follow links, so the walk stays inside the folder.
            let Ok(metadata) = entry.path().symlink_metadata() else {
                continue;
            };
            let name = entry.file_name().to_string_lossy().into_owned();
            let child = if relative.is_empty() {
                name.clone()
            } else {
                format!("{relative}/{name}")
            };
            if metadata.is_dir() {
                if depth >= MAX_DEPTH {
                    result.limited = true;
                } else {
                    pending.push((entry.path(), child, depth + 1));
                }
                continue;
            }
            let ini = name.to_ascii_lowercase().ends_with(".ini");
            if !metadata.is_file() || !ini {
                continue;
            }
            let size = metadata.len();
            let full = result.files.len() >= MAX_FILES;
            if full || size > MAX_FILE_SIZE || total + size > MAX_TOTAL_SIZE {
                result.limited = true;
                continue;
            }
            let Ok(bytes) = std::fs::read(entry.path()) else {
                continue;
            };
            total += bytes.len() as u64;
            let text = decode(&bytes);
            result.files.push(IniFile { path: child, text });
        }
    }
    result
}

#[tauri::command]
pub async fn securecrt_sessions_pick(app: tauri::AppHandle) -> AppResult<Option<IniFolder>> {
    tokio::task::spawn_blocking(move || -> AppResult<Option<IniFolder>> {
        let Some(folder) = app.dialog().file().blocking_pick_folder() else {
            return Ok(None);
        };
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
        let bom = b"\xef\xbb\xbfS:\"Hostname\"=r1";
        std::fs::write(sessions.join("Lab").join("r1.ini"), bom).unwrap();
        std::fs::write(sessions.join("notes.txt"), b"ignored").unwrap();
        let mut utf16 = vec![0xff, 0xfe];
        for unit in "S:\"Hostname\"=r2".encode_utf16() {
            utf16.extend(unit.to_le_bytes());
        }
        std::fs::write(sessions.join("r2.ini"), utf16).unwrap();
        let folder = read_folder(&sessions);
        let mut files: Vec<_> = folder
            .files
            .iter()
            .map(|file| (file.path.as_str(), file.text.as_str()))
            .collect();
        files.sort();
        let expected = [
            ("Sessions/Lab/r1.ini", "S:\"Hostname\"=r1"),
            ("Sessions/r2.ini", "S:\"Hostname\"=r2"),
        ];
        assert_eq!(files, expected);
        assert!(!folder.limited);
    }
}
