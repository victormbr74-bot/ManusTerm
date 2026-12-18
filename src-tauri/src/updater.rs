//! Update check and installation from the project's GitHub releases.
//!
//! The release list is read from the public GitHub API with the operating system's curl (Windows 10 1803+
//! and macOS ship it), so no HTTP stack is bundled. The API allows 60 anonymous requests an hour per address,
//! which a company network shares; when it refuses, the latest tag is read from the redirect of the releases
//! page and the file list from the release's SHA256SUMS.txt. A download is accepted only from this
//! repository's release URL, with the size the API reported when known, and only when its SHA-256 matches
//! SHA256SUMS.txt from the same release.

use std::{
    ffi::OsString,
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    process::Command,
    sync::{Mutex, OnceLock},
};

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use crate::domain::AppResult;

const REPOSITORY: &str = "victormbr74-bot/ManusTerm";
const MAX_RELEASE_JSON: u64 = 4 * 1024 * 1024;
const MAX_CHECKSUMS: u64 = 64 * 1024;
const MAX_ASSET: u64 = 512 * 1024 * 1024;
const MAX_NOTES: usize = 4000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Edition {
    WindowsPortable,
    WindowsSetup,
    WindowsMsi,
    MacApp,
    MacPortable,
    Unsupported,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    current: String,
    latest: String,
    available: bool,
    installable: bool,
    edition: Edition,
    notes: String,
    page: String,
}

#[derive(Clone, Debug)]
struct Asset {
    name: String,
    url: String,
    /// Reported by the API; unknown when the release was read from SHA256SUMS.txt.
    size: Option<u64>,
}

/// A verified update waiting to be applied when the app closes, so open sessions are not cut.
#[derive(Debug)]
pub struct Staged {
    edition: Edition,
    /// The new portable executable, the installer, or the extracted macOS bundle.
    file: PathBuf,
}

#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Staged>>);

#[derive(Clone, Debug)]
struct Release {
    tag: String,
    version: (u64, u64, u64),
    notes: String,
    page: String,
    assets: Vec<Asset>,
}

fn parse_version(value: &str) -> Option<(u64, u64, u64)> {
    let core = value.trim().trim_start_matches('v');
    let core = core.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let version = (
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    );
    parts.next().is_none().then_some(version)
}

fn architecture() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "arm64"
    } else if cfg!(target_arch = "x86") {
        "x86"
    } else {
        "x64"
    }
}

fn executable() -> AppResult<PathBuf> {
    std::env::current_exe().map_err(|_| "updateUnsupported".into())
}

/// The `.app` bundle that holds the running executable (`ManusTerm.app/Contents/MacOS/manusterm`).
fn bundle() -> Option<PathBuf> {
    let executable = std::env::current_exe().ok()?;
    let bundle = executable.parent()?.parent()?.parent()?;
    (bundle.extension()? == "app").then(|| bundle.to_path_buf())
}

fn current_edition() -> Edition {
    if cfg!(windows) {
        if cfg!(feature = "portable") {
            Edition::WindowsPortable
        } else if std::env::current_exe()
            .ok()
            .and_then(|path| path.parent().map(|folder| folder.join("uninstall.exe")))
            .is_some_and(|path| path.is_file())
        {
            // The NSIS installer leaves uninstall.exe next to the program; the MSI does not.
            Edition::WindowsSetup
        } else {
            Edition::WindowsMsi
        }
    } else if cfg!(target_os = "macos") {
        match bundle() {
            Some(bundle)
                if bundle
                    .join("Contents/Resources/ManusTerm.portable")
                    .is_file() =>
            {
                Edition::MacPortable
            }
            Some(_) => Edition::MacApp,
            None => Edition::Unsupported,
        }
    } else {
        Edition::Unsupported
    }
}

/// Release asset that replaces the running edition, as published by the desktop workflow.
fn asset_name(edition: Edition, architecture: &str) -> Option<String> {
    match (edition, architecture) {
        (Edition::WindowsPortable, "x86" | "x64") => {
            Some(format!("ManusTerm-Portatil-{architecture}.exe"))
        }
        (Edition::WindowsSetup, "x64" | "arm64") => {
            Some(format!("ManusTerm-Setup-{architecture}.exe"))
        }
        (Edition::WindowsMsi, "x64") => Some("ManusTerm-x64.msi".into()),
        (Edition::MacApp, "x64" | "arm64") => Some(format!("ManusTerm-{architecture}.app.zip")),
        (Edition::MacPortable, "x64" | "arm64") => {
            Some(format!("ManusTerm-Portatil-macOS-{architecture}.zip"))
        }
        _ => None,
    }
}

fn system_root() -> PathBuf {
    PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| OsString::from("C:\\Windows")))
}

/// A proxy address as the system reports it, accepted only in a plain `http(s)://host:port` form.
fn clean_proxy(value: &str) -> Option<String> {
    let value = value.trim().trim_end_matches('/');
    let rest = value
        .strip_prefix("http://")
        .or_else(|| value.strip_prefix("https://"))?;
    let valid = !rest.is_empty()
        && value.len() <= 255
        && rest
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-_:[]".contains(c));
    valid.then(|| value.to_owned())
}

/// The proxy `scutil --proxy` reports for HTTPS on macOS.
fn proxy_from_scutil(output: &str) -> Option<String> {
    let field = |name: &str| {
        output.lines().find_map(|line| {
            let (key, value) = line.split_once(':')?;
            (key.trim() == name).then(|| value.trim().to_owned())
        })
    };
    if field("HTTPSEnable")? != "1" {
        return None;
    }
    clean_proxy(&format!(
        "http://{}:{}",
        field("HTTPSProxy")?,
        field("HTTPSPort")?
    ))
}

