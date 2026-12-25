mod canvas_actions;
mod export;
mod import;
mod menu;
mod search;
mod storage;
mod sync;
mod theme;
mod variant;
mod window_chrome;
mod window_state;

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{Emitter, Manager};

/// Set once the macOS translucent sidebar is in place; the web view then
/// drops its own background so the blur shows through.
static VIBRANT: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn window_style() -> &'static str {
    if VIBRANT.load(Ordering::Relaxed) {
        "vibrant"
    } else {
        "plain"
    }
}

/// Web view warnings and errors, echoed to the terminal in development builds.
#[tauri::command]
fn js_log(level: String, message: String) {
    if cfg!(debug_assertions) {
        eprintln!("[web {level}] {message}");
    }
}

/// The end of ⌘Q, once the web view has saved (`quitApp` in src/lib/quit.ts).
#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Decide Release or Dev before anything touches files or the Keychain.
            let variant = variant::of(app.handle());
            if variant == variant::Variant::Dev {
                use tauri::Manager;
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_title(variant.display_name());
                }
            }
            // Reopen at the size and place it had last time.
            window_state::restore(app.handle());
            sync::start(app.handle());
            let menu = menu::build(app.handle())?;
            app.set_menu(menu)?;

            // The window is transparent on macOS only (tauri.macos.conf.json).
            #[cfg(target_os = "macos")]
            {
                use tauri::Manager;
                use window_vibrancy::{apply_vibrancy, NSVisualEffectMaterial, NSVisualEffectState};
                if let Some(window) = app.get_webview_window("main") {
                    let applied = apply_vibrancy(
                        &window,
                        NSVisualEffectMaterial::Sidebar,
                        Some(NSVisualEffectState::FollowsWindowActiveState),
                        None,
                    );
                    VIBRANT.store(applied.is_ok(), Ordering::Relaxed);
                }
            }
            Ok(())
        })
        .on_menu_event(|app, event| {
            let id = event.id().0.as_str();
            if menu::is_app_command(id) {
                // Tick the picked theme straight away; the web view applies and saves it.
                if let Some(choice) = theme::choice_for_menu_id(id) {
                    let _ = theme::apply(app, choice);
                }
                let _ = app.emit("menu", id.to_string());
                if id == "quit" {
                    // The web view saves, then calls `quit`. Don't wait for ever if it can't.
                    let app = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_secs(6));
                        app.exit(0);
                    });
                }
            }
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                if let Some(w) = window.app_handle().get_webview_window(window.label()) {
                    window_state::track(&w);
                }
            }
            tauri::WindowEvent::CloseRequested { .. } => window_state::save(window.app_handle()),
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            js_log,
            quit,
            window_style,
            window_chrome::traffic_lights,
            canvas_actions::reveal_canvas,
            canvas_actions::save_png,
            canvas_actions::set_document_edited,
            theme::apply_theme,
            variant::app_variant,
            variant::copy_release_into_dev,
            storage::data_dir,
            storage::load_library,
            storage::save_library,
            storage::load_scene,
            storage::save_scene,
            storage::delete_scene,
            storage::save_thumbnail,
            storage::delete_thumbnail,
            storage::load_thumbnail,
            storage::load_library_items,
            storage::save_library_items,
            import::scan_import_folder,
            import::describe_import_files,
            import::read_import_file,
            import::plus_has_key,
            import::plus_set_key,
            import::plus_clear_key,
            import::plus_list,
            import::plus_fetch_scene,
            search::search_scenes,
            export::export_canvases,
            export::reveal_data_folder,
            export::reveal_last_export,
            sync::sync_status,
            sync::sync_pick,
            sync::sync_connect,
            sync::sync_stop,
            sync::sync_reveal,
            sync::sync_take,
            sync::sync_commit,
            sync::sync_cancel,
            sync::sync_flush,
        ])
        .build(tauri::generate_context!())
        .expect("error while starting Excalispace")
        .run(|app, event| {
            // Quitting doesn't close the window first; remember its frame here too.
            if let tauri::RunEvent::ExitRequested { .. } = event {
                window_state::save(app);
            }
        });
}
