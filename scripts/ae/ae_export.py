# Exports pa15 v4-v6 (montage_v1, HyperFrames) to one JSON that ae_build.jsx turns into an editable After Effects project.
# Geometry comes from the real page (dom_dump.js, GSAP removed), motion from the GSAP timeline in index.html, sound from build_bed.py logic.
import glob, json, math, os, re, shutil, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
M = os.path.join(ROOT, "montage_v1")
OUT = os.path.join(HERE, "pa15_v4v6_ae.json")
def newest(*parts):
    hits = glob.glob(os.path.join(os.path.expanduser("~"), *parts))
    return max(hits, key=os.path.getmtime) if hits else None
NPX = newest("AppData", "Local", "npm-cache", "_npx", "*", "node_modules", "puppeteer-core")
CHROME = newest(".cache", "hyperframes", "chrome", "chrome-headless-shell", "*", "*", "chrome-headless-shell.exe")
if not NPX or not CHROME: raise SystemExit("puppeteer-core or chrome-headless-shell not found: run npx hyperframes doctor")
FPS = 30
J = 5.633
HE = {"v1": J, "v2": 5.400, "v3": 3.467}
NAMES = {"v1": "pa15_sc4_sh1_v4_quiz_en_1080x1920", "v2": "pa15_sc4_sh2_v5_quiz_en_1080x1920", "v3": "pa15_sc4_sh3_v6_quiz_en_1080x1920"}

# ---------------------------------------------------------------- eases (GSAP)
def ease_fn(name):
    name = (name or "power1.out").replace(" ", "")
    m = re.match(r"(power(\d)|sine|back|expo|none|linear)(?:\.(in|out|inOut))?(?:\(([\d.]+)\))?", name)
    if not m or m.group(1) in ("none", "linear"):
        return (lambda p: p), True
    kind, n, mode, arg = m.group(1), m.group(2), m.group(3) or "out", m.group(4)
    if kind.startswith("power"):
        k = int(n) + 1
        base = lambda p: p ** k
    elif kind == "sine":
        base = lambda p: 1 - math.cos(p * math.pi / 2)
    elif kind == "expo":
        base = lambda p: 0 if p == 0 else 2 ** (10 * (p - 1))
    else:
        s = float(arg) if arg else 1.70158
        base = lambda p: p * p * ((s + 1) * p - s)
    if mode == "in":
        return base, False
    if mode == "out":
        return (lambda p: 1 - base(1 - p)), False
    return (lambda p: base(2 * p) / 2 if p < 0.5 else 1 - base(2 * (1 - p)) / 2), False

def mix(a, b, e):
    if isinstance(a, str):
        ca, cb = hexrgb(a), hexrgb(b)
        return "#%02x%02x%02x" % tuple(int(round(ca[i] + (cb[i] - ca[i]) * e)) for i in range(3))
    return a + (b - a) * e

def hexrgb(c):
    c = c.strip()
    if c.startswith("#"):
        c = c[1:]
        return [int(c[i:i + 2], 16) for i in (0, 2, 4)]
    v = [float(x) for x in re.findall(r"[\d.]+", c)]
    return [int(v[0]), int(v[1]), int(v[2])]

# ---------------------------------------------------------------- GSAP timeline parser
def js_obj(s):
    s = re.sub(r"([{,]\s*)([A-Za-z_]\w*)\s*:", r'\1"\2":', s)
    return json.loads(s)

def split_args(s, i):
    """s[i] == '(' ; returns list of top-level argument strings and end index."""
    depth, cur, args, q = 0, "", [], None
    j = i + 1
    while j < len(s):
        ch = s[j]
        if q:
            cur += ch
            if ch == q:
                q = None
        elif ch in "\"'":
            q = ch; cur += ch
        elif ch in "({[":
            depth += 1; cur += ch
        elif ch in ")}]":
            if depth == 0:
                args.append(cur.strip()); return args, j
            depth -= 1; cur += ch
        elif ch == "," and depth == 0:
            args.append(cur.strip()); cur = ""
        else:
            cur += ch
        j += 1
    raise ValueError("unbalanced")