/// What Windows reports, one item per line: `PROXY <address>` as .NET resolves it for GitHub, `PAC <address>`
/// for an automatic configuration script and `SERVER <value>` for a fixed proxy.
const WINDOWS_PROXY_SCRIPT: &str = "$u=[Uri]'https://api.github.com/'; try { $p=[System.Net.WebRequest]::GetSystemWebProxy().GetProxy($u); if ($p -and $p.AbsoluteUri -ne $u.AbsoluteUri) { 'PROXY ' + $p.AbsoluteUri } } catch {}; $k=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings' -ErrorAction SilentlyContinue; if ($k.AutoConfigURL) { 'PAC ' + $k.AutoConfigURL }; if ($k.ProxyEnable -eq 1 -and $k.ProxyServer) { 'SERVER ' + $k.ProxyServer }";

/// A fixed Windows proxy: `host:port`, or per protocol as `http=host:port;https=host:port`.
fn proxy_from_server(value: &str) -> Option<String> {
    let value = value.trim();
    let address = if value.contains('=') {
        let entry = |scheme: &str| {
            value
                .split(';')
                .find_map(|part| part.trim().strip_prefix(&format!("{scheme}=")))
        };
        entry("https").or_else(|| entry("http"))?
    } else {
        value
    };
    if address.contains("://") {
        clean_proxy(address)
    } else {
        clean_proxy(&format!("http://{address}"))
    }
}

/// The proxies a PAC script names (`PROXY host:port`), in order. curl cannot run the script, so every proxy
/// it mentions is tried; HTTPS inspection or the proxy itself still decide what goes through.
fn proxies_from_pac(script: &str) -> Vec<String> {
    let mut proxies = Vec::new();
    let mut rest = script;
    while let Some(index) = rest.find("PROXY") {
        rest = &rest[index + 5..];
        let address: String = rest
            .trim_start()
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || ".-_:".contains(*c))
            .collect();
        if address.contains(':')
            && let Some(proxy) = clean_proxy(&format!("http://{address}"))
            && !proxies.contains(&proxy)
        {
            proxies.push(proxy);
        }
        if proxies.len() == 4 {
            break;
        }
    }
    proxies
}

/// Downloads the PAC script itself. It usually lives on an internal HTTP server, so plain HTTP is allowed here,
/// for this one small text file only.
fn download_pac(address: &str) -> Option<String> {
    let valid = (address.starts_with("http://") || address.starts_with("https://"))
        && address.len() <= 512
        && address
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-_:/?=&%~".contains(c));
    if !valid {
        return None;
    }
    let mut command = Command::new(system_root().join("System32").join("curl.exe"));
    command.args([
        "--fail",
        "--silent",
        "--location",
        "--max-redirs",
        "3",
        "--max-time",
        "15",
        "--max-filesize",
        "1048576",
        "--noproxy",
        "*",
    ]);
    command.arg(address);
    hide_window(&mut command);
    let output = command.output().ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
}

/// The proxies the browser could use for GitHub, best guess first. On a company VPN they usually come from an
/// automatic configuration script (PAC), which curl does not read: Windows is asked through .NET, which runs the
/// script, and the script is also read directly for the proxies it names. On macOS, `scutil --proxy` answers.
fn system_proxies() -> Vec<String> {
    static PROXIES: OnceLock<Vec<String>> = OnceLock::new();
    PROXIES
        .get_or_init(|| {
            let mut proxies = Vec::new();
            if cfg!(windows) {
                let mut command = Command::new(
                    system_root().join("System32\\WindowsPowerShell\\v1.0\\powershell.exe"),
                );
                command.args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    WINDOWS_PROXY_SCRIPT,
                ]);
                hide_window(&mut command);
                let Ok(output) = command.output() else {
                    return proxies;
                };
                for line in String::from_utf8_lossy(&output.stdout).lines() {
                    let found = match line.trim().split_once(' ') {
                        Some(("PROXY", value)) => clean_proxy(value).into_iter().collect(),
                        Some(("SERVER", value)) => proxy_from_server(value).into_iter().collect(),
                        Some(("PAC", value)) => download_pac(value.trim())
                            .map(|script| proxies_from_pac(&script))
                            .unwrap_or_default(),
                        _ => Vec::new(),
                    };
                    for proxy in found {
                        if !proxies.contains(&proxy) {
                            proxies.push(proxy);
                        }
                    }
                }
            } else if cfg!(target_os = "macos") {
                let mut command = Command::new("/usr/sbin/scutil");
                command.arg("--proxy");
                if let Ok(output) = command.output() {
                    proxies.extend(proxy_from_scutil(&String::from_utf8_lossy(&output.stdout)));
                }
            }
            proxies.truncate(5);
            proxies
        })
        .clone()
}

/// One way of reaching GitHub: through the system proxy or directly, and on Windows with or without strict
/// certificate revocation checks. Company networks that inspect HTTPS often sign with certificates whose
/// revocation server cannot be reached; browsers carry on in that case, and so does curl with
/// `--ssl-revoke-best-effort` (older curl builds reject the option, hence the variant without it).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Route {
    /// Index into [`system_proxies`]; `None` goes directly.
    proxy: Option<usize>,
    lenient_revocation: bool,
}

