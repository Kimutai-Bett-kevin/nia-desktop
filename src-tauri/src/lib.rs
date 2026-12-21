#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
#[cfg(desktop)]
use tauri::tray::TrayIconBuilder;
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager};
#[cfg(desktop)]
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const ORB_SIZE: f64 = 72.0;
const PANEL_WIDTH: f64 = 360.0;
const PANEL_HEIGHT: f64 = 480.0;

// window.outer_position()/set_size() work in physical pixels, but the window
// in tauri.conf.json and all the CSS sizing is defined in logical pixels. On
// a 100%-scaled display (physical == logical) mixing the two goes unnoticed;
// on Windows' common 125%/150% scaling it silently shrinks the webview's
// visible area, cropping the bottom of the panel off (e.g. the mic button).
// Always convert through the window's own scale factor instead.

#[tauri::command]
fn expand_panel(window: tauri::WebviewWindow) -> Result<(), String> {
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let pos = window
        .outer_position()
        .map_err(|e| e.to_string())?
        .to_logical::<f64>(scale);
    window
        .set_size(LogicalSize::new(PANEL_WIDTH, PANEL_HEIGHT))
        .map_err(|e| e.to_string())?;
    // Keep the panel anchored to the orb's top-left corner so it opens in place.
    let new_x = (pos.x - (PANEL_WIDTH - ORB_SIZE)).max(0.0);
    window
        .set_position(LogicalPosition::new(new_x, pos.y))
        .map_err(|e| e.to_string())?;
    window.set_resizable(false).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn collapse_to_orb(window: tauri::WebviewWindow) -> Result<(), String> {
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let pos = window
        .outer_position()
        .map_err(|e| e.to_string())?
        .to_logical::<f64>(scale);
    let new_x = pos.x + (PANEL_WIDTH - ORB_SIZE);
    window
        .set_size(LogicalSize::new(ORB_SIZE, ORB_SIZE))
        .map_err(|e| e.to_string())?;
    window
        .set_position(LogicalPosition::new(new_x, pos.y))
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(desktop)]
fn toggle_panel(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("orb") {
        let _ = window.emit("toggle-panel", ());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new()
            .with_handler(|app, shortcut, event| {
                let toggle_shortcut = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyN);
                if shortcut == &toggle_shortcut && event.state() == ShortcutState::Pressed {
                    toggle_panel(app);
                }
            })
            .build());

    builder
        .invoke_handler(tauri::generate_handler![expand_panel, collapse_to_orb])
        .setup(|app| {
            let handle = app.handle();
            let _ = handle;

            #[cfg(desktop)]
            {
                // Global hotkey: Alt+Shift+N opens/closes the panel.
                let toggle_shortcut = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyN);
                app.global_shortcut().register(toggle_shortcut)?;

                // Tray icon with show/hide + quit controls.
                let show_hide = MenuItem::with_id(app, "show_hide", "Show/Hide Nia", true, None::<&str>)?;
                let quit = PredefinedMenuItem::quit(app, Some("Quit Nia"))?;
                let menu = Menu::with_items(app, &[&show_hide, &quit])?;

                TrayIconBuilder::new()
                    .icon(app.default_window_icon().unwrap().clone())
                    .menu(&menu)
                    .tooltip("Nia")
                    .on_menu_event(move |app, event| {
                        if event.id() == "show_hide" {
                            if let Some(window) = app.get_webview_window("orb") {
                                let visible = window.is_visible().unwrap_or(true);
                                if visible {
                                    let _ = window.hide();
                                } else {
                                    let _ = window.show();
                                    let _ = window.set_focus();
                                }
                            }
                        }
                    })
                    .build(app)?;
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
