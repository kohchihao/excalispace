# App icon

The "sketch stack" icon, drawn on the macOS icon grid (1024 px canvas, 824 px body).

- `a-sketch-stack.svg` — full icon, used at 128 px and up
- `a-sketch-stack-small.svg` — simplified art for 16 and 32 px (no hatching or dot grid)
- `*-dev*.svg` — Excalispace Dev, with a red DEV corner band

`src-tauri/icons/` (release) and `src-tauri/icons-dev/` (Dev build, via
`tauri.dev.conf.json`) are generated from these, with the small art at 64 px and below:

```
python3 docs/icon/make_icons.py docs/icon/a-sketch-stack.svg docs/icon/a-sketch-stack-small.svg src-tauri/icons
python3 docs/icon/make_icons.py docs/icon/a-sketch-stack-dev.svg docs/icon/a-sketch-stack-dev-small.svg src-tauri/icons-dev
```

Needs `rsvg-convert` (`brew install librsvg`) and Pillow.