fn routes() -> Vec<Route> {
    let mut routes = Vec::new();
    let proxies: Vec<Option<usize>> = (0..system_proxies().len())
        .map(Some)
        .chain([None])
        .collect();
    let revocation: &[bool] = if cfg!(windows) {
        &[true, false]
    } else {
        &[false]
    };
    for proxy in proxies {
        for &lenient_revocation in revocation {
            routes.push(Route {
                proxy,
                lenient_revocation,
            });
        }
    }
    routes
}

/// The route that worked last, tried first next time.
static WORKING_ROUTE: Mutex<Option<Route>> = Mutex::new(None);

/// Runs curl with `configure`, trying each route until one succeeds. On failure the error is `code: detail`,
/// where the detail is curl's own message, so the version window can show what the network refused.
fn run_curl(code: &str, configure: impl Fn(&mut Command)) -> AppResult<std::process::Output> {
    let mut order = routes();
    if let Some(working) = WORKING_ROUTE.lock().ok().and_then(|route| *route) {
        order.retain(|route| *route != working);
        order.insert(0, working);
    }
    let mut detail = String::new();
    // A path that already failed for a network reason is not tried again with strict revocation: that variant only
    // exists for curl builds that reject `--ssl-revoke-best-effort` (exit code 2), and would just wait again.
    let mut unreachable: Vec<Option<usize>> = Vec::new();
    for route in order {
        if !route.lenient_revocation && unreachable.contains(&route.proxy) {
            continue;
        }
        let mut command = curl(route);
        configure(&mut command);
        let output = command.output().map_err(|_| format!("{code}: curl"))?;
        if route.lenient_revocation && output.status.code() != Some(2) && !output.status.success() {
            unreachable.push(route.proxy);
        }
        if output.status.success() {
            if let Ok(mut working) = WORKING_ROUTE.lock() {
                *working = Some(route);
            }
            return Ok(output);
        }
        detail = String::from_utf8_lossy(&output.stderr)
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .unwrap_or("curl")
            .chars()
            .take(240)
            .collect();
    }
    Err(format!("{code}: {detail}"))
}

fn curl(route: Route) -> Command {
    let program = if cfg!(windows) {
        system_root().join("System32").join("curl.exe")
    } else {
        PathBuf::from("/usr/bin/curl")
    };
    let mut command = Command::new(program);
    if let Some(proxy) = route
        .proxy
        .and_then(|index| system_proxies().get(index).cloned())
    {
        // An empty user makes curl answer proxy authentication with the Windows login (NTLM or Kerberos).
        command.args(["--proxy", &proxy, "--proxy-anyauth", "--proxy-user", ":"]);
    }
    if route.lenient_revocation {
        command.arg("--ssl-revoke-best-effort");
    }
    command.args([
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--max-redirs",
        "5",
        "--connect-timeout",
        "10",
        "--user-agent",
        "ManusTerm-Updater",
    ]);
    hide_window(&mut command);
    command
}

#[cfg(windows)]
fn hide_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_window(_command: &mut Command) {}

fn fetch(url: &str, limit: u64, seconds: u32) -> AppResult<Vec<u8>> {
    let accept: &[&str] = if url.starts_with("https://api.github.com/") {
        &["--header", "Accept: application/vnd.github+json"]
    } else {
        &[]
    };
    let output = run_curl("updateCheck", |command| {
        command
            .args([
                "--max-filesize",
                &limit.to_string(),
                "--max-time",
                &seconds.to_string(),
            ])
            .args(accept)
            .arg(url);
    })?;
    if output.stdout.len() as u64 > limit {
        return Err("updateCheck".into());
    }
    Ok(output.stdout)
}

fn release_prefix(tag: &str) -> String {
    format!("https://github.com/{REPOSITORY}/releases/download/{tag}/")
}

fn parse_release(bytes: &[u8]) -> AppResult<Release> {
    let value: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| "updateCheck")?;
    if value["draft"].as_bool() == Some(true) || value["prerelease"].as_bool() == Some(true) {
        return Err("updateCheck".into());
    }
    let tag = value["tag_name"].as_str().ok_or("updateCheck")?;
    if tag.is_empty()
        || tag.len() > 64
        || !tag
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-_".contains(c))
    {
        return Err("updateCheck".into());
    }
    let version = parse_version(tag).ok_or("updateCheck")?;
    let page_prefix = format!("https://github.com/{REPOSITORY}/releases/");
    let page = value["html_url"]
        .as_str()
        .filter(|page| page.starts_with(&page_prefix))
        .map(str::to_owned)
        .unwrap_or_else(|| format!("{page_prefix}tag/{tag}"));
    let notes = value["body"]
        .as_str()
        .unwrap_or_default()
        .chars()
        .take(MAX_NOTES)
        .collect();
    let prefix = release_prefix(tag);
    let assets = value["assets"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default()
        .iter()
        .filter_map(|asset| {
            let name = asset["name"].as_str()?;
            let url = asset["browser_download_url"].as_str()?;
            let size = asset["size"].as_u64()?;
            (safe_name(name) && url == format!("{prefix}{name}")).then(|| Asset {
                name: name.to_owned(),
                url: url.to_owned(),
                size: Some(size),
            })
        })
        .collect();
    Ok(Release {
        tag: tag.to_owned(),
        version,
        notes,
        page,
        assets,
    })
}

fn safe_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-_".contains(c))
}