def parse_timeline(js):
    tw = []      # {target, kind, t, dur, frm, to, ease, imm, repeat, yoyo, keyframes}
    special = []
    for m in re.finditer(r"tl\.(set|to|fromTo)\(", js):
        args, _ = split_args(js, m.end() - 1)
        tgt = args[0].strip('"')
        if not tgt.startswith("#"):
            continue
        kind = m.group(1)
        if kind == "set":
            to, t = js_obj(args[1]), float(args[2]); frm = None
        elif kind == "to":
            to, t = js_obj(args[1]), float(args[2]); frm = None
        else:
            frm, to, t = js_obj(args[1]), js_obj(args[2]), float(args[3])
        tw.append({"target": tgt[1:], "kind": kind, "t": t, "dur": float(to.pop("duration", 0)), "frm": frm, "to": to,
                   "ease": to.pop("ease", None if kind != "set" else "none"), "imm": to.pop("immediateRender", True),
                   "repeat": int(to.pop("repeat", 0)), "yoyo": to.pop("yoyo", False), "kf": to.pop("keyframes", None)})
    hm = re.search(r"var o=\{v:(\d+)\};tl\.to\(o,\{v:(\d+),duration:([\d.]+).*?\},([\d.]+)\)", js)
    if hm:
        special.append({"type": "counter", "target": "hcnt", "a": int(hm.group(1)), "b": int(hm.group(2)), "t0": float(hm.group(4)), "dur": float(hm.group(3))})
    return tw, special

PROPS = ("x", "y", "scale", "scaleX", "rotation", "opacity", "strokeDashoffset", "backgroundColor", "textContent")

def build_keys(tws, defaults):
    """GSAP tweens of one target -> {prop: [[t, value, outInterp], ...]} (outInterp: lin | hold)."""
    out = {}
    def val_at(p, t):
        ks = out.get(p)
        if not ks:
            return defaults.get(p)
        v = ks[0][1]
        for k in ks:
            if k[0] <= t + 1e-6:
                v = k[1]
        return v
    def add(p, t, v, interp):
        ks = out.setdefault(p, [])
        for k in ks:
            if abs(k[0] - t) <= 1e-4 and k[1] != v and t > 0.002:
                k[0] = round(t - 0.002, 4); k[2] = "hold"   # a jump: keep the old value up to the cut
        ks[:] = [k for k in ks if abs(k[0] - t) > 1e-4]
        ks.append([round(t, 4), v, interp]); ks.sort(key=lambda k: k[0])
    for w in sorted(tws, key=lambda w: w["t"]):
        if w["kf"]:
            n = len(w["kf"]); seg = w["dur"] / n
            for p in ("x", "y"):
                add(p, w["t"], (w["frm"] or {}).get(p, val_at(p, w["t"])), "lin")
                for i, k in enumerate(w["kf"]):
                    add(p, w["t"] + seg * (i + 1), k.get(p, 0), "lin" if i < n - 1 else "hold")
            continue
        for p, v1 in w["to"].items():
            if p not in PROPS:
                continue
            if w["kind"] == "set" or w["dur"] <= 0:
                add(p, w["t"], v1, "hold"); continue
            v0 = w["frm"][p] if w["frm"] and p in w["frm"] else val_at(p, w["t"])
            if v0 is None:
                v0 = defaults.get(p, 0)
            if w["frm"] and p in w["frm"] and not w["imm"]:
                # value before the tween stays what it was
                pre = val_at(p, w["t"] - 1e-3)
                if p not in out and pre is not None:
                    add(p, 0.0, pre, "hold")
            if w["frm"] and p in w["frm"] and w["imm"] and p not in out:
                add(p, 0.0, v0, "hold")
            fn, linear = ease_fn(w["ease"])
            reps = w["repeat"] + 1
            for r in range(reps):
                a, b = (v0, v1) if not (w["yoyo"] and r % 2) else (v1, v0)
                t0 = w["t"] + r * w["dur"]
                if linear:
                    add(p, t0, a, "lin")
                else:
                    step = 1 / FPS if w["dur"] <= 0.7 else 2 / FPS
                    n = max(2, int(round(w["dur"] / step)))
                    for i in range(n):
                        add(p, t0 + w["dur"] * i / n, mix(a, b, fn(i / n)), "lin")
                add(p, t0 + w["dur"], b, "hold" if r == reps - 1 else "lin")
    return out

