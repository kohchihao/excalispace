//! Where the macOS traffic lights sit, so the web view can line the sidebar
//! button up with them (src/lib/windowChrome.ts).
//!
//! Their spot comes from `trafficLightPosition` in tauri.macos.conf.json, but
//! how big they are and how far apart changes between macOS versions, so this
//! measures the real buttons instead of guessing.

use serde::Serialize;

/// In CSS pixels from the window's top-left corner.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TrafficLights {
    /// Middle of the buttons, from the top.
    pub center_y: f64,
    /// Right edge of the green (zoom) button.
    pub right: f64,
}

/// Turn a button frame in AppKit window coordinates (origin bottom-left)
/// into the top-left based numbers the web view uses.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn from_appkit(content_height: f64, close: (f64, f64, f64, f64), zoom: (f64, f64, f64, f64)) -> TrafficLights {
    let (_, cy, _, ch) = close;
    let (zx, _, zw, _) = zoom;
    TrafficLights {
        center_y: content_height - (cy + ch / 2.0),
        right: zx + zw,
    }
}

/// The buttons' position, or nothing when they aren't on screen (full screen,
/// or not a Mac). Runs on the main thread, as AppKit needs.
#[tauri::command]
pub fn traffic_lights(window: tauri::WebviewWindow) -> Option<TrafficLights> {
    #[cfg(target_os = "macos")]
    {
        mac::measure(&window)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = window;
        None
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{from_appkit, TrafficLights};
    use objc2_app_kit::{NSWindow, NSWindowButton, NSWindowStyleMask};
    use objc2_foundation::NSRect;

    pub fn measure(window: &tauri::WebviewWindow) -> Option<TrafficLights> {
        let ptr = window.ns_window().ok()?;
        if ptr.is_null() {
            return None;
        }
        // Safety: Tauri hands out the live NSWindow, and this command runs on
        // the main thread (it is not async).
        let ns_window: &NSWindow = unsafe { &*(ptr as *const NSWindow) };
        if ns_window.styleMask().contains(NSWindowStyleMask::FullScreen) {
            return None;
        }
        let close = ns_window.standardWindowButton(NSWindowButton::CloseButton)?;
        let zoom = ns_window.standardWindowButton(NSWindowButton::ZoomButton)?;
        if close.isHidden() {
            return None;
        }
        let content = ns_window.contentView()?;
        let height = content.frame().size.height;
        let rect = |b: &objc2_app_kit::NSButton| -> (f64, f64, f64, f64) {
            let r: NSRect = b.convertRect_toView(b.bounds(), None);
            (r.origin.x, r.origin.y, r.size.width, r.size.height)
        };
        Some(from_appkit(height, rect(&close), rect(&zoom)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flips_appkit_coordinates() {
        // 800pt tall window; close button 14x16 at (16, 772) from the bottom-left.
        let t = from_appkit(800.0, (16.0, 772.0, 14.0, 16.0), (56.0, 772.0, 14.0, 16.0));
        assert_eq!(t, TrafficLights { center_y: 20.0, right: 70.0 });
    }
}