/// The tag in the address `github.com/<repository>/releases/latest` redirects to.
fn tag_from_release_url(url: &str) -> Option<String> {
    let tag = url
        .trim()
        .strip_prefix(&format!("https://github.com/{REPOSITORY}/releases/tag/"))?;
    (safe_name(tag) && tag.len() <= 64 && parse_version(tag).is_some()).then(|| tag.to_owned())
}

/// The release as listed by its own SHA256SUMS.txt, for when the API is unavailable.
fn release_from_checksums(tag: &str, checksums: &str) -> AppResult<Release> {
    let prefix = release_prefix(tag);
    let mut assets: Vec<Asset> = checksums
        .lines()
        .filter_map(|line| {
            let (digest, name) = line.trim().split_once(char::is_whitespace)?;
            let name = name.trim().trim_start_matches('*');
            (digest.len() == 64 && safe_name(name)).then(|| Asset {
                name: name.to_owned(),
                url: format!("{prefix}{name}"),
                size: None,
            })
        })
        .collect();
    if assets.is_empty() {
        return Err("updateCheck".into());
    }
    assets.push(Asset {
        name: "SHA256SUMS.txt".into(),
        url: format!("{prefix}SHA256SUMS.txt"),
        size: None,
    });
    Ok(Release {
        tag: tag.to_owned(),
        version: parse_version(tag).ok_or("updateCheck")?,
        notes: String::new(),
        page: format!("https://github.com/{REPOSITORY}/releases/tag/{tag}"),
        assets,
    })
}

fn release_without_api() -> AppResult<Release> {
    let output = run_curl("updateCheck", |command| {
        command
            .args(["--max-time", "30", "--output"])
            .arg(if cfg!(windows) { "NUL" } else { "/dev/null" })
            .args(["--write-out", "%{url_effective}"])
            .arg(format!("https://github.com/{REPOSITORY}/releases/latest"));
    })?;
    let tag =
        tag_from_release_url(&String::from_utf8_lossy(&output.stdout)).ok_or("updateCheck")?;
    let checksums = fetch(
        &format!("{}SHA256SUMS.txt", release_prefix(&tag)),
        MAX_CHECKSUMS,
        60,
    )?;
    release_from_checksums(&tag, &String::from_utf8_lossy(&checksums))
}

fn latest_release() -> AppResult<Release> {
    fetch(
        &format!("https://api.github.com/repos/{REPOSITORY}/releases/latest"),
        MAX_RELEASE_JSON,
        30,
    )
    .and_then(|bytes| parse_release(&bytes))
    .or_else(|_| release_without_api())
}

fn current_version(app: &AppHandle) -> (String, (u64, u64, u64)) {
    let current = app.package_info().version.to_string();
    let version = parse_version(&current).unwrap_or_default();
    (current, version)
}

/// The release last read by a check, so the installation can use it when curl cannot reach GitHub.
#[derive(Default)]
pub struct ReleaseCache(Mutex<Option<Release>>);

fn remember(app: &AppHandle, release: &Release) {
    if let Some(cache) = app.try_state::<ReleaseCache>()
        && let Ok(mut cached) = cache.0.lock()
    {
        *cached = Some(release.clone());
    }
}

fn cached_release(app: &AppHandle) -> Option<Release> {
    app.try_state::<ReleaseCache>()
        .and_then(|cache| cache.0.lock().ok().and_then(|cached| cached.clone()))
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> AppResult<UpdateInfo> {
    let release = tokio::task::spawn_blocking(latest_release)
        .await
        .map_err(|_| "updateCheck")??;
    remember(&app, &release);
    Ok(update_info(&app, release))
}

/// The same check with the release JSON the interface fetched from the GitHub API itself. The webview uses the
/// browser's network settings (proxy scripts, VPN, proxy login and company certificates), which reach GitHub on
/// networks where curl cannot.
#[tauri::command]
pub fn update_check_web(app: AppHandle, release: String) -> AppResult<UpdateInfo> {
    if release.len() as u64 > MAX_RELEASE_JSON {
        return Err("updateCheck".into());
    }
    let release = parse_release(release.as_bytes())?;
    remember(&app, &release);
    Ok(update_info(&app, release))
}

fn update_info(app: &AppHandle, release: Release) -> UpdateInfo {
    let (current, version) = current_version(app);
    let edition = current_edition();
    let installable = asset_name(edition, architecture())
        .is_some_and(|name| release.assets.iter().any(|asset| asset.name == name))
        && release
            .assets
            .iter()
            .any(|asset| asset.name == "SHA256SUMS.txt");
    UpdateInfo {
        current,
        latest: release.tag.trim_start_matches('v').to_owned(),
        available: release.version > version,
        installable,
        edition,
        notes: release.notes,
        page: release.page,
    }
}

/// Downloads `url` through a hidden webview window, which uses the browser's network settings. GitHub serves
/// release files as attachments, so loading the address starts a download, saved straight to `destination`.
fn web_download(app: &AppHandle, url: &str, destination: &Path) -> AppResult<()> {
    static WINDOWS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let address: tauri::Url = url.parse().map_err(|_| "updateDownload")?;
    let _ = std::fs::remove_file(destination);
    let (sender, receiver) = std::sync::mpsc::channel::<Option<bool>>();
    let sender = Mutex::new(sender);
    let target = destination.to_path_buf();
    let label = format!(
        "updater-{}",
        WINDOWS.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    );
    let builder =
        tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::External(address))
            .visible(false);
    // The portable edition keeps its browser data next to the executable; a window with another data folder
    // cannot share the running browser engine, as the comparison window also shows.
    #[cfg(all(windows, feature = "portable"))]
    let builder = builder.data_directory(
        crate::portable_data_path()
            .map_err(|_| "updateDownload: webview data")?
            .join("webview"),
    );
    let window = builder
        .on_download(move |_, event| {
            let message = match event {
                tauri::webview::DownloadEvent::Requested { destination, .. } => {
                    *destination = target.clone();
                    None
                }
                tauri::webview::DownloadEvent::Finished { success, .. } => Some(success),
                _ => return true,
            };
            if let Ok(sender) = sender.lock() {
                let _ = sender.send(message);
            }
            true
        })
        .build()
        .map_err(|error| format!("updateDownload: webview window ({error})"))?;
    // The download has to start within a minute; then it may take as long as a large file needs.
    let started = receiver.recv_timeout(std::time::Duration::from_secs(60));
    let finished = match started {
        Ok(Some(success)) => Ok(Some(success)),
        Ok(None) => receiver
            .recv_timeout(std::time::Duration::from_secs(1800))
            .map_err(|_| "webview download timed out"),
        Err(_) => Err("webview download did not start"),
    };
    let _ = window.destroy();
    let result = match finished {
        Ok(Some(true)) if destination.is_file() => return Ok(()),
        Ok(Some(true)) => "webview download left no file",
        Ok(_) => "webview download interrupted",
        Err(reason) => reason,
    };
    let _ = std::fs::remove_file(destination);
    Err(format!("updateDownload: {result}"))
}

