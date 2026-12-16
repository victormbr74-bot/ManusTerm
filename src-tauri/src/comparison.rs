use std::{
    collections::HashMap,
    sync::{
        Mutex,
        atomic::{AtomicU32, Ordering},
    },
};

#[cfg(target_os = "macos")]
use tauri::Manager;
use tauri::{AppHandle, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, ipc::Response};

use crate::domain::AppResult;

#[derive(Default)]
pub struct Comparisons {
    next: AtomicU32,
    snapshots: Mutex<HashMap<String, String>>,
}

impl Comparisons {
    pub fn close(&self, label: &str) {
        self.snapshots
            .lock()
            .expect("comparison map lock")
            .remove(label);
    }
}

#[tauri::command]
pub async fn comparison_open(
    app: AppHandle,
    comparisons: State<'_, Comparisons>,
    title: String,
    light: bool,
    snapshot: String,
) -> AppResult<()> {
    if snapshot.len() > 24 * 1024 * 1024 || title.chars().count() > 80 {
        return Err("comparisonUnavailable".into());
    }

    let label = format!(
        "comparison-{}",
        comparisons.next.fetch_add(1, Ordering::Relaxed)
    );
    let builder = WebviewWindowBuilder::new(
        &app,
        &label,
        WebviewUrl::App("index.html?comparison".into()),
    )
    .title(format!("{title} — ManusTerm"))
    .inner_size(1120.0, 740.0)
    .min_inner_size(540.0, 360.0)
    .theme(Some(if light {
        tauri::Theme::Light
    } else {
        tauri::Theme::Dark
    }));

    #[cfg(all(windows, feature = "portable"))]
    let builder = builder.data_directory(
        crate::portable_data_path()
            .map_err(|_| "comparisonUnavailable")?
            .join("webview"),
    );
    #[cfg(target_os = "macos")]
    let builder = builder.incognito(
        app.try_state::<crate::portable_preferences::PortablePreferences>()
            .is_some(),
    );

    comparisons
        .snapshots
        .lock()
        .expect("comparison map lock")
        .insert(label.clone(), snapshot);
    if builder.build().is_err() {
        comparisons.close(&label);
        return Err("comparisonUnavailable".into());
    }
    Ok(())
}

#[tauri::command]
pub fn comparison_read(
    window: WebviewWindow,
    comparisons: State<'_, Comparisons>,
) -> AppResult<Response> {
    let snapshots = comparisons.snapshots.lock().expect("comparison map lock");
    let snapshot = snapshots
        .get(window.label())
        .ok_or("comparisonUnavailable")?;
    Ok(Response::new(snapshot.as_bytes().to_vec()))
}
