#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod comparison;
mod database;
mod domain;
mod portable_preferences;
mod protocols;
mod securecrt;
mod session;
mod session_log;
mod session_script;
mod sftp;
mod updater;

use std::{io::Write, path::PathBuf, sync::Arc};

use comparison::Comparisons;
use database::Database;
use domain::{AppResult, Connect, Dimensions, Profile};
use protocols::{local, serial, ssh, telnet};
use session::{Input, Sessions, Start};
use tauri::{Manager, State, ipc::Response};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
async fn terminal_start(
    sessions: State<'_, Sessions>,
    database: State<'_, Arc<Database>>,
    request: Connect,
    dimensions: Dimensions,
) -> AppResult<Start> {
    let dimensions = dimensions.validate()?;
    let (live, transport) = sessions.prepare()?;
    match request {
        Connect::Local { shell } => local::start(shell, dimensions, transport).await?,
        Connect::Serial { settings } => serial::start(settings, transport).await?,
        Connect::Ssh {
            endpoint,
            username,
            auth,
            term,
        } => {
            ssh::start(
                database.inner().clone(),
                endpoint,
                username,
                auth,
                ssh::PtyRequest { term, dimensions },
                transport,
            )?;
        }
        Connect::Telnet {
            endpoint,
            acknowledged,
        } => {
            if !acknowledged {
                return Err("telnetConsent".into());
            }
            telnet::start(endpoint, dimensions, transport).await?;
        }
    }
    sessions.register(live)
}

