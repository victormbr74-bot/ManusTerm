use crate::{domain::AppResult, protocols::local::ScriptKind, session::Sessions};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    path::PathBuf,
    process::{Child, ChildStdin},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::State;
use tokio::sync::{Mutex as AsyncMutex, mpsc};

struct Script {
    process: Mutex<Child>,
    input: Mutex<ChildStdin>,
    output: AsyncMutex<mpsc::Receiver<String>>,
    _wrapper: tempfile::TempPath,
}

#[derive(Default)]
pub struct SessionScripts(Mutex<HashMap<u32, Arc<Script>>>);

impl SessionScripts {
    fn get(&self, id: u32) -> AppResult<Arc<Script>> {
        self.0
            .lock()
            .expect("script map lock")
            .get(&id)
            .cloned()
            .ok_or_else(|| "sessionClosed".into())
    }

    pub fn stop(&self, id: u32) {
        if let Some(script) = self.0.lock().expect("script map lock").remove(&id) {
            script.stop();
        }
    }

    pub fn stop_all(&self) {
        for (_, script) in self.0.lock().expect("script map lock").drain() {
            script.stop();
        }
    }
}

impl Script {
    fn stop(&self) {
        let mut child = self.process.lock().expect("script process lock");
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn uses_crt(source: &str, kind: ScriptKind) -> bool {
    let mut quote = None;
    for line in source.lines() {
        let line = line.trim_start();
        if line
            .strip_prefix('#')
            .is_some_and(|line| line.trim_start().starts_with("$interface"))
        {
            return true;
        }
        if matches!(kind, ScriptKind::Vbs) && line.starts_with("rem ") {
            continue;
        }
        let mut chars = line.char_indices().peekable();
        let mut previous = ' ';
        while let Some((i, ch)) = chars.next() {
            if let Some(delimiter) = quote {
                if ch == delimiter {
                    quote = None;
                } else if ch == '\\' && matches!(kind, ScriptKind::Py) {
                    chars.next();
                }
            } else if ch == '#' || (ch == '\'' && matches!(kind, ScriptKind::Vbs)) {
                break;
            } else if matches!(ch, '\'' | '"') {
                quote = Some(ch);
            } else if ch == 'c' && !(previous.is_ascii_alphanumeric() || previous == '_') {
                if line[i..]
                    .strip_prefix("crt")
                    .is_some_and(|rest| rest.trim_start().starts_with('.'))
                {
                    return true;
                }
            }
            previous = ch;
        }
    }
    false
}

#[tauri::command]
pub async fn session_script_start(
    id: Option<u32>,
    path: String,
    script_kind: ScriptKind,
    sessions: State<'_, Sessions>,
    scripts: State<'_, SessionScripts>,
) -> AppResult<bool> {
    let path = PathBuf::from(path);
    if path.as_os_str().len() > 4096
        || !path.is_absolute()
        || !path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case(script_kind.extension()))
    {
        return Err("invalidScriptPath".into());
    }
    if !path.is_file() {
        return Err("invalidScriptPath".into());
    }
    let mut data = Vec::new();
    std::fs::File::open(&path)
        .map_err(|_| "invalidScriptPath")?
        .take(2 * 1024 * 1024)
        .read_to_end(&mut data)
        .map_err(|_| "invalidScriptPath")?;
    let encoding = if data.starts_with(&[255, 254]) {
        "utf-16le"
    } else if data.iter().any(|byte| !byte.is_ascii()) && std::str::from_utf8(&data).is_ok() {
        "utf-8"
    } else {
        "ansi"
    };
    let source: String = data
        .iter()
        .copied()
        .filter(|byte| *byte != 0)
        .map(|byte| char::from(byte.to_ascii_lowercase()))
        .collect();
    if !uses_crt(
        source.trim_start_matches("ï»¿").trim_start_matches("ÿþ"),
        script_kind,
    ) {
        return Ok(false);
    }
    let id = id
        .filter(|id| sessions.contains(*id))
        .ok_or("scriptNeedsSession")?;
    let mut running = scripts.0.lock().expect("script map lock");
    if running.contains_key(&id) {
        return Err("scriptAlreadyRunning".into());
    }
    let script = spawn(&path, script_kind, encoding)?;
    running.insert(id, Arc::new(script));
    Ok(true)
}

fn spawn(path: &std::path::Path, kind: ScriptKind, encoding: &str) -> AppResult<Script> {
    use std::process::{Command, Stdio};
    let (mut command, wrapper_source): (Command, &[u8]) = match kind {
        ScriptKind::Py => {
            let (python, launcher) = crate::protocols::local::python_executable()?;
            let mut command = Command::new(python);
            if launcher {
                command.arg("-3");
            }
            command.args(["-u"]).env("PYTHONIOENCODING", "utf-8");
            (command, include_bytes!("session_script.py"))
        }
        ScriptKind::Vbs => {
            #[cfg(windows)]
            {
                let mut command = Command::new(crate::protocols::local::vbscript_executable()?);
                command.args(["//NoLogo", "//E:VBScript"]);
                (command, include_bytes!("session_script.vbs"))
            }
            #[cfg(not(windows))]
            return Err("vbscriptMissing".into());
        }
    };
    let mut wrapper = tempfile::Builder::new()
        .prefix("manusterm-")
        .suffix(&format!(".{}", kind.extension()))
        .tempfile()
        .map_err(|_| "scriptStart")?;
    wrapper
        .write_all(wrapper_source)
        .map_err(|_| "scriptStart")?;
    // cscript denies sharing with an open writer on Windows.
    let wrapper = wrapper.into_temp_path();
    command.arg(wrapper.as_os_str()).arg(path);
    if matches!(kind, ScriptKind::Vbs) {
        command.arg(encoding);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut process = command
        .current_dir(path.parent().ok_or("invalidScriptPath")?)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "scriptStart")?;
    let input = process.stdin.take().ok_or("scriptStart")?;
    let stdout = process.stdout.take().ok_or("scriptStart")?;
    let (tx, rx) = mpsc::channel(4);
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).split(b'\n') {
            let Ok(line) = line else { break };
            if line.len() > 512 * 1024 {
                break;
            }
            let message = String::from_utf8_lossy(&line)
                .trim_end_matches('\r')
                .to_owned();
            if tx.blocking_send(message).is_err() {
                break;
            }
        }
    });
    Ok(Script {
        process: Mutex::new(process),
        input: Mutex::new(input),
        output: AsyncMutex::new(rx),
        _wrapper: wrapper,
    })
}

#[tauri::command]
pub async fn session_script_poll(id: u32, scripts: State<'_, SessionScripts>) -> AppResult<String> {
    let script = scripts.get(id)?;
    let mut output = script.output.lock().await;
    match tokio::time::timeout(Duration::from_secs(1), output.recv()).await {
        Err(_) => Ok(String::new()),
        Ok(Some(line)) => Ok(line),
        Ok(None) => Err("scriptFailed".into()),
    }
}

#[tauri::command]
pub async fn session_script_reply(
    id: u32,
    reply: String,
    scripts: State<'_, SessionScripts>,
) -> AppResult<()> {
    if reply.len() > 5 * 1024 * 1024 || reply.contains(['\r', '\n']) {
        return Err("scriptFailed".into());
    }
    let script = scripts.get(id)?;
    tokio::task::spawn_blocking(move || {
        let mut input = script.input.lock().expect("script input lock");
        writeln!(input, "{reply}").map_err(|_| "scriptFailed".into())
    })
    .await
    .map_err(|_| "scriptFailed")?
}

#[tauri::command]
pub fn session_script_stop(id: u32, scripts: State<'_, SessionScripts>) {
    scripts.stop(id);
}
