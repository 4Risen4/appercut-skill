# Compares aerender frames of the .aep with the final mp4 at the same moments.
# usage: python check_frames.py <frames_dir> <final.mp4> <step_frames> <sheet.jpg>
import glob, os, subprocess, sys
import numpy as np
from PIL import Image

fdir, mp4, step, sheet = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
files = sorted(glob.glob(os.path.join(fdir, "*.tif")))
res = []
for k, f in enumerate(files):
    t = k * step / 30
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.4f}", "-i", mp4, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True).stdout
    if len(raw) < 1080 * 1920 * 3:
        continue
    ref = np.frombuffer(raw, np.uint8).reshape(1920, 1080, 3).astype(np.float32)
    im = Image.open(f).convert("RGB")
    ae = np.asarray(im, np.float32)
    d = np.abs(ae - ref).mean()
    res.append((d, t, ae, ref))
print("frames", len(res), "mean diff", round(float(np.mean([r[0] for r in res])), 2), "median", round(float(np.median([r[0] for r in res])), 2))
for d, t, *_ in sorted(res, key=lambda r: -r[0])[:10]:
    print(f"  t={t:6.2f}s diff={d:.1f}")
worst = sorted(res, key=lambda r: -r[0])[:6]
tiles = []
for d, t, ae, ref in sorted(worst, key=lambda r: r[1]):
    pair = np.concatenate([ref, ae], axis=1)
    tiles.append(Image.fromarray(pair.astype(np.uint8)).resize((540, 480)))
W = Image.new("RGB", (540 * 3, 480 * 2))
for i, t in enumerate(tiles):
    W.paste(t, ((i % 3) * 540, (i // 3) * 480))
W.save(sheet, quality=85)
