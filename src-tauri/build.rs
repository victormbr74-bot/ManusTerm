fn main() {
    if std::env::var_os("CARGO_FEATURE_CUSTOM_PROTOCOL").is_some() {
        println!("cargo:rerun-if-changed=../dist");
    }
    const COMMANDS: &[&str] = &[
        "portable_preferences_read",
        "portable_preferences_write",
        "comparison_open",
        "comparison_read",
        "ssh_algorithms",
        "terminal_start",
        "serial_ports",
        "sftp_list",
        "sftp_upload",
        "sftp_download",
        "terminal_script_pick",
        "terminal_script_start",
        "session_script_start",
        "session_script_poll",
        "session_script_reply",
        "session_script_stop",
        "terminal_clone",
        "terminal_read",
        "terminal_log_start",
        "terminal_log_append",
        "terminal_log_stop",
        "terminal_respond",
        "terminal_write",
        "terminal_telnet_erase",
        "terminal_resize",
        "terminal_close",
        "profiles_list",
        "profile_save",
        "profile_delete",
        "transcript_save",
        "securecrt_sessions_pick",
        "update_check",
        "update_check_web",
        "update_install",
    ];
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("valid ManusTerm build configuration");
}
