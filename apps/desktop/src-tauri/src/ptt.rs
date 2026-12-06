use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::DesktopState;

#[derive(Debug, Clone, Serialize)]
struct PttStateEvent {
    active: bool,
}

pub fn register_ptt_shortcut(app: &AppHandle, shortcut_str: Option<&str>) -> Result<(), String> {
    let mgr = app.global_shortcut();
    let _ = mgr.unregister_all();

    let Some(raw) = shortcut_str.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(());
    };

    let shortcut: Shortcut = raw
        .parse()
        .map_err(|e| format!("Invalid Push-to-Talk shortcut '{raw}': {e}"))?;

    mgr.on_shortcut(shortcut, move |app_handle, _shortcut, event| {
        let state = app_handle.state::<DesktopState>();
        let media = state.media.clone();
        match event.state {
            ShortcutState::Pressed => {
                media.set_ptt_active(true);
                let _ = app_handle.emit("vox://ptt-state", PttStateEvent { active: true });
            }
            ShortcutState::Released => {
                let release_delay_ms = media
                    .settings
                    .try_read()
                    .map(|s| s.ptt_release_delay_ms)
                    .unwrap_or(180);
                if release_delay_ms == 0 {
                    media.set_ptt_active(false);
                    let _ = app_handle.emit("vox://ptt-state", PttStateEvent { active: false });
                } else {
                    let app_clone = app_handle.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(u64::from(release_delay_ms)))
                            .await;
                        media.set_ptt_active(false);
                        let _ = app_clone.emit("vox://ptt-state", PttStateEvent { active: false });
                    });
                }
            }
        }
    })
    .map_err(|e| format!("Failed to register global shortcut '{raw}': {e}"))
}