/// Downloads through Windows' own HTTP stack (.NET in Windows PowerShell): it applies the system proxy, PAC
/// scripts included, and answers proxy authentication with the Windows login. The address and destination go
/// through environment variables, never through the command line.
fn windows_download(url: &str, destination: &Path) -> AppResult<()> {
    const SCRIPT: &str = "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $w=New-Object System.Net.WebClient; $p=[System.Net.WebRequest]::GetSystemWebProxy(); $p.Credentials=[System.Net.CredentialCache]::DefaultNetworkCredentials; $w.Proxy=$p; $w.UseDefaultCredentials=$true; $w.Headers.Add('User-Agent','ManusTerm-Updater'); try { $w.DownloadFile($env:MANUSTERM_UPDATE_URL, $env:MANUSTERM_UPDATE_FILE) } catch { [Console]::Error.WriteLine($_.Exception.GetBaseException().Message); exit 1 }";
    if !cfg!(windows) {
        return Err("updateDownload: windows only".into());
    }
    let _ = std::fs::remove_file(destination);
    let mut command =
        Command::new(system_root().join("System32\\WindowsPowerShell\\v1.0\\powershell.exe"));
    command
        .args(["-NoProfile", "-NonInteractive", "-Command", SCRIPT])
        .env("MANUSTERM_UPDATE_URL", url)
        .env("MANUSTERM_UPDATE_FILE", destination)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped());
    hide_window(&mut command);
    let mut child = command.spawn().map_err(|_| "updateDownload: windows")?;
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(1800);
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if std::time::Instant::now() < deadline => {
                std::thread::sleep(std::time::Duration::from_millis(250));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    if status.is_some_and(|status| status.success()) && destination.is_file() {
        return Ok(());
    }
    let mut message = String::new();
    if let Some(mut stderr) = child.stderr.take() {
        let _ = stderr.read_to_string(&mut message);
    }
    let _ = std::fs::remove_file(destination);
    let detail: String = message
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("timed out")
        .chars()
        .take(200)
        .collect();
    Err(format!("updateDownload: windows: {detail}"))
}

/// Saves a release file to `path`, through the webview first and with curl when that fails.
fn fetch_file(app: &AppHandle, url: &str, path: &Path, limit: u64) -> AppResult<()> {
    let mut failures = Vec::new();
    let detail = |error: String| {
        error
            .trim_start_matches("updateDownload: ")
            .trim_start_matches("updateCheck: ")
            .to_owned()
    };
    match web_download(app, url, path) {
        Ok(()) => return Ok(()),
        Err(error) => failures.push(detail(error)),
    }
    if cfg!(windows) {
        match windows_download(url, path) {
            Ok(()) => return Ok(()),
            Err(error) => failures.push(detail(error)),
        }
    }
    let curl = run_curl("updateDownload", |command| {
        command
            .args([
                "--max-filesize",
                &limit.to_string(),
                "--max-time",
                "1800",
                "--output",
            ])
            .arg(path)
            .arg(url);
    });
    match curl {
        Ok(_) => Ok(()),
        Err(error) => {
            let _ = std::fs::remove_file(path);
            failures.push(detail(error));
            Err(format!("updateDownload: {}", failures.join(" / ")))
        }
    }
}

fn expected_digest(checksums: &str, name: &str) -> Option<String> {
    checksums.lines().find_map(|line| {
        let (digest, file) = line.trim().split_once(char::is_whitespace)?;
        let file = file.trim().trim_start_matches('*');
        (file == name && digest.len() == 64 && digest.chars().all(|c| c.is_ascii_hexdigit()))
            .then(|| digest.to_ascii_lowercase())
    })
}

