//! Native menu bar. Each app item carries a command id; selecting it (or its
//! shortcut) emits a "menu" event with that id, which the web view runs via
//! src/lib/commands.ts. The ids must match `CommandId` there.

use tauri::menu::{CheckMenuItem, Menu, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu, SubmenuBuilder};
use tauri::{AppHandle, Manager, Runtime};

use crate::theme::ThemeMenu;

/// Sidebar toggle: ⌃⌘S on macOS; Ctrl+Alt+S elsewhere (Linux/Windows have no ⌘).
#[cfg(target_os = "macos")]
const TOGGLE_SIDEBAR: &str = "Ctrl+Cmd+S";
#[cfg(not(target_os = "macos"))]
const TOGGLE_SIDEBAR: &str = "Ctrl+Alt+S";

/// Show in Finder: ⌥⌘R on macOS; Ctrl+Alt+R elsewhere.
#[cfg(target_os = "macos")]
const SHOW_IN_FINDER: &str = "Alt+Cmd+R";
#[cfg(not(target_os = "macos"))]
const SHOW_IN_FINDER: &str = "Ctrl+Alt+R";

/// All canvases grid: ⌃⌘G on macOS; Ctrl+Alt+G elsewhere.
#[cfg(target_os = "macos")]
const TOGGLE_GRID: &str = "Ctrl+Cmd+G";
#[cfg(not(target_os = "macos"))]
const TOGGLE_GRID: &str = "Ctrl+Alt+G";

pub const COMMANDS: &[&str] = &[
    "new-canvas", "new-folder", "next-canvas", "prev-canvas", "save-now",
    "toggle-sidebar", "focus-mode", "jump", "move-to", "toggle-grid", "import",
    "next-space", "prev-space", "export-all", "reveal-data",
    "theme-light", "theme-dark", "theme-system", "copy-real-into-dev",
    "settings", "duplicate-canvas", "show-in-finder", "export-png", "archive-canvas", "delete-canvas", "new-space", "quit",
    "space-1", "space-2", "space-3", "space-4", "space-5", "space-6", "space-7", "space-8", "space-9",
];

pub fn is_app_command(id: &str) -> bool {
    COMMANDS.contains(&id)
}

