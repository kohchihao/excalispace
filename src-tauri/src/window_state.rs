//! Remembers the main window's size and position between launches, the way
//! Mac apps do. Saved as `window-state.json` in the data folder when the app
//! quits or the window closes; restored at launch only if it still fits on a
//! connected screen (a monitor may have been unplugged since).

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewWindow};

const FILE: &str = "window-state.json";

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct WindowState {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
}

/// The last normal (not maximized, not full screen) frame seen.
pub struct Tracked(pub Mutex<Option<WindowState>>);

/// A screen's frame, in physical pixels.
#[derive(Clone, Copy, Debug)]
pub struct Screen {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// True when enough of the window's title bar is on one of the screens to grab it.
pub fn fits_on(state: &WindowState, screens: &[Screen]) -> bool {
    if state.width < 200 || state.height < 200 {
        return false;
    }
    let bar = 40; // the strip you'd drag the window by
    screens.iter().any(|s| {
        let left = state.x.max(s.x);
        let right = (state.x + state.width as i32).min(s.x + s.width as i32);
        let top_inside = state.y >= s.y && state.y + bar <= s.y + s.height as i32;
        right - left >= 100 && top_inside
    })
}

fn path<R: Runtime>(app: &AppHandle<R>) -> Option<std::path::PathBuf> {
    let base = app.path().data_dir().ok()?;
    Some(base.join(crate::variant::of(app).data_folder()).join(FILE))
}

fn read<R: Runtime>(app: &AppHandle<R>) -> Option<WindowState> {
    let raw = std::fs::read_to_string(path(app)?).ok()?;
    serde_json::from_str(&raw).ok()
}

fn current<R: Runtime>(window: &WebviewWindow<R>) -> Option<WindowState> {
    if window.is_fullscreen().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
        return None;
    }
    let pos = window.outer_position().ok()?;
    let size = window.outer_size().ok()?;
    Some(WindowState { x: pos.x, y: pos.y, width: size.width, height: size.height, maximized: false })
}

/// Put the window back where it was. Call once from setup, before it shows.
pub fn restore<R: Runtime>(app: &AppHandle<R>) {
    app.manage(Tracked(Mutex::new(None)));
    let Some(window) = app.get_webview_window("main") else { return };
    let Some(saved) = read(app) else { return };
    let screens: Vec<Screen> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| Screen { x: m.position().x, y: m.position().y, width: m.size().width, height: m.size().height })
        .collect();
    if !fits_on(&saved, &screens) {
        return;
    }
    let _ = window.set_size(PhysicalSize::new(saved.width, saved.height));
    let _ = window.set_position(PhysicalPosition::new(saved.x, saved.y));
    if saved.maximized {
        let _ = window.maximize();
    }
    *app.state::<Tracked>().0.lock().unwrap() = Some(saved);
}

/// Note the window's frame after a move or resize.
pub fn track<R: Runtime>(window: &WebviewWindow<R>) {
    if window.is_maximized().unwrap_or(false) {
        return;
    }
    if let (Some(now), Some(tracked)) = (current(window), window.try_state::<Tracked>()) {
        *tracked.0.lock().unwrap() = Some(now);
    }
}

/// Write the last frame to disk (on close and on quit).
pub fn save<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else { return };
    track(&window);
    let Some(tracked) = app.try_state::<Tracked>() else { return };
    let Some(mut state) = *tracked.0.lock().unwrap() else { return };
    state.maximized = window.is_maximized().unwrap_or(false);
    if let (Some(p), Ok(json)) = (path(app), serde_json::to_string(&state)) {
        let _ = crate::storage::write_atomic(&p, &json);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Screen = Screen { x: 0, y: 0, width: 2880, height: 1800 };

    #[test]
    fn keeps_a_window_on_screen() {
        let s = WindowState { x: 200, y: 100, width: 2560, height: 1600, maximized: false };
        assert!(fits_on(&s, &[SCREEN]));
    }

    #[test]
    fn drops_a_window_left_on_an_unplugged_screen() {
        let s = WindowState { x: 3200, y: 100, width: 1280, height: 800, maximized: false };
        assert!(!fits_on(&s, &[SCREEN]));
        let second = Screen { x: 2880, y: 0, width: 1920, height: 1080 };
        assert!(fits_on(&s, &[SCREEN, second]));
    }

    #[test]
    fn drops_a_title_bar_above_the_screen() {
        let s = WindowState { x: 100, y: -300, width: 1280, height: 800, maximized: false };
        assert!(!fits_on(&s, &[SCREEN]));
    }

    #[test]
    fn drops_tiny_windows() {
        let s = WindowState { x: 100, y: 100, width: 80, height: 60, maximized: false };
        assert!(!fits_on(&s, &[SCREEN]));
    }
}