# ---------------------------------------------------------------- page -> scene tree
def px(v):
    try:
        return float(str(v).replace("px", ""))
    except ValueError:
        return 0.0

def rgba(c):
    if not c or c in ("none", "transparent"):
        return None
    v = [float(x) for x in re.findall(r"[\d.]+", c)]
    if len(v) < 3:
        return None
    a = v[3] if len(v) > 3 else 1.0
    if a <= 0.001:
        return None
    return ["#%02x%02x%02x" % (int(v[0]), int(v[1]), int(v[2])), round(a * 100, 1)]

def shadows(s):
    if not s or s == "none":
        return []
    out = []
    for part in re.split(r",(?![^(]*\))", s):
        col = re.search(r"rgba?\([^)]*\)", part)
        nums = [float(x) for x in re.findall(r"(-?[\d.]+)px", re.sub(r"rgba?\([^)]*\)", "", part))]
        if not col or len(nums) < 3:
            continue
        c = rgba(col.group(0))
        if c:
            out.append({"color": c[0], "op": c[1], "x": nums[0], "y": nums[1], "blur": nums[2]})
    return out

def stop(c):
    if c.startswith("#"):
        return [c, 100]
    v = [float(x) for x in re.findall(r"[\d.]+", c)]
    return ["#%02x%02x%02x" % (int(v[0]), int(v[1]), int(v[2])), round((v[3] if len(v) > 3 else 1) * 100, 1)]

WEIGHT = {"400": "Outfit-Regular", "500": "Outfit-Medium", "600": "Outfit-SemiBold", "700": "Outfit-Bold", "800": "Outfit-ExtraBold", "900": "Outfit-Black"}

