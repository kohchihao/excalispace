import subprocess, sys, os, io
from PIL import Image
full, small, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
def render(svg, px):
    png = subprocess.run(["rsvg-convert", "-w", str(px), "-h", str(px), svg], check=True, capture_output=True).stdout
    return Image.open(io.BytesIO(png)).convert("RGBA")
pick = lambda px: render(small if px <= 64 else full, px)
for name, px in {"32x32.png": 32, "64x64.png": 64, "128x128.png": 128, "128x128@2x.png": 256, "icon.png": 512,
                 "Square30x30Logo.png": 30, "Square44x44Logo.png": 44, "Square71x71Logo.png": 71, "Square89x89Logo.png": 89,
                 "Square107x107Logo.png": 107, "Square142x142Logo.png": 142, "Square150x150Logo.png": 150,
                 "Square284x284Logo.png": 284, "Square310x310Logo.png": 310, "StoreLogo.png": 50}.items():
    pick(px).save(os.path.join(out, name))
# Write .icns by hand so it also carries true 16 and 32 px entries (icp4/icp5).
def png_bytes(px):
    buf = io.BytesIO(); pick(px).save(buf, format="PNG"); return buf.getvalue()
cache = {px: png_bytes(px) for px in (16, 32, 64, 128, 256, 512, 1024)}
chunks = b"".join(t.encode() + (len(cache[px]) + 8).to_bytes(4, "big") + cache[px] for t, px in
    [("icp4", 16), ("icp5", 32), ("ic11", 32), ("ic12", 64), ("ic07", 128), ("ic13", 256), ("ic08", 256),
     ("ic14", 512), ("ic09", 512), ("ic10", 1024)])
open(os.path.join(out, "icon.icns"), "wb").write(b"icns" + (len(chunks) + 8).to_bytes(4, "big") + chunks)
ico = [pick(p) for p in (16, 24, 32, 48, 64, 256)]
ico[-1].save(os.path.join(out, "icon.ico"), format="ICO", sizes=[(p, p) for p in (16, 24, 32, 48, 64, 256)], append_images=ico[:-1])
print("wrote", out)
