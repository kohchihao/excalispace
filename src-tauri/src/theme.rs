//! View › Theme: Light, Dark or Match System. The web view owns the choice (it
//! saves it and draws with it); this side keeps the menu ticks and the native
//! window appearance (title bar, translucent sidebar) in step with it.

use tauri::menu::CheckMenuItem;
use tauri::{AppHandle, Manager, Runtime, Theme};

pub const CHOICES: &[&str] = &["light", "dark", "system"];

/// The three View › Theme items, kept so their ticks can be updated later.
pub struct ThemeMenu<R: Runtime> {
    pub items: Vec<(&'static str, CheckMenuItem<R>)>,
}

/// "theme-dark" → Some("dark"); other menu ids → None.
pub fn choice_for_menu_id(id: &str) -> Option<&'static str> {
    let choice = id.strip_prefix("theme-")?;
    CHOICES.iter().copied().find(|c| *c == choice)
}

/// The window appearance for a choice; None hands it back to the system.
pub fn window_theme(choice: &str) -> Option<Theme> {
    match choice {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    }
}

pub fn apply<R: Runtime>(app: &AppHandle<R>, choice: &str) -> Result<(), String> {
    if !CHOICES.contains(&choice) {
        return Err(format!("unknown theme {choice:?}"));
    }
    if let Some(menu) = app.try_state::<ThemeMenu<R>>() {
        for (c, item) in &menu.items {
            item.set_checked(*c == choice).map_err(|e| e.to_string())?;
        }
    }
    if let Some(window) = app.get_webview_window("main") {
        window.set_theme(window_theme(choice)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn apply_theme(app: AppHandle, choice: String) -> Result<(), String> {
    apply(&app, &choice)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn menu_ids_map_to_choices() {
        assert_eq!(choice_for_menu_id("theme-light"), Some("light"));
        assert_eq!(choice_for_menu_id("theme-system"), Some("system"));
        assert_eq!(choice_for_menu_id("theme-blue"), None);
        assert_eq!(choice_for_menu_id("toggle-grid"), None);
    }

    #[test]
    fn system_leaves_the_window_to_the_os() {
        assert_eq!(window_theme("dark"), Some(Theme::Dark));
        assert_eq!(window_theme("light"), Some(Theme::Light));
        assert_eq!(window_theme("system"), None);
    }
}