class Conv:
    def __init__(self, dump, anims, special, t_end):
        self.metrics = dump["metrics"]; self.anims = anims; self.special = special; self.t_end = t_end

    def an(self, n):
        return self.anims.get(n["id"], {}) if n["id"] else {}

    def text_item(self, n, tx, cs, anims=None, key_name=None):
        fs = px(cs["fs"]); b = tx["box"]
        it = {"t": "text", "text": tx["t"], "font": WEIGHT.get(cs["fw"], "Outfit-ExtraBold"), "size": fs, "color": rgba(cs["color"]),
              "track": round(px(cs["ls"]) / fs * 1000) if fs and cs["ls"] not in ("normal", "") else 0,
              "x": b[0] + b[2] / 2 - (px(cs["ls"]) / 2 if cs["ls"] not in ("normal", "") else 0), "base": tx.get("base", b[1] + self.metrics["base"] * fs),
              "box": b, "shadow": shadows(cs["tshadow"]), "anims": anims or {}, "name": key_name or tx["t"]}
        if n["id"] == "hcnt":
            sp = [s for s in self.special if s["type"] == "counter"][0]
            it["counter"] = sp; it["name"] = "TIMER (edit numbers in the expression)"
        return it

    def rect_item(self, n, anims=None):
        cs = n["cs"]; fill = rgba(cs["bg"]); bw = px(cs["bw"]) if cs["bstyle"] not in ("none", "hidden") else 0
        if "radial-gradient" in (cs["bgimg"] or ""):
            cols = re.findall(r"rgba?\([^)]*\)|#[0-9a-fA-F]{6}", cs["bgimg"])
            return {"t": "gradient", "box": n["box"], "colors": [stop(c) for c in cols],
                    "radial": cs["bgimg"], "name": "Pain glow" if "pglow" in n["cls"] else "Background (gradient)", "anims": anims or {},
                    "glow": "pglow" in n["cls"], "origin": self.origin(n), "blend": cs["blend"]}
        if not fill and not bw:
            return None
        return {"t": "rect", "box": n["box"], "fill": fill, "radius": px(cs["radius"]), "stroke": rgba(cs["bc"]) if bw else None, "sw": bw,
                "anims": anims or {}, "name": (n["cls"].split() or ["box"])[0] + " box", "origin": self.origin(n), "shadow": shadows(cs["shadow"])}

    def origin(self, n):
        o = n["cs"]["origin"].split()
        return [n["box"][0] + px(o[0]), n["box"][1] + px(o[1])] if len(o) >= 2 else [n["box"][0] + n["box"][2] / 2, n["box"][1] + n["box"][3] / 2]

    def svg_items(self, n):
        vb = [float(v) for v in n["svg"]["viewBox"].split()]
        sx, sy = n["box"][2] / vb[2], n["box"][3] / vb[3]
        out = []
        for s in n["svg"]["shapes"]:
            pts = []
            if s["d"]:
                nums = [float(v) for v in re.findall(r"-?[\d.]+", s["d"])]
                pts = [[nums[i], nums[i + 1]] for i in range(0, len(nums) - 1, 2)]
                closed = s["d"].strip().upper().endswith("Z")
            else:
                nums = [float(v) for v in re.findall(r"-?[\d.]+", s["points"])]
                pts = [[nums[i], nums[i + 1]] for i in range(0, len(nums) - 1, 2)]
                closed = True
            pts = [[n["box"][0] + (p[0] - vb[0]) * sx, n["box"][1] + (p[1] - vb[1]) * sy] for p in pts]
            out.append({"t": "path", "pts": pts, "closed": closed, "fill": rgba(s["fill"]), "stroke": rgba(s["stroke"]),
                        "sw": px(s["sw"]) * sx, "cap": s["cap"], "anims": self.anims.get(s["id"], {}) if s["id"] else {},
                        "name": "line" if not closed else "shape"})
        return out

    def name_of(self, n):
        txt = self.first_text(n)
        cls = n["cls"].replace("clip", "").split()
        base = {"ff": "Fullscreen", "mv": "Zoom", "card": "Card", "in": "Card box", "media": "Media", "mz": "Media zoom", "stw": "Stamp",
                "stamp": "Stamp box (auto-fits text)", "phone": "Phone", "pin": "Phone screen", "row": "Row", "ctai": "CTA button (auto-fits text)",
                "cta": "CTA", "stopw": "STOP sign", "stopi": "STOP sign art", "wordsbox": "Words", "qbox": "Question mark", "xm": "X mark",
                "bigc": "Month counter", "flash": "Flash", "appbg": "App background", "pglow": "Pain glow", "c": "Day"}.get(cls[0] if cls else "", cls[0] if cls else n["tag"])
        return base + (" - " + txt if txt and base not in ("Flash",) else "")

    def first_text(self, n):
        for t in n["texts"]:
            if re.search(r"[A-Za-z0-9]", t["t"]):
                return t["t"]
        for k in n["kids"]:
            v = self.first_text(k)
            if v:
                return v
        return ""

    def has_anim(self, n):
        a = self.an(n)
        return any(p in a for p in ("x", "y", "scale", "scaleX", "rotation", "opacity"))

    def convert(self, n, top=False):
        cs = n["cs"]; a = self.an(n)
        tag = n["tag"]
        if tag in ("video", "img"):
            it = {"t": "media", "src": os.path.basename(n["attrs"]["src"]), "kind": "video" if tag == "video" else "image", "box": n["box"],
                  "fit": cs["of"] or "fill", "mstart": float(n["attrs"].get("data-media-start", 0)), "rate": float(n["attrs"].get("data-playback-rate", 1)),
                  "inout": self.inout(n), "anims": a, "name": os.path.splitext(os.path.basename(n["attrs"]["src"]))[0]}
            return [it]
        if tag == "svg":
            return self.svg_items(n)
        leaf_text = not n["kids"] and len(n["texts"]) == 1 and not rgba(cs["bg"]) and px(cs["bw"]) == 0
        leaf_rect = not n["kids"] and not n["texts"]
        clip = cs["overflow"] == "hidden" and not top and tag == "div" and "ff" not in n["cls"].split()
        if leaf_text and not top:
            it = self.text_item(n, n["texts"][0], cs, a); it["origin"] = self.origin(n)
            return [it]
        if leaf_rect and not top:
            r = self.rect_item(n, a)
            return [r] if r else []
        group = top or clip or self.has_anim(n)
        items = []
        r = self.rect_item(n)
        border = None
        if r:
            if group and r.get("stroke") and clip:
                border = dict(r, fill=None, name="border"); r = dict(r, stroke=None, sw=0)
            items.append(r)
        kids = sorted([(k["order"], 0, k) for k in n["texts"]] + [(i, 1, k) for i, k in enumerate(n["kids"])], key=lambda v: (v[0], v[1]))
        for _, isel, k in kids:
            if isel:
                items += self.convert(k)
            else:
                items.append(self.text_item(n, k, cs))
        if border:
            items.append(border)
        if not group:
            return items
        g = {"t": "group", "name": self.name_of(n), "box": n["box"], "items": items, "anims": {} if top else a, "origin": self.origin(n),
             "clip": {"radius": px(cs["radius"])} if clip else None, "shadow": shadows(cs["shadow"]) if r is None or not clip else (r.get("shadow") or []),
             "autofit": any(c in n["cls"].split() for c in ("stamp", "ctai")), "blend": cs["blend"], "inout": None if top else self.inout(n)}
        if clip and r:
            r["shadow"] = []
        if g["autofit"]:
            g["name"] = g["name"].split(" - ")[0]
        return [g]

    def inout(self, n):
        if "data-start" in n["attrs"]:
            s = float(n["attrs"]["data-start"]); return [s, s + float(n["attrs"]["data-duration"])]
        return None

