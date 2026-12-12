//! Right-click actions on a canvas that need the system: Show in Finder,
//! Export as PNG, and the unsaved dot in the close button.

use std::path::Path;

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

use crate::storage;

type CmdResult<T> = Result<T, String>;

/// Open Finder with the canvas's file selected (or the system file manager on
/// the canvas's folder). A canvas never drawn on has no file yet; then the
/// scenes folder opens instead.
#[tauri::command]
pub fn reveal_canvas(app: AppHandle, id: String) -> CmdResult<()> {
    let file = storage::scene_path(&app, &id)?;
    if file.exists() {
        select_in_file_manager(&file)
    } else {
        let folder = file.parent().ok_or("no scenes folder")?.to_path_buf();
        select_in_file_manager(&folder)
    }
}

fn select_in_file_manager(path: &Path) -> CmdResult<()> {
    let mut cmd;
    #[cfg(target_os = "macos")]
    {
        cmd = std::process::Command::new("open");
        cmd.arg("-R").arg(path);
    }
    #[cfg(target_os = "windows")]
    {
        cmd = std::process::Command::new("explorer");
        cmd.arg(format!("/select,{}", path.display()));
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        // xdg-open can't select a file, so open the folder holding it.
        let folder = if path.is_dir() { path } else { path.parent().unwrap_or(path) };
        cmd = std::process::Command::new("xdg-open");
        cmd.arg(folder);
    }
    cmd.spawn().map(|_| ()).map_err(|e| format!("couldn't show {}: {e}", path.display()))
}

/// A file name from a canvas name: no path separators or characters Finder dislikes.
pub fn png_file_name(canvas_name: &str) -> String {
    let cleaned: String = canvas_name
        .chars()
        .map(|c| if matches!(c, '/' | '\\' | ':' | '\0') || c.is_control() { '-' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_start_matches('.').trim();
    let base = if trimmed.is_empty() { "Untitled" } else { trimmed };
    let base: String = base.chars().take(120).collect();
    format!("{base}.png")
}

/// Ask where to save, then write the PNG there. The save panel runs here, not
/// in the web view, so the web view can't write anywhere the user didn't pick.
/// Returns false when the user cancelled.
#[tauri::command]
pub async fn save_png(app: AppHandle, name: String, png_base64: String) -> CmdResult<bool> {
    let bytes = B64.decode(png_base64.as_bytes()).map_err(|e| format!("bad image data: {e}"))?;
    if !bytes.starts_with(b"\x89PNG") {
        return Err("not a PNG image".into());
    }
    let picked = app
        .dialog()
        .file()
        .set_title("Export as PNG")
        .set_file_name(png_file_name(&name))
        .add_filter("PNG image", &["png"])
        .blocking_save_file();
    let Some(target) = picked else { return Ok(false) };
    let mut path = target.into_path().map_err(|e| e.to_string())?;
    if path.extension().map_or(true, |e| !e.eq_ignore_ascii_case("png")) {
        path.set_extension("png");
    }
    std::fs::write(&path, bytes).map_err(|e| format!("writing {}: {e}", path.display()))?;
    Ok(true)
}

/// macOS: the dot in the red close button that says there are unsaved changes.
/// Elsewhere nothing shows it, so this does nothing.
#[tauri::command]
pub fn set_document_edited(window: tauri::WebviewWindow, edited: bool) {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::NSWindow;
        if let Ok(ptr) = window.ns_window() {
            if !ptr.is_null() {
                // Safety: Tauri hands out the live NSWindow, and this command
                // isn't async, so it runs on the main thread as AppKit needs.
                let ns_window: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
                ns_window.setDocumentEdited(edited);
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, edited);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn png_names_are_safe() {
        assert_eq!(png_file_name("Architecture"), "Architecture.png");
        assert_eq!(png_file_name("a/b:c"), "a-b-c.png");
        assert_eq!(png_file_name("  ..hidden "), "hidden.png");
        assert_eq!(png_file_name("   "), "Untitled.png");
    }
}
