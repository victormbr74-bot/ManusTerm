use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
};

use portable_pty::{CommandBuilder, PtySize, native_pty_system};
use serde::Deserialize;

use crate::{
    domain::{AppResult, Dimensions, Shell},
    session::{Input, Transport},
};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ScriptKind {
    Py,
    Vbs,
}

impl ScriptKind {
    pub fn extension(self) -> &'static str {
        match self {
            Self::Py => "py",
            Self::Vbs => "vbs",
        }
    }
}

fn path_executable(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .filter(|directory| directory.is_absolute())
        .map(|directory| directory.join(name))
        .find(|executable| executable.is_file())
}

pub fn python_executable() -> AppResult<(PathBuf, bool)> {
    #[cfg(windows)]
    {
        let launcher = std::env::var_os("SystemRoot")
            .map(|root| PathBuf::from(root).join("py.exe"))
            .filter(|path| path.is_absolute() && path.is_file())
            .or_else(|| path_executable("py.exe"));
        if let Some(path) = launcher {
            return Ok((path, true));
        }
        return path_executable("python3.exe")
            .or_else(|| path_executable("python.exe"))
            .map(|path| (path, false))
            .ok_or_else(|| "pythonMissing".into());
    }
    #[cfg(not(windows))]
    path_executable("python3")
        .map(|path| (path, false))
        .ok_or_else(|| "pythonMissing".into())
}

#[cfg(windows)]
pub fn vbscript_executable() -> AppResult<PathBuf> {
    std::env::var_os("SystemRoot")
        .map(|root| PathBuf::from(root).join("System32/cscript.exe"))
        .filter(|path| path.is_absolute() && path.is_file())
        .ok_or_else(|| "vbscriptMissing".into())
}

fn script_command(kind: ScriptKind, path: &Path) -> AppResult<CommandBuilder> {
    if !path.is_absolute()
        || !path
            .extension()
            .and_then(|name| name.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case(kind.extension()))
        || !path.is_file()
    {
        return Err("invalidScriptPath".into());
    }
    let mut command = match kind {
        ScriptKind::Py => {
            let (python, launcher) = python_executable()?;
            let mut command = CommandBuilder::new(python);
            if launcher {
                command.arg("-3");
            }
            command.arg("-u");
            command.env("PYTHONIOENCODING", "utf-8");
            command
        }
        ScriptKind::Vbs => {
            #[cfg(windows)]
            {
                let mut command = CommandBuilder::new(vbscript_executable()?);
                command.arg("//NoLogo");
                command
            }
            #[cfg(not(windows))]
            return Err("vbscriptMissing".into());
        }
    };
    command.arg(path);
    if let Some(parent) = path.parent() {
        command.cwd(parent);
    }
    command.env("TERM", "xterm-256color");
    Ok(command)
}

fn command(shell: Shell) -> AppResult<CommandBuilder> {
    #[cfg(windows)]
    let path = {
        let root = PathBuf::from(std::env::var_os("SystemRoot").ok_or("shellMissing")?);
        let executable = match shell {
            Shell::Default => "WindowsPowerShell/v1.0/powershell.exe",
            Shell::Cmd => "cmd.exe",
            Shell::Wsl => "wsl.exe",
            Shell::Bash => return Err("shellUnsupported".into()),
        };
        root.join("System32").join(executable)
    };
    #[cfg(not(windows))]
    let path = match shell {
        Shell::Default => PathBuf::from(if cfg!(target_os = "macos") {
            "/bin/zsh"
        } else {
            "/bin/sh"
        }),
        Shell::Bash => PathBuf::from("/bin/bash"),
        Shell::Cmd | Shell::Wsl => return Err("shellUnsupported".into()),
    };
    if !path.is_absolute() || !path.is_file() {
        return Err("shellMissing".into());
    }
    let mut builder = CommandBuilder::new(path);
    builder.env("TERM", "xterm-256color");
    builder.env("COLORTERM", "truecolor");
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
    if let Some(home) = home {
        builder.cwd(home);
    }
    Ok(builder)
}

fn size(dimensions: Dimensions) -> PtySize {
    PtySize {
        rows: dimensions.rows,
        cols: dimensions.cols,
        pixel_width: 0,
        pixel_height: 0,
    }
}

pub async fn start(shell: Shell, dimensions: Dimensions, parts: Transport) -> AppResult<()> {
    start_command(move || command(shell), dimensions, parts).await
}

pub async fn start_script(
    kind: ScriptKind,
    path: PathBuf,
    dimensions: Dimensions,
    parts: Transport,
) -> AppResult<()> {
    start_command(move || script_command(kind, &path), dimensions, parts)
        .await
        .map_err(|error| {
            if error == "shellStart" {
                "scriptStart".into()
            } else {
                error
            }
        })
}