fn file_digest(path: &Path) -> AppResult<String> {
    let mut file = File::open(path).map_err(|_| "updateDownload")?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0; 1024 * 1024];
    loop {
        let read = file.read(&mut buffer).map_err(|_| "updateDownload")?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

/// Downloads the asset to `path` and keeps it only when its size and SHA-256 match the release.
fn download(app: &AppHandle, asset: &Asset, digest: &str, path: &Path) -> AppResult<()> {
    fetch_file(app, &asset.url, path, MAX_ASSET)?;
    let size = std::fs::metadata(path).map(|metadata| metadata.len()).ok();
    let expected = asset.size.is_none_or(|expected| size == Some(expected));
    if !expected || size.is_none_or(|size| size == 0) {
        let _ = std::fs::remove_file(path);
        return Err("updateDownload".into());
    }
    if file_digest(path)? != digest {
        let _ = std::fs::remove_file(path);
        return Err("updateIntegrity".into());
    }
    Ok(())
}

fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

fn installer_folder() -> PathBuf {
    std::env::temp_dir().join("ManusTerm-update")
}

fn mac_update_folder(bundle: &Path) -> Option<PathBuf> {
    Some(bundle.parent()?.join(".manusterm-update"))
}

fn mac_old_bundle(bundle: &Path) -> Option<PathBuf> {
    let name = bundle.file_name()?.to_string_lossy().into_owned();
    Some(bundle.parent()?.join(format!(".{name}.old")))
}

/// Swaps the running portable executable: Windows allows renaming a running program but not replacing it.
fn replace_windows_executable(
    executable: &Path,
    downloaded: &Path,
    relaunch: bool,
) -> AppResult<()> {
    let old = with_suffix(executable, ".old");
    let _ = std::fs::remove_file(&old);
    std::fs::rename(executable, &old).map_err(|_| "updateWrite")?;
    if std::fs::rename(downloaded, executable).is_err() {
        let _ = std::fs::rename(old.as_path(), executable);
        return Err("updateWrite".into());
    }
    if relaunch {
        Command::new(executable)
            .spawn()
            .map_err(|_| "updateInstall")?;
    }
    Ok(())
}

fn find_app(folder: &Path) -> Option<PathBuf> {
    ["ManusTerm.app", "ManusTerm-Portatil/ManusTerm.app"]
        .iter()
        .map(|relative| folder.join(relative))
        .find(|path| path.join("Contents/Info.plist").is_file())
}

/// Extracts the verified archive next to the running bundle, so the later rename stays on one volume.
fn extract_mac_bundle(archive: &Path, work: &Path) -> AppResult<PathBuf> {
    let extracted = work.join("extracted");
    let _ = std::fs::remove_dir_all(&extracted);
    let mut ditto = Command::new("/usr/bin/ditto");
    ditto.arg("-x").arg("-k").arg(archive).arg(&extracted);
    if !ditto.status().map_err(|_| "updateInstall")?.success() {
        return Err("updateInstall".into());
    }
    find_app(&extracted).ok_or_else(|| "updateInstall".into())
}

fn replace_mac_bundle(bundle: &Path, app: &Path, relaunch: bool) -> AppResult<()> {
    let old = mac_old_bundle(bundle).ok_or("updateWrite")?;
    let _ = std::fs::remove_dir_all(&old);
    std::fs::rename(bundle, &old).map_err(|_| "updateWrite")?;
    if std::fs::rename(app, bundle).is_err() {
        let _ = std::fs::rename(old.as_path(), bundle);
        return Err("updateWrite".into());
    }
    if relaunch {
        Command::new("/usr/bin/open")
            .arg("-n")
            .arg(bundle)
            .spawn()
            .map_err(|_| "updateInstall")?;
    }
    Ok(())
}

/// Puts the staged update in place. `relaunch` opens the new version right away; when the update is applied
/// because the user closed the app, the new version simply starts next time.
fn apply(staged: &Staged, relaunch: bool) -> AppResult<()> {
    match staged.edition {
        Edition::WindowsPortable => {
            replace_windows_executable(&executable()?, &staged.file, relaunch)
        }
        Edition::WindowsMsi => {
            Command::new(system_root().join("System32").join("msiexec.exe"))
                .arg("/i")
                .arg(staged.file.as_os_str())
                .arg("/passive")
                .spawn()
                .map_err(|_| "updateInstall")?;
            Ok(())
        }
        Edition::WindowsSetup => {
            // Passive mode shows progress without questions; /R reopens the app when it is done.
            let mut command = Command::new(staged.file.as_os_str());
            command.arg("/P");
            if relaunch {
                command.arg("/R");
            }
            command.spawn().map_err(|_| "updateInstall")?;
            Ok(())
        }
        Edition::MacApp | Edition::MacPortable => replace_mac_bundle(
            &bundle().ok_or("updateUnsupported")?,
            &staged.file,
            relaunch,
        ),
        Edition::Unsupported => Err("updateUnsupported".into()),
    }
}

/// Downloads and verifies the update for the running edition, ready to be applied.
fn prepare(app: &AppHandle, expected: &str) -> AppResult<Staged> {
    // The release the last check read, when it is the one being installed; GitHub again otherwise.
    let release = match cached_release(app) {
        Some(release) if release.tag.trim_start_matches('v') == expected => release,
        _ => latest_release()?,
    };
    if release.tag.trim_start_matches('v') != expected {
        return Err("updateCheck".into());
    }
    let edition = current_edition();
    let name = asset_name(edition, architecture()).ok_or("updateUnsupported")?;
    let asset = release
        .assets
        .iter()
        .find(|asset| asset.name == name)
        .ok_or("updateUnsupported")?;
    if asset.size.is_some_and(|size| size == 0 || size > MAX_ASSET) {
        return Err("updateDownload".into());
    }
    let sums = release
        .assets
        .iter()
        .find(|asset| asset.name == "SHA256SUMS.txt")
        .ok_or("updateIntegrity")?;
    let sums_file =
        std::env::temp_dir().join(format!("ManusTerm-SHA256SUMS-{}.txt", std::process::id()));
    fetch_file(app, &sums.url, &sums_file, MAX_CHECKSUMS)?;
    let checksums = std::fs::read(&sums_file).map_err(|_| "updateIntegrity");
    let _ = std::fs::remove_file(&sums_file);
    let checksums = checksums?;
    if checksums.len() as u64 > MAX_CHECKSUMS {
        return Err("updateIntegrity".into());
    }
    let digest = expected_digest(&String::from_utf8_lossy(&checksums), &asset.name)
        .ok_or("updateIntegrity")?;

    let file = match edition {
        Edition::WindowsPortable => {
            let downloaded = with_suffix(&executable()?, ".download");
            download(app, asset, &digest, &downloaded)?;
            downloaded
        }
        Edition::WindowsSetup | Edition::WindowsMsi => {
            let folder = installer_folder();
            std::fs::create_dir_all(&folder).map_err(|_| "updateWrite")?;
            let installer = folder.join(&asset.name);
            download(app, asset, &digest, &installer)?;
            installer
        }
        Edition::MacApp | Edition::MacPortable => {
            let bundle = bundle().ok_or("updateUnsupported")?;
            let work = mac_update_folder(&bundle).ok_or("updateWrite")?;
            let _ = std::fs::remove_dir_all(&work);
            std::fs::create_dir_all(&work).map_err(|_| "updateWrite")?;
            let archive = work.join(&asset.name);
            download(app, asset, &digest, &archive)?;
            extract_mac_bundle(&archive, &work)?
        }
        Edition::Unsupported => return Err("updateUnsupported".into()),
    };
    Ok(Staged { edition, file })
}

/// Downloads and verifies the update. With `when` set to "now" it is applied right away and this instance
/// closes so the new version can take over; with "exit" it waits until the user closes ManusTerm, so open
/// sessions keep running.
#[tauri::command]
pub async fn update_install(app: AppHandle, version: String, when: String) -> AppResult<()> {
    let (_, current) = current_version(&app);
    if parse_version(&version).is_none_or(|requested| requested <= current)
        || !["now", "exit"].contains(&when.as_str())
    {
        return Err("updateCheck".into());
    }
    let preparing = app.clone();
    let staged = tokio::task::spawn_blocking(move || prepare(&preparing, &version))
        .await
        .map_err(|_| "updateInstall")??;
    if when == "exit" {
        let pending = app.state::<PendingUpdate>();
        *pending.0.lock().map_err(|_| "updateInstall")? = Some(staged);
        return Ok(());
    }
    tokio::task::spawn_blocking(move || apply(&staged, true))
        .await
        .map_err(|_| "updateInstall")??;
    app.exit(0);
    Ok(())
}

/// Applies an update the user scheduled for when the app closes. Called once, as the app exits.
pub fn apply_pending(app: &AppHandle) {
    let Some(pending) = app.try_state::<PendingUpdate>() else {
        return;
    };
    let staged = match pending.0.lock() {
        Ok(mut staged) => staged.take(),
        Err(_) => None,
    };
    if let Some(staged) = staged {
        let _ = apply(&staged, false);
    }
}

/// Removes what a previous update left behind. On Windows the old portable executable can only be deleted
/// once the previous instance has exited, so this also waits, briefly, for that instance to close.
pub fn finish_pending_update() {
    if let Ok(executable) = std::env::current_exe() {
        let _ = std::fs::remove_file(with_suffix(&executable, ".download"));
        let old = with_suffix(&executable, ".old");
        for _ in 0..50 {
            if !old.exists() || std::fs::remove_file(&old).is_ok() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(200));
        }
    }
    if let Some(bundle) = bundle() {
        if let Some(work) = mac_update_folder(&bundle) {
            let _ = std::fs::remove_dir_all(work);
        }
        if let Some(old) = mac_old_bundle(&bundle) {
            let _ = std::fs::remove_dir_all(old);
        }
    }
    let _ = std::fs::remove_dir_all(installer_folder());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_release_tags_with_the_package_version() {
        assert_eq!(parse_version("v0.1.6"), Some((0, 1, 6)));
        assert_eq!(parse_version("0.2.0-beta.1"), Some((0, 2, 0)));
        assert_eq!(parse_version("v1.2"), None);
        assert_eq!(parse_version("v1.2.3.4"), None);
        assert!(parse_version("v0.1.10") > parse_version("v0.1.9"));
    }

    #[test]
    fn selects_the_asset_for_each_edition() {
        assert_eq!(
            asset_name(Edition::WindowsPortable, "x86").as_deref(),
            Some("ManusTerm-Portatil-x86.exe")
        );
        assert_eq!(
            asset_name(Edition::WindowsSetup, "arm64").as_deref(),
            Some("ManusTerm-Setup-arm64.exe")
        );
        assert_eq!(
            asset_name(Edition::WindowsMsi, "x64").as_deref(),
            Some("ManusTerm-x64.msi")
        );
        assert_eq!(asset_name(Edition::WindowsMsi, "arm64"), None);
        assert_eq!(
            asset_name(Edition::MacApp, "arm64").as_deref(),
            Some("ManusTerm-arm64.app.zip")
        );
        assert_eq!(
            asset_name(Edition::MacPortable, "x64").as_deref(),
            Some("ManusTerm-Portatil-macOS-x64.zip")
        );
        assert_eq!(asset_name(Edition::Unsupported, "x64"), None);
    }

    #[test]
    fn accepts_only_assets_from_this_repository() {
        let release = parse_release(
            br#"{"tag_name":"v0.1.6","draft":false,"prerelease":false,"body":"Notas",
            "html_url":"https://github.com/victormbr74-bot/ManusTerm/releases/tag/v0.1.6",
            "assets":[
              {"name":"ManusTerm-Setup-x64.exe","size":10,
               "browser_download_url":"https://github.com/victormbr74-bot/ManusTerm/releases/download/v0.1.6/ManusTerm-Setup-x64.exe"},
              {"name":"ManusTerm-x64.msi","size":10,
               "browser_download_url":"https://example.com/ManusTerm-x64.msi"},
              {"name":"../evil.exe","size":10,
               "browser_download_url":"https://github.com/victormbr74-bot/ManusTerm/releases/download/v0.1.6/../evil.exe"}
            ]}"#,
        )
        .unwrap();
        assert_eq!(release.version, (0, 1, 6));
        assert_eq!(release.notes, "Notas");
        let names: Vec<_> = release
            .assets
            .iter()
            .map(|asset| asset.name.as_str())
            .collect();
        assert_eq!(names, ["ManusTerm-Setup-x64.exe"]);
        assert!(parse_release(br#"{"tag_name":"v0.2.0","draft":true,"assets":[]}"#).is_err());
    }

    #[test]
    fn reads_the_system_proxy_safely() {
        assert_eq!(
            clean_proxy("http://proxy.empresa.local:8080/\r\n").as_deref(),
            Some("http://proxy.empresa.local:8080")
        );
        assert_eq!(clean_proxy(""), None);
        assert_eq!(clean_proxy("socks5://proxy:1080"), None);
        assert_eq!(clean_proxy("http://proxy:8080 --output x"), None);
        let scutil =
            "<dictionary> {\n  HTTPSEnable : 1\n  HTTPSPort : 3128\n  HTTPSProxy : 10.0.0.5\n}";
        assert_eq!(
            proxy_from_scutil(scutil).as_deref(),
            Some("http://10.0.0.5:3128")
        );
        assert_eq!(
            proxy_from_scutil("<dictionary> {\n  HTTPSEnable : 0\n}"),
            None
        );
        assert_eq!(
            proxy_from_server("proxy.empresa:3128").as_deref(),
            Some("http://proxy.empresa:3128")
        );
        assert_eq!(
            proxy_from_server("http=web:80;https=seguro:8443").as_deref(),
            Some("http://seguro:8443")
        );
        let pac = r#"function FindProxyForURL(url, host) {
            if (isPlainHostName(host)) return "DIRECT";
            if (shExpMatch(host, "*.github.com")) return "PROXY proxy1.telemar:8080; PROXY proxy2.telemar:8080; DIRECT";
            return "PROXY proxy1.telemar:8080";
        }"#;
        assert_eq!(
            proxies_from_pac(pac),
            ["http://proxy1.telemar:8080", "http://proxy2.telemar:8080"]
        );
        assert!(proxies_from_pac("return \"DIRECT\";").is_empty());
    }

    #[test]
    fn reads_the_release_without_the_api() {
        assert_eq!(
            tag_from_release_url(
                "https://github.com/victormbr74-bot/ManusTerm/releases/tag/v0.1.8\n"
            )
            .as_deref(),
            Some("v0.1.8")
        );
        assert_eq!(
            tag_from_release_url("https://github.com/someone/else/releases/tag/v0.1.8"),
            None
        );
        assert_eq!(
            tag_from_release_url("https://github.com/victormbr74-bot/ManusTerm/releases"),
            None
        );
        let sums = format!(
            "{}  ManusTerm-Setup-x64.exe\n{}  ../evil.exe\nnot a line\n",
            "a".repeat(64),
            "b".repeat(64)
        );
        let release = release_from_checksums("v0.1.8", &sums).unwrap();
        assert_eq!(release.version, (0, 1, 8));
        let names: Vec<_> = release
            .assets
            .iter()
            .map(|asset| asset.name.as_str())
            .collect();
        assert_eq!(names, ["ManusTerm-Setup-x64.exe", "SHA256SUMS.txt"]);
        assert_eq!(
            release.assets[0].url,
            "https://github.com/victormbr74-bot/ManusTerm/releases/download/v0.1.8/ManusTerm-Setup-x64.exe"
        );
        assert!(release.assets[0].size.is_none());
        assert!(release_from_checksums("v0.1.8", "").is_err());
    }

    #[test]
    fn reads_the_digest_for_one_file() {
        let digest = "a".repeat(64);
        let sums = format!(
            "{digest}  ManusTerm-x64.msi\n{}  ManusTerm-Setup-x64.exe\n",
            "b".repeat(64)
        );
        assert_eq!(expected_digest(&sums, "ManusTerm-x64.msi"), Some(digest));
        assert_eq!(expected_digest(&sums, "ManusTerm-arm64.dmg"), None);
        assert_eq!(
            expected_digest("zz  ManusTerm-x64.msi", "ManusTerm-x64.msi"),
            None
        );
    }

    #[test]
    fn hashes_files_with_sha256() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("file");
        std::fs::write(&path, b"abc").unwrap();
        assert_eq!(
            file_digest(&path).unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
