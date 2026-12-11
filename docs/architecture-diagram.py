"""Generate the Excalispace architecture diagram as a standard .excalidraw scene."""
import json, random, sys

random.seed(7)
els = []
n = 0

def nid(p):
    global n
    n += 1
    return f"{p}{n:03d}"

def base(kind, x, y, w, h, **kw):
    e = {
        "id": nid(kind[:2]), "type": kind, "x": x, "y": y, "width": w, "height": h, "angle": 0,
        "strokeColor": kw.get("stroke", "#1e1e1e"), "backgroundColor": kw.get("bg", "transparent"),
        "fillStyle": "solid", "strokeWidth": kw.get("sw", 2), "strokeStyle": kw.get("style", "solid"),
        "roughness": 1, "opacity": 100, "groupIds": [], "frameId": None,
        "roundness": kw.get("roundness", {"type": 3}), "seed": random.randint(1, 2**31),
        "version": 1, "versionNonce": random.randint(1, 2**31), "isDeleted": False,
        "boundElements": [], "updated": 1765420000000, "link": None, "locked": False,
    }
    els.append(e)
    return e

CHAR = 0.56  # rough Excalifont advance width per font-size unit

def text(x, y, s, size=20, color="#1e1e1e", container=None, align="left"):
    lines = s.split("\n")
    w = max(len(l) for l in lines) * size * CHAR
    h = len(lines) * size * 1.25
    if container:
        x = container["x"] + (container["width"] - w) / 2
        y = container["y"] + (container["height"] - h) / 2
    e = base("text", x, y, w, h, stroke=color, roundness=None)
    e.update({
        "text": s, "originalText": s, "fontSize": size, "fontFamily": 5,
        "textAlign": "center" if container else align, "verticalAlign": "middle" if container else "top",
        "containerId": container["id"] if container else None, "autoResize": True, "lineHeight": 1.25,
    })
    if container:
        container["boundElements"].append({"type": "text", "id": e["id"]})
    return e

def box(x, y, w, h, label, bg, size=20):
    b = base("rectangle", x, y, w, h, bg=bg)
    text(0, 0, label, size=size, container=b)
    return b

def group(x, y, w, h, title, color):
    base("rectangle", x, y, w, h, stroke=color, style="dashed", sw=1, roundness={"type": 3})
    text(x + 20, y + 14, title, size=22, color=color)

def arrow(points_abs, start=None, end=None, color="#1e1e1e"):
    x0, y0 = points_abs[0]
    pts = [[px - x0, py - y0] for px, py in points_abs]
    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
    a = base("arrow", x0, y0, max(xs) - min(xs), max(ys) - min(ys), stroke=color, roundness={"type": 2} if len(pts) == 2 else None)
    a.update({"points": pts, "lastCommittedPoint": None, "startArrowhead": None, "endArrowhead": "arrow",
              "elbowed": False, "startBinding": None, "endBinding": None})
    for key, el in (("startBinding", start), ("endBinding", end)):
        if el:
            a[key] = {"elementId": el["id"], "focus": 0, "gap": 4}
            el["boundElements"].append({"type": "arrow", "id": a["id"]})
    return a

BLUE, ORANGE, GREEN, GREY = "#a5d8ff", "#ffd8a8", "#b2f2bb", "#868e96"

text(0, -90, "Excalispace architecture (M1)", size=36)
text(2, -40, "how a stroke on the canvas ends up as a file on disk", size=18, color=GREY)

# Web view
group(0, 0, 640, 620, "Web view · React + TypeScript", "#1971c2")
sidebar = box(30, 70, 260, 80, "Sidebar + Header\nspaces · folders · search", BLUE)
cmds = box(330, 70, 280, 80, "commands.ts\nCmd+T · Ctrl+1-9 · menu ids", BLUE)
store = box(30, 210, 260, 100, "Zustand store\nlibrary · active canvas\nUI state", BLUE)
canvas = box(330, 190, 280, 140, "CanvasView\n<Excalidraw key={id}>\none editor + undo\nper canvas", BLUE)
adapter = box(330, 420, 280, 90, "StorageAdapter\nstorage.ts", BLUE)

# Rust
group(720, 0, 380, 620, "Rust · Tauri 2", "#e8590c")
menu = box(750, 70, 320, 90, "menu.rs\nnative menu bar", ORANGE)
rust = box(750, 330, 320, 180, "storage.rs\nload / save library\nload / save / delete scene\nid check · atomic write", ORANGE)
text(760, 530, "the web view has no file access;\nthese commands are the only way in", size=16, color=GREY)

# Disk
group(1180, 0, 420, 620, "Disk · Excalispace data folder", "#2f9e44")
lib = box(1210, 150, 360, 80, "library.json\nspaces · folders · order", GREEN)
scenes = box(1210, 290, 360, 80, "scenes/<id>.excalidraw\none file per canvas", GREEN)
backups = box(1210, 430, 360, 80, "backups/library.prev.json", GREEN)

# Flows
arrow([(100, 154), (100, 206)], sidebar, store)
text(110, 168, "actions", size=16, color=GREY)
arrow([(380, 154), (380, 180), (200, 180), (200, 206)], cmds, store)
arrow([(294, 260), (326, 260)], store, canvas)
arrow([(746, 115), (614, 115)], menu, cmds)
text(622, 70, "emit('menu')", size=16, color=GREY)
arrow([(470, 334), (470, 416)], canvas, adapter)
text(480, 356, "saveScene, 500 ms\nafter last edit", size=16, color=GREY)
arrow([(160, 314), (160, 465), (326, 465)], store, adapter)
text(172, 438, "saveLibrary, 300 ms", size=16, color=GREY)
arrow([(614, 465), (746, 465)], adapter, rust)
text(646, 437, "invoke()", size=16, color=GREY)
arrow([(1074, 380), (1206, 195)], rust, lib)
arrow([(1074, 420), (1206, 330)], rust, scenes)
arrow([(1074, 470), (1206, 470)], rust, backups)
text(1210, 530, "written to a temp file, then renamed,\nso a crash never leaves a half-written file", size=16, color=GREY)

D = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
for i, e in enumerate(els):  # valid fractional-index keys, in drawing order
    e["index"] = "a" + D[i] if i < 62 else "b" + D[(i - 62) // 62] + D[(i - 62) % 62]

scene = {
    "type": "excalidraw", "version": 2, "source": "excalispace",
    "elements": els,
    "appState": {"gridSize": 20, "viewBackgroundColor": "#ffffff"},
    "files": {},
}
json.dump(scene, open(sys.argv[1], "w"), indent=1)
print(len(els), "elements")
