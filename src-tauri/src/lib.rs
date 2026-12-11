mod export;
mod import;
mod menu;
mod search;
mod storage;
mod theme;
mod variant;
mod window_chrome;

use std::sync::atomic::{AtomicBool, Ordering};

use tauri::Emitter;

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
            }
        })
        .invoke_handler(tauri::generate_handler![
            js_log,
            window_style,
            window_chrome::traffic_lights,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running Excalispace");
}