fn item<R: Runtime>(app: &AppHandle<R>, id: &str, label: &str, accel: &str) -> tauri::Result<MenuItem<R>> {
    MenuItem::with_id(app, id, label, true, Some(accel))
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    // Start from the platform default (app, Edit with copy/paste, Window, …) and add ours.
    let menu = Menu::default(app)?;

    // The system's own Quit ends the app at once, without the save that closing
    // the window does. Ours asks the web view to save first.
    for submenu in menu.items()?.iter().filter_map(|k| k.as_submenu().cloned()) {
        for entry in submenu.items()? {
            let MenuItemKind::Predefined(p) = &entry else { continue };
            let text = p.text()?.replace('&', "");
            if text.starts_with("Quit") {
                submenu.remove(p)?;
                submenu.append(&item(app, "quit", &text, "CmdOrCtrl+Q")?)?;
            }
        }
    }

    let new_canvas = item(app, "new-canvas", "New Canvas", "CmdOrCtrl+N")?;
    let new_folder = item(app, "new-folder", "New Folder", "CmdOrCtrl+Shift+N")?;

    // New Canvas / New Folder go at the top of the File menu when the platform
    // has one (macOS), otherwise at the top of our Canvas menu. ⌘T also makes a
    // canvas; the web view handles it (src/lib/commands.ts).
    let file = menu.items()?.into_iter().find_map(|k| match k {
        MenuItemKind::Submenu(s) if s.text().ok().as_deref() == Some("File") => Some(s),
        _ => None,
    });
    let mut canvas = SubmenuBuilder::new(app, "Canvas");
    match &file {
        Some(f) => f.prepend_items(&[&new_canvas, &new_folder, &PredefinedMenuItem::separator(app)?])?,
        None => canvas = canvas.item(&new_canvas).item(&new_folder).separator(),
    }
    let canvas = canvas
        .item(&item(app, "jump", "Go to…", "CmdOrCtrl+O")?)
        .item(&item(app, "move-to", "Move Canvas to…", "CmdOrCtrl+Shift+M")?)
        // No shortcuts on these three: ⌘D, ⌘⌫ and ⌥⌘⌫ belong to the drawing
        // (duplicate shapes, delete text) while you work in it.
        .item(&MenuItem::with_id(app, "duplicate-canvas", "Duplicate Canvas", true, None::<&str>)?)
        .item(&item(app, "show-in-finder", if cfg!(target_os = "macos") { "Show in Finder" } else { "Show in Folder" }, SHOW_IN_FINDER)?)
        .item(&MenuItem::with_id(app, "export-png", "Export Canvas as PNG…", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "archive-canvas", "Archive Canvas", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "delete-canvas", "Delete Canvas…", true, None::<&str>)?)
        .separator()
        .item(&item(app, "next-canvas", "Next Canvas", "Ctrl+Tab")?)
        .item(&item(app, "prev-canvas", "Previous Canvas", "Ctrl+Shift+Tab")?)
        .separator()
        .item(&item(app, "save-now", "Save Now", "CmdOrCtrl+S")?)
        .separator()
        .item(&MenuItem::with_id(app, "import", "Import…", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "export-all", "Export All Canvases…", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "reveal-data", "Show Data Folder", true, None::<&str>)?);
    // Dev builds only: a one-way copy of the real library, for testing with real drawings.
    let canvas = if crate::variant::of(app) == crate::variant::Variant::Dev {
        canvas
            .separator()
            .item(&MenuItem::with_id(app, "copy-real-into-dev", "Copy Real Library into Dev…", true, None::<&str>)?)
    } else {
        canvas
    };
    let canvas = canvas.build()?;

    let mut spaces = SubmenuBuilder::new(app, "Spaces")
        .item(&MenuItem::with_id(app, "new-space", "New Space…", true, None::<&str>)?)
        .separator()
        .item(&item(app, "next-space", "Next Space", "CmdOrCtrl+Alt+Right")?)
        .item(&item(app, "prev-space", "Previous Space", "CmdOrCtrl+Alt+Left")?)
        .separator();
    for n in 1..=9 {
        spaces = spaces.item(&item(app, &format!("space-{n}"), &format!("Space {n}"), &format!("Ctrl+{n}"))?);
    }
    let spaces = spaces.build()?;

    let sidebar = item(app, "toggle-sidebar", "Show or Hide Sidebar", TOGGLE_SIDEBAR)?;
    let focus = item(app, "focus-mode", "Focus Mode", "CmdOrCtrl+Shift+F")?;
    let grid = item(app, "toggle-grid", "All Canvases", TOGGLE_GRID)?;

    // View › Theme. Starts on Match System; the web view ticks the saved choice at launch.
    let light = CheckMenuItem::with_id(app, "theme-light", "Light", true, false, None::<&str>)?;
    let dark = CheckMenuItem::with_id(app, "theme-dark", "Dark", true, false, None::<&str>)?;
    let system = CheckMenuItem::with_id(app, "theme-system", "Match System", true, true, None::<&str>)?;
    let theme = SubmenuBuilder::new(app, "Theme")
        .item(&light)
        .item(&dark)
        .separator()
        .item(&system)
        .build()?;
    app.manage(ThemeMenu { items: vec![("light", light), ("dark", dark), ("system", system)] });

    // Put Toggle Sidebar / Focus Mode in the default View menu when there is one.
    let view = menu.items()?.into_iter().find_map(|k| match k {
        MenuItemKind::Submenu(s) if s.text().ok().as_deref() == Some("View") => Some(s),
        _ => None,
    });
    let view: Submenu<R> = match view {
        Some(v) => {
            v.prepend_items(&[&sidebar, &grid, &focus, &theme, &PredefinedMenuItem::separator(app)?])?;
            v
        }
        None => SubmenuBuilder::new(app, "View")
            .item(&sidebar)
            .item(&grid)
            .item(&focus)
            .separator()
            .item(&theme)
            .build()?,
    };

    // Settings… ⌘, : in the app menu on macOS (after About), else at the end of Canvas.
    let settings = item(app, "settings", "Settings…", "CmdOrCtrl+,")?;
    let app_menu = if cfg!(target_os = "macos") {
        menu.items()?.into_iter().next().and_then(|k| match k {
            MenuItemKind::Submenu(s) => Some(s),
            _ => None,
        })
    } else {
        None
    };
    match app_menu {
        Some(m) => m.insert_items(&[&PredefinedMenuItem::separator(app)?, &settings], 1)?,
        None => canvas.append_items(&[&PredefinedMenuItem::separator(app)?, &settings])?,
    }

    // Insert our menus before Window/Help so the order reads naturally.
    let count = menu.items()?.len();
    let at = count.saturating_sub(2).max(1);
    menu.insert(&canvas, at)?;
    menu.insert(&spaces, at + 1)?;
    if !menu.items()?.iter().any(|k| k.id() == view.id()) {
        menu.insert(&view, at + 2)?;
    }
    Ok(menu)
}