def scene_range(n, anims, t_end):
    if "data-start" in n["attrs"]:
        s = float(n["attrs"]["data-start"]); return s, s + float(n["attrs"]["data-duration"])
    op = anims.get(n["id"], {}).get("opacity", [])
    on = [k[0] for k in op if k[1] == 1]; off = [k[0] for k in op if k[1] == 0 and on and k[0] > on[0]]
    if on:
        return on[0], (off[0] if off else t_end)
    if n["cs"].get("inlineOpacity") == "1":
        return 0.0, t_end
    return None

def shift_times(obj, dt):
    """Make every time in a converted item relative to a new origin."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k == "anims":
                for p, ks in v.items():
                    for kk in ks:
                        kk[0] = round(kk[0] - dt, 4)
            elif k == "inout" and v:
                obj[k] = [round(v[0] - dt, 4), round(v[1] - dt, 4)]
            elif k == "counter":
                v["t0"] = round(v["t0"] - dt, 4)
            elif k == "items":
                for it in v:
                    shift_times(it, dt)
    return obj

# ---------------------------------------------------------------- audio (same numbers as build_bed.py)
SR = 48000
def load(f):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()

def lufs(x):
    p = subprocess.run(["ffmpeg", "-hide_banner", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-af", "ebur128", "-f", "null", "-"],
                       input=np.asarray(x, np.float32).tobytes(), capture_output=True)
    lines = [l for l in p.stderr.decode(errors="replace").splitlines() if l.strip().startswith("I:")]
    return float(lines[-1].split()[1])

def db(x):
    return 20 * math.log10(max(x, 1e-9))

CFG = {"v1": ("riser_a.mp3", 9.60, 0.00, "theme_b.mp3"), "v2": ("riser_d.mp3", 9.30, 0.25, "theme_c.mp3"), "v3": ("riser_c.mp3", 7.50, 0.00, "theme_a.mp3")}
LEV = {"whoosh": -18, "stamp": -9, "marker": -12, "click": -13, "flip": -12, "drop": -3, "impact": -3}
DUCK_DB = -1.5   # the 25 % ducking of the HyperFrames mix, as one steady drop (AE has no sidechain)

def audio(V, ev):
    voicef = os.path.join(M, "assets/media", "voice.wav" if V == "v1" else f"voice_{V}.wav")
    voice = load(voicef); vL = lufs(voice); vpk = db(np.abs(voice).max())
    bed = load(os.path.join(M, f"assets/media/bed_{V}.wav"))
    # no make-up gain above the source: AE has no limiter, so boosting to -14 LUFS would clip the voice peaks.
    # keep the loudest peak of the voice + bed mix at -1.5 dBFS at most
    n = min(len(voice), len(bed)); mixd = voice[:n] + bed[:n]
    norm = min(0.0, -1.5 - db(np.abs(mixd).max()))
    rf, rpk, vac, tf = CFG[V]
    he = ev["hook_end"]; end_at = he - vac; L = int(end_at * SR)
    r = load(os.path.join(ROOT, "music", rf))[int(rpk * SR) - L:int(rpk * SR)]
    out = [{"name": "Voice", "file": voicef, "start": 0, "in": 0, "out": None, "gain": round(norm, 2)}]
    out.append({"name": "SFX riser", "file": os.path.join(ROOT, "music", rf), "start": round(end_at - rpk, 4), "in": 0, "out": round(end_at, 4),
                "gain": round(vL - 12 - lufs(r) + DUCK_DB + norm, 2), "fade_in": 0.25, "fade_out": 0.03})
    th = load(os.path.join(ROOT, "music", tf)); nn = min(len(th), int((ev["duration"] - he) * SR) + SR)
    out.append({"name": "Music", "file": os.path.join(ROOT, "music", tf), "start": round(he, 4), "in": round(he, 4), "out": round(min(ev["duration"], he + nn / SR), 4),
                "gain": round(vL - 13 - lufs(th) + DUCK_DB + norm, 2), "fade_out": 1.2})
    cache = {}
    for t, name in ev["sfx"]:
        if name not in cache:
            s = load(os.path.join(M, f"assets/sfx/{name}.wav"))
            env = np.convolve(np.abs(s), np.ones(240) / 240, "same")
            pk_i = int(np.argmax(env)) if name != "marker" else len(s) - 1
            cache[name] = (round(vpk + LEV[name] - db(np.abs(s).max()) + DUCK_DB + norm, 2), pk_i / SR)
        g, off = cache[name]
        st = t - off
        out.append({"name": "SFX " + name, "file": os.path.join(M, f"assets/sfx/{name}.wav"), "start": round(st, 4), "in": round(max(0, st), 4), "out": None, "gain": g})
    return out

# ---------------------------------------------------------------- per version
def version(V):
    subprocess.run([sys.executable, "gen.py", V], cwd=M, check=True, capture_output=True)
    html = open(os.path.join(M, "index.html"), encoding="utf-8").read()
    js = html[html.rindex("<script>") + 8:html.rindex("</script>")]
    page = re.sub(r'<script src="[^"]*gsap[^"]*"></script>', "", html)
    page = page[:page.rindex("<script>")] + "</body></html>"
    page = page.replace("</style>", "* { white-space: nowrap !important; }\n</style>", 1)
    dump_html = os.path.join(M, f"_ae_dump_{V}.html")
    open(dump_html, "w", encoding="utf-8").write(page)
    dump_json = os.path.join(HERE, f"_dom_{V}.json")
    env = dict(os.environ, PPTR=NPX, CHROME=CHROME)
    subprocess.run(["node", os.path.join(HERE, "dom_dump.js"), dump_html, dump_json], check=True, env=env)
    os.remove(dump_html)
    dump = json.load(open(dump_json, encoding="utf-8"))
    ev = json.load(open(os.path.join(M, f"events_{V}.json")))
    tws, special = parse_timeline(js)
    by = {}
    for w in tws:
        by.setdefault(w["target"], []).append(w)
    defaults = {"x": 0, "y": 0, "scale": 1, "scaleX": 1, "rotation": 0, "opacity": 1, "strokeDashoffset": 0}
    anims = {}
    css_op = {}
    css_bg = {}
    def walk(n):
        if n["id"]:
            css_op[n["id"]] = float(n["cs"]["op"])
            c = rgba(n["cs"]["bg"])
            if c:
                css_bg[n["id"]] = c[0]
        for k in n["kids"]:
            walk(k)
    for n in dump["top"]:
        walk(n)
    for tgt, ws in by.items():
        d = dict(defaults); d["opacity"] = css_op.get(tgt, 1.0)
        if tgt in css_bg:
            d["backgroundColor"] = css_bg[tgt]
        anims[tgt] = build_keys(ws, d)
    dur = ev["duration"]
    conv = Conv(dump, anims, special, dur)
    scenes = []
    for n in dump["top"]:
        rg = scene_range(n, anims, dur)
        if not rg:
            print(V, "skip (never shown)", n["id"]); continue
        items = conv.convert(n, top=True)
        g = items[0]
        ta = {p: k for p, k in anims.get(n["id"], {}).items() if p in ("x", "y", "scale", "scaleX", "rotation", "opacity")}
        if "opacity" in ta and all(k[2] == "hold" and k[1] in (0, 1) for k in ta["opacity"]):
            del ta["opacity"]   # visibility switches become the layer's in / out
        g["anims"] = json.loads(json.dumps(ta))
        z = int(n["cs"]["z"]) if n["cs"]["z"] not in ("auto", "") else 0
        scenes.append({"id": n["id"], "name": g["name"], "a": round(rg[0], 4), "b": round(rg[1], 4), "z": z, "full": "ff" in n["cls"].split(), "group": g})
    # camera
    cam = [[k[0], k[1] * 100, k[2]] for k in anims.get("cam", {}).get("scale", [])]
    # captions: group start/end, words with reveal times
    capd = []
    for g in dump["caps"]:
        ws = []
        for w in g["words"]:
            ks = anims.get(w["id"], {}).get("opacity", [])
            rev = [k[0] for k in ks if k[0] > 0.0001 or len(ks) == 1]
            ws.append({"w": w["t"], "k": w["k"], "t": round(min(rev) if rev else g["start"], 4), "box": w["box"], "base": w["base"], "color": rgba(w["color"])})
        capd.append({"start": g["start"], "end": round(g["start"] + g["dur"], 4), "cls": g["cls"], "box": g["box"], "words": ws,
                     "fs": px(g["fs"]), "shadow": shadows(g["words"][0]["tshadow"]) if g["words"] else []})
    return {"ver": V, "name": NAMES[V], "he": HE[V], "dur": dur, "host": os.path.join(M, "assets/media", "host.mp4" if V == "v1" else f"host_{V}.mp4"),
            "scenes": scenes, "cam": cam, "caps": capd, "audio": audio(V, ev), "metrics": dump["metrics"]}

def strip_boxes(o):
    if isinstance(o, dict):
        return {k: strip_boxes(v) for k, v in o.items()}
    if isinstance(o, list):
        return [strip_boxes(v) for v in o]
    return o

def main():
    vs = {V: version(V) for V in ("v1", "v2", "v3")}
    # one voice level for every hook and the shared body: the safest (lowest) of the three
    g0 = min(d["audio"][0]["gain"] for d in vs.values())
    for d in vs.values():
        dg = g0 - d["audio"][0]["gain"]
        for a in d["audio"]:
            a["gain"] = round(a["gain"] + dg, 2)
    subprocess.run([sys.executable, "gen.py", "v3"], cwd=M, check=True, capture_output=True)   # leave index.html as the last render left it
    v1 = vs["v1"]
    # body: v1 scenes from the cut on, times relative to the cut; check v2 / v3 bodies are the same picture shifted
    body = [shift_times(json.loads(json.dumps(s)), 0) for s in v1["scenes"] if s["a"] >= J - 0.01]
    for V in ("v2", "v3"):
        sh = HE[V] - J
        other = [s for s in vs[V]["scenes"] if s["a"] >= HE[V] - 0.01]
        same = len(other) == len(body) and all(abs(o["a"] - sh - b["a"]) < 0.01 and o["name"] == b["name"] for o, b in zip(other, body))
        bw1 = [(round(c["start"] - J, 2), " ".join(w["w"] for w in c["words"])) for c in v1["caps"] if c["start"] >= J - 0.05]
        bwV = [(round(c["start"] - HE[V], 2), " ".join(w["w"] for w in c["words"])) for c in vs[V]["caps"] if c["start"] >= HE[V] - 0.05]
        print(V, "body scenes same as v1:", same, len(other), "/", len(body), "| body captions same:", bw1 == bwV, len(bwV), "/", len(bw1))
    for s in body:
        dt = s["a"]
        shift_times(s["group"], dt); s["a"] = round(s["a"] - J, 4); s["b"] = round(s["b"] - J, 4)
    hooks = {}
    for V, d in vs.items():
        hs = []
        for s in d["scenes"]:
            if s["a"] >= d["he"] - 0.01:
                continue
            s = json.loads(json.dumps(s)); shift_times(s["group"], s["a"]); s["b"] = min(s["b"], d["he"]); hs.append(s)
        hooks[V] = hs
    cap_body = json.loads(json.dumps([c for c in v1["caps"] if c["start"] >= J - 0.05]))
    for c in cap_body:
        c["start"] = round(c["start"] - J, 4); c["end"] = round(c["end"] - J, 4)
        for w in c["words"]:
            w["t"] = round(w["t"] - J, 4)
    out = {"fps": FPS, "J": J, "root": ROOT.replace("\\", "/"), "media": os.path.join(M, "assets", "media").replace("\\", "/"),
           "safe": os.path.join(ROOT, "safe-zone-05.2026.png").replace("\\", "/"), "out": os.path.join(ROOT, "AE", "pa15_v4-v6.aep").replace("\\", "/"),
           "body": {"scenes": body, "cam": [[k[0] - J, k[1], k[2]] for k in v1["cam"] if k[0] >= J - 0.01], "caps": cap_body,
                    "host": v1["host"].replace("\\", "/"), "dur": round(v1["dur"] - J, 4),
                    "voice": {"file": v1["audio"][0]["file"].replace("\\", "/"), "gain": v1["audio"][0]["gain"]}},
           "versions": []}
    for V, d in vs.items():
        caps = [c for c in d["caps"] if c["start"] < d["he"] - 0.05]
        for c in caps:
            c["end"] = min(c["end"], d["he"])
        out["versions"].append({"ver": V, "name": d["name"], "he": d["he"], "dur": d["dur"], "host": d["host"].replace("\\", "/"),
                                "voice": {"file": d["audio"][0]["file"].replace("\\", "/"), "gain": d["audio"][0]["gain"]},
                                "scenes": hooks[V], "cam": [k for k in d["cam"] if k[0] < d["he"]], "caps": caps,
                                "audio": [dict(a, file=a["file"].replace("\\", "/")) for a in d["audio"]]})
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print("wrote", OUT, "body scenes", len(body), "hooks", {V: len(h) for V, h in hooks.items()}, "body caps", len(cap_body))

if __name__ == "__main__":
    main()