async fn start_command(
    build: impl FnOnce() -> AppResult<CommandBuilder> + Send + 'static,
    dimensions: Dimensions,
    parts: Transport,
) -> AppResult<()> {
    let (mut child, mut reader, mut writer, master) = tokio::task::spawn_blocking(move || {
        let command = build()?;
        let pair = native_pty_system()
            .openpty(size(dimensions))
            .map_err(|_| "ptyOpen")?;
        let reader = pair.master.try_clone_reader().map_err(|_| "ptyOpen")?;
        let writer = pair.master.take_writer().map_err(|_| "ptyOpen")?;
        let child = pair
            .slave
            .spawn_command(command)
            .map_err(|_| "shellStart")?;
        Ok::<_, String>((child, reader, writer, pair.master))
    })
    .await
    .map_err(|_| "shellStart")??;

    let Transport {
        mut input,
        mut stop,
        output,
        ..
    } = parts;
    let read_output = output.clone();
    let (ended, mut ended_rx) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || {
        let mut buffer = [0; 16384];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) => break,
                Ok(len) if read_output.send_blocking(buffer[..len].to_vec()) => {}
                Ok(_) => break,
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(error) if error.kind() == std::io::ErrorKind::BrokenPipe => break,
                // Unix PTYs can return EIO when the last slave closes.
                Err(error) if cfg!(unix) && error.raw_os_error() == Some(5) => break,
                Err(_) => {
                    read_output.fail("terminalIo");
                    break;
                }
            }
        }
        let _ = ended.send(());
    });
    let (writes, mut queue) = tokio::sync::mpsc::channel::<Vec<u8>>(1);
    let write_output = output.clone();
    let (writer_ended, mut writer_ended_rx) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || {
        while let Some(bytes) = queue.blocking_recv() {
            if writer
                .write_all(&bytes)
                .and_then(|()| writer.flush())
                .is_err()
            {
                write_output.fail("terminalIo");
                break;
            }
        }
        let _ = writer_ended.send(());
    });

    // ConPTY can wait for a cursor report while resizing. Keep input writes independent.
    let (sizes, mut pending_size) = tokio::sync::watch::channel(dimensions);
    let (resize_ended, mut resize_ended_rx) = tokio::sync::oneshot::channel();
    let resize_output = output.clone();
    tokio::spawn(async move {
        let mut master = master;
        while pending_size.changed().await.is_ok() {
            let dimensions = *pending_size.borrow_and_update();
            let result = tokio::task::spawn_blocking(move || {
                let resized = master.resize(size(dimensions)).is_ok();
                (master, resized)
            })
            .await;
            let Ok((returned, resized)) = result else {
                return;
            };
            master = returned;
            if !resized {
                resize_output.fail("terminalIo");
                break;
            }
        }
        let _ = resize_ended.send(());
        let _ = tokio::task::spawn_blocking(move || drop(master)).await;
    });

    tokio::spawn(async move {
        let forward = async {
            while let Some(operation) = input.recv().await {
                match operation {
                    Input::TelnetErase => {}
                    Input::Data(bytes) => {
                        if writes.send(bytes).await.is_err() {
                            break;
                        }
                    }
                    Input::Resize(dimensions) => {
                        sizes.send_replace(dimensions);
                    }
                }
            }
        };
        let child_exited = async {
            let mut interval = tokio::time::interval(std::time::Duration::from_millis(250));
            loop {
                interval.tick().await;
                match child.try_wait() {
                    Ok(Some(_)) | Err(_) => break,
                    Ok(None) => {}
                }
            }
        };
        tokio::select! {
            _ = stop.changed() => {},
            _ = &mut ended_rx => {},
            _ = &mut writer_ended_rx => {},
            _ = &mut resize_ended_rx => {},
            _ = forward => {},
            _ = child_exited => {},
        }
        drop(writes);
        drop(sizes);
        drop(output);
        std::thread::spawn(move || {
            if matches!(child.try_wait(), Ok(None)) {
                let _ = child.kill();
            }
            let _ = child.wait();
        });
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::{Sessions, Start};

    #[tokio::test]
    async fn executes_a_real_local_shell_over_pty() {
        let sessions = Sessions::default();
        let (live, parts) = sessions.prepare().unwrap();
        let shell = if cfg!(windows) {
            Shell::Cmd
        } else {
            Shell::Default
        };
        start(shell, Dimensions { cols: 80, rows: 24 }, parts)
            .await
            .unwrap();
        let Start::Opened { id } = sessions.register(live).unwrap();
        sessions
            .input(
                id,
                Input::Resize(Dimensions {
                    cols: 100,
                    rows: 30,
                }),
            )
            .unwrap();
        let command = if cfg!(windows) {
            "echo MANUS%OS%PTY\r"
        } else {
            "printf 'MANUS%sPTY\\n' OK\r"
        };
        let expected = if cfg!(windows) {
            "MANUSWindows_NTPTY"
        } else {
            "MANUSOKPTY"
        };
        let mut collected = Vec::new();
        let result = tokio::time::timeout(std::time::Duration::from_secs(20), async {
            let mut sent = false;
            loop {
                let bytes = sessions.read(id).await.unwrap();
                if bytes[0] == 0 {
                    collected.extend_from_slice(&bytes[1..]);
                }
                if !sent && bytes[0] == 0 {
                    if cfg!(windows) && collected.windows(4).any(|bytes| bytes == b"\x1b[6n") {
                        sessions
                            .input(id, Input::Data(b"\x1b[1;1R".to_vec()))
                            .unwrap();
                    }
                    sessions
                        .input(id, Input::Data(command.as_bytes().to_vec()))
                        .unwrap();
                    sent = true;
                }
                if bytes[0] == 1
                    || bytes[0] == 2
                    || String::from_utf8_lossy(&collected).contains(expected)
                {
                    break;
                }
            }
        })
        .await;
        sessions.close(id);
        let output = String::from_utf8_lossy(&collected);
        assert!(
            result.is_ok() && output.contains(expected),
            "shell output: {output:?}"
        );
    }
}