#[tauri::command]
async fn serial_ports() -> Vec<String> {
    tokio::task::spawn_blocking(serial::ports)
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn terminal_read(
    sessions: State<'_, Sessions>,
    logs: State<'_, session_log::SessionLogs>,
    id: u32,
) -> AppResult<Response> {
    let packet = sessions.read(id).await?;
    if matches!(packet.first(), Some(1 | 2)) {
        logs.stop(id).await;
    }
    Ok(Response::new(packet))
}

#[tauri::command]
async fn terminal_script_pick(
    app: tauri::AppHandle,
    script_kind: local::ScriptKind,
) -> AppResult<Option<String>> {
    tokio::task::spawn_blocking(move || {
        app.dialog()
            .file()
            .add_filter("Script", &[script_kind.extension()])
            .blocking_pick_file()
            .map(|file| {
                file.into_path()
                    .map_err(|_| "invalidScriptPath")?
                    .into_os_string()
                    .into_string()
                    .map_err(|_| "invalidScriptPath".into())
            })
            .transpose()
    })
    .await
    .map_err(|_| "invalidScriptPath")?
}

#[tauri::command]
async fn terminal_script_start(
    sessions: State<'_, Sessions>,
    script_kind: local::ScriptKind,
    path: String,
    dimensions: Dimensions,
) -> AppResult<Start> {
    if path.len() > 4096 {
        return Err("invalidScriptPath".into());
    }
    let dimensions = dimensions.validate()?;
    let (live, transport) = sessions.prepare()?;
    local::start_script(script_kind, PathBuf::from(path), dimensions, transport).await?;
    sessions.register(live)
}

#[tauri::command]
async fn terminal_clone(
    sessions: State<'_, Sessions>,
    id: u32,
    dimensions: Dimensions,
) -> AppResult<Start> {
    let dimensions = dimensions.validate()?;
    let connection = sessions.ssh_connection(id)?;
    let (live, transport) = sessions.prepare()?;
    ssh::clone_shell(connection, dimensions, transport);
    sessions.register(live)
}

#[tauri::command]
fn ssh_algorithms() -> ssh::Algorithms {
    ssh::algorithms()
}

#[tauri::command]
fn terminal_respond(
    sessions: State<'_, Sessions>,
    id: u32,
    round: u32,
    answers: Vec<String>,
) -> AppResult<()> {
    sessions.respond(id, round, answers)
}

#[tauri::command]
fn terminal_write(sessions: State<'_, Sessions>, id: u32, data: String) -> AppResult<()> {
    if data.len() > 16384 {
        return Err("inputTooLarge".into());
    }
    sessions.input(id, Input::Data(data.into_bytes()))
}

#[tauri::command]
fn terminal_telnet_erase(sessions: State<'_, Sessions>, id: u32) -> AppResult<()> {
    sessions.input(id, Input::TelnetErase)
}

#[tauri::command]
fn terminal_resize(
    sessions: State<'_, Sessions>,
    id: u32,
    dimensions: Dimensions,
) -> AppResult<()> {
    sessions.input(id, Input::Resize(dimensions.validate()?))
}

#[tauri::command]
async fn terminal_close(
    sessions: State<'_, Sessions>,
    scripts: State<'_, session_script::SessionScripts>,
    logs: State<'_, session_log::SessionLogs>,
    id: u32,
) -> AppResult<()> {
    scripts.stop(id);
    sessions.close(id);
    logs.stop(id).await;
    Ok(())
}

#[tauri::command]
async fn profiles_list(database: State<'_, Arc<Database>>) -> AppResult<Vec<Profile>> {
    let database = database.inner().clone();
    tokio::task::spawn_blocking(move || database.profiles())
        .await
        .map_err(|_| "databaseRead")?
}

#[tauri::command]
async fn profile_save(database: State<'_, Arc<Database>>, profile: Profile) -> AppResult<Profile> {
    let database = database.inner().clone();
    tokio::task::spawn_blocking(move || database.save(profile))
        .await
        .map_err(|_| "databaseWrite")?
}

#[tauri::command]
async fn profile_delete(database: State<'_, Arc<Database>>, id: u32) -> AppResult<()> {
    let database = database.inner().clone();
    tokio::task::spawn_blocking(move || database.delete(id))
        .await
        .map_err(|_| "databaseWrite")?
}

#[tauri::command]
async fn transcript_save(app: tauri::AppHandle, transcript: String) -> AppResult<bool> {
    if transcript.len() > 4 * 1024 * 1024 {
        return Err("transcriptTooLarge".into());
    }
    tokio::task::spawn_blocking(move || {
        let Some(path) = app
            .dialog()
            .file()
            .set_file_name("manusterm-terminal.txt")
            .add_filter("UTF-8", &["txt"])
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = path.into_path().map_err(|_| "transcriptSave")?;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .map_err(|error| {
                if error.kind() == std::io::ErrorKind::AlreadyExists {
                    "transcriptExists"
                } else {
                    "transcriptSave"
                }
            })?;
        file.write_all(transcript.as_bytes())
            .map_err(|_| "transcriptSave")?;
        Ok(true)
    })
    .await
    .map_err(|_| "transcriptSave")?
}

fn open_database(app: &tauri::App, path: &std::path::Path) -> Result<(), std::io::Error> {
    std::fs::create_dir_all(path)?;
    let database = Database::open(&path.join("manusterm.sqlite")).map_err(std::io::Error::other)?;
    app.manage(Arc::new(database));
    Ok(())
}

#[cfg(all(windows, feature = "portable"))]
fn portable_data_path() -> Result<PathBuf, std::io::Error> {
    let executable = std::env::current_exe()?;
    Ok(executable
        .parent()
        .ok_or_else(|| std::io::Error::other("Diretório do executável indisponível"))?
        .join("ManusTermData"))
}

#[cfg(all(windows, feature = "portable"))]
fn open_portable_workspace(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let data = portable_data_path()?;
    open_database(app, &data)?;

    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .ok_or_else(|| std::io::Error::other("Configuração da janela principal indisponível"))?;
    tauri::WebviewWindowBuilder::from_config(app, config)?
        .data_directory(data.join("webview"))
        .build()?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn macos_portable_data_path() -> Option<PathBuf> {
    let executable = std::env::current_exe().ok()?;
    let contents = executable.parent()?.parent()?;
    if !contents.join("Resources/ManusTerm.portable").is_file() {
        return None;
    }
    Some(contents.parent()?.parent()?.join("ManusTermData"))
}

#[cfg(target_os = "macos")]
fn open_macos_workspace(
    app: &tauri::App,
    portable: Option<&std::path::Path>,
) -> Result<(), Box<dyn std::error::Error>> {
    let path = if let Some(data) = portable {
        data.to_path_buf()
    } else {
        app.path().app_data_dir()?
    };
    #[cfg(debug_assertions)]
    let path = if portable.is_none() {
        std::env::var_os("MANUSTERM_SMOKE_DATA_DIR")
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
            .unwrap_or(path)
    } else {
        path
    };
    open_database(app, &path)?;
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .ok_or_else(|| std::io::Error::other("Configuração da janela principal indisponível"))?;
    let mut builder = tauri::WebviewWindowBuilder::from_config(app, config)?;
    if portable.is_some() {
        app.manage(portable_preferences::PortablePreferences::open(
            path.join("preferences.json"),
        )?);
        builder = builder
            .incognito(true)
            .initialization_script("window.__MANUSTERM_PORTABLE_PREFS__ = true");
    }
    builder.build()?;
    Ok(())
}

fn main() {
    let context = tauri::generate_context!();
    #[cfg(any(all(windows, feature = "portable"), target_os = "macos"))]
    let context = {
        let mut context = context;
        for window in &mut context.config_mut().app.windows {
            window.create = false;
        }
        context
    };
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("navigation")
                .on_navigation(|_, url| {
                    matches!(
                        (url.scheme(), url.host_str(), url.port()),
                        ("tauri", Some("localhost"), None)
                            | ("http" | "https", Some("tauri.localhost"), None)
                    ) || (cfg!(debug_assertions)
                        && matches!(
                            (url.scheme(), url.host_str(), url.port()),
                            ("http", Some("127.0.0.1"), Some(1420))
                        ))
                })
                .build(),
        )
        .manage(Sessions::default())
        .manage(session_log::SessionLogs::default())
        .manage(Comparisons::default())
        .manage(session_script::SessionScripts::default())
        .manage(updater::PendingUpdate::default())
        .manage(updater::ReleaseCache::default())
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                if window.label() == "main" {
                    window.state::<session_script::SessionScripts>().stop_all();
                    window.state::<Sessions>().close_all();
                } else {
                    window.state::<Comparisons>().close(window.label());
                }
            }
        })
        .setup(|app| {
            updater::finish_pending_update();
            #[cfg(all(windows, feature = "portable"))]
            if let Err(error) = open_portable_workspace(app) {
                let handle = app.handle().clone();
                app.dialog()
                    .message(format!(
                        "Falha ao abrir o ManusTerm. Use uma pasta gravável e verifique se o Microsoft Edge WebView2 Runtime está disponível.\n\n{error}"
                    ))
                    .title("ManusTerm Portátil")
                    .kind(tauri_plugin_dialog::MessageDialogKind::Error)
                    .show(move |_| handle.exit(1));
            }
            #[cfg(target_os = "macos")]
            {
                let portable = macos_portable_data_path();
                if let Err(error) = open_macos_workspace(app, portable.as_deref()) {
                    let handle = app.handle().clone();
                    app.dialog()
                        .message(format!("Falha ao abrir o ManusTerm. Para a edição portátil, extraia o ZIP para uma pasta gravável.\n\n{error}"))
                        .title("ManusTerm")
                        .kind(tauri_plugin_dialog::MessageDialogKind::Error)
                        .show(move |_| handle.exit(1));
                }
            }
            #[cfg(not(any(all(windows, feature = "portable"), target_os = "macos")))]
            {
                let path = app.path().app_data_dir()?;
                #[cfg(debug_assertions)]
                let path = std::env::var_os("MANUSTERM_SMOKE_DATA_DIR")
                    .map(std::path::PathBuf::from)
                    .filter(|path| path.is_absolute())
                    .unwrap_or(path);
                open_database(app, &path)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            portable_preferences::portable_preferences_read,
            portable_preferences::portable_preferences_write,
            comparison::comparison_open,
            comparison::comparison_read,
            terminal_start,
            serial_ports,
            sftp::sftp_list,
            sftp::sftp_upload,
            sftp::sftp_download,
            terminal_script_pick,
            terminal_script_start,
            session_script::session_script_start,
            session_script::session_script_poll,
            session_script::session_script_reply,
            session_script::session_script_stop,
            terminal_clone,
            ssh_algorithms,
            terminal_read,
            session_log::terminal_log_start,
            session_log::terminal_log_append,
            session_log::terminal_log_stop,
            terminal_respond,
            terminal_write,
            terminal_telnet_erase,
            terminal_resize,
            terminal_close,
            profiles_list,
            profile_save,
            profile_delete,
            transcript_save,
            securecrt::securecrt_sessions_pick,
            updater::update_check,
            updater::update_check_web,
            updater::update_install
        ])
        .build(context)
        .expect("could not start ManusTerm")
        .run(|app, event| {
            // An update the user scheduled for closing time is applied as ManusTerm exits.
            if matches!(event, tauri::RunEvent::Exit) {
                updater::apply_pending(app);
            }
        });
}
