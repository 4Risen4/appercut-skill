// Builds the editable After Effects 2026 project for pa15 v4-v6 from pa15_v4v6_ae.json (written by ae_export.py).
// Run from a Latin path:  AfterFX.exe -r "<scratch>\ae\ae_build.jsx"   (BASE holds the json and gets build_log.txt)
(function () {
var BASE = "%BASE%";
var LOG = []; function log(s) { LOG.push(s); }
function writeLog() { var f = new File(BASE + "build_log.txt"); f.encoding = "UTF-8"; f.open("w"); f.write(LOG.join("\n")); f.close(); }
try {
var jf = new File(BASE + "pa15_v4v6_ae.json"); jf.encoding = "UTF-8"; jf.open("r"); var D = eval("(" + jf.read() + ")"); jf.close();
var FPS = 30, W = 1080, H = 1920;

app.beginSuppressDialogs();
if (app.project) app.project.close(CloseOptions.DO_NOT_SAVE_CHANGES);
var proj = app.newProject();
app.beginUndoGroup("pa15 v4-v6 build");
function folder(name, parent) { var f = proj.items.addFolder(name); if (parent) f.parentFolder = parent; return f; }
var F_RENDER = folder("render"), F_AS = folder("assets");
var F_HOOK = folder("hooks", F_AS), F_BODY = folder("body", F_AS), F_TXT = folder("shared text", F_AS), F_SC = folder("scenes", F_AS),
    F_EL = folder("elements", F_AS), F_FT = folder("footage", F_AS), F_AU = folder("audio", F_AS), F_GD = folder("guides", F_AS);
var TXT_REG = [];

// ---------------------------------------------------------------- helpers
function hex(h) { h = String(h).replace("#", ""); return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255, parseInt(h.substr(4, 2), 16) / 255]; }
var FOOT = {};
function foot(path, fld) {
    if (FOOT[path]) return FOOT[path];
    var it = proj.importFile(new ImportOptions(new File(path))); it.parentFolder = fld || F_FT; FOOT[path] = it; return it;
}
function comp(name, w, h, dur, fld) { var c = proj.items.addComp(name, Math.max(4, Math.round(w)), Math.max(4, Math.round(h)), 1, Math.max(dur, 1 / FPS), FPS); c.parentFolder = fld || F_EL; c.bgColor = [0, 0, 0]; return c; }
function tr(l, m) { return l.property("ADBE Transform Group").property(m); }
function fx(l, m) { return l.property("ADBE Effect Parade").addProperty(m); }
function clean(s) { return String(s).replace(/[\r\n]+/g, " ").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, ""); }

// keys: [[t, value, outInterp]]  (outInterp: lin | hold)
function lerp(a, b, e) {
    if (isStr(a)) { var ca = hex(a), cb = hex(b); return [ca[0] + (cb[0] - ca[0]) * e, ca[1] + (cb[1] - ca[1]) * e, ca[2] + (cb[2] - ca[2]) * e]; }
    return a + (b - a) * e;
}
function isStr(v) { return (typeof v) === "string"; }
function isColor(v) { return isStr(v) && v.charAt(0) == "#"; }
function valAt(ks, t) {
    var i = -1; for (var j = 0; j < ks.length; j++) if (ks[j][0] <= t + 1e-6) i = j;
    if (i < 0) return ks[0][1];
    if (ks[i][2] == "hold" || i == ks.length - 1 || (isStr(ks[i][1]) && !isColor(ks[i][1]))) return ks[i][1];
    var a = ks[i], b = ks[i + 1]; return lerp(a[1], b[1], (t - a[0]) / (b[0] - a[0]));
}
function clipKeys(ks, dur) {
    if (!ks || !ks.length) return [];
    var out = [], first = true;
    for (var i = 0; i < ks.length; i++) {
        var k = ks[i];
        if (k[0] < -1e-4 || k[0] > dur + 1e-4) continue;
        if (first && k[0] > 1e-4 && ks[0][0] < 0) out.push([0, valAt(ks, 0), (i > 0 && ks[i - 1][2] == "hold") ? "hold" : "lin"]);
        first = false; out.push(k);
    }
    if (!out.length) out.push([0, valAt(ks, 0), "hold"]);
    return out;
}
function setKeys(p, ks, conv, dur) {
    ks = clipKeys(ks, dur); if (!ks.length) return;
    var vv = []; for (var i = 0; i < ks.length; i++) { var v = ks[i][1]; if (isColor(v)) v = hex(v); vv.push(conv ? conv(v) : v); }
    if (ks.length == 1) { p.setValue(vv[0]); return; }
    var tt = []; for (var i = 0; i < ks.length; i++) tt.push(ks[i][0]);
    p.setValuesAtTimes(tt, vv);
    for (var i = 0; i < ks.length; i++) {
        var k = p.nearestKeyIndex(ks[i][0]);
        p.setInterpolationTypeAtKey(k, KeyframeInterpolationType.LINEAR, ks[i][2] == "hold" ? KeyframeInterpolationType.HOLD : KeyframeInterpolationType.LINEAR);
    }
}
// transform keys of one layer; org = transform origin in the layer's comp coordinates
function transforms(l, an, org, dur) {
    if (!an) return;
    var pos = tr(l, "ADBE Position");
    if (an.x || an.y) {
        pos.dimensionsSeparated = true;
        var px = tr(l, "ADBE Position_0"), py = tr(l, "ADBE Position_1");
        if (an.x) setKeys(px, an.x, function (v) { return org[0] + v; }, dur);
        if (an.y) setKeys(py, an.y, function (v) { return org[1] + v; }, dur);
    }
    if (an.scale) setKeys(tr(l, "ADBE Scale"), an.scale, function (v) { return [v * 100, v * 100]; }, dur);
    else if (an.scaleX) setKeys(tr(l, "ADBE Scale"), an.scaleX, function (v) { return [v * 100, 100]; }, dur);
    if (an.rotation) setKeys(tr(l, "ADBE Rotate Z"), an.rotation, null, dur);
    if (an.opacity) setKeys(tr(l, "ADBE Opacity"), an.opacity, function (v) { return Math.max(0, Math.min(100, v * 100)); }, dur);
}
function shadowFx(l, list) {
    if (!list) return;
    for (var i = 0; i < list.length && i < 2; i++) {
        var s = list[i], e = fx(l, "ADBE Drop Shadow");
        try {
            e.property(1).setValue(hex(s.color)); e.property(2).setValue(s.op * 2.55);
            var d = Math.sqrt(s.x * s.x + s.y * s.y); e.property(3).setValue(d > 0 ? (Math.atan2(s.x, -s.y) * 180 / Math.PI + 360) % 360 : 180);
            e.property(4).setValue(d); e.property(5).setValue(s.blur);
        } catch (er) {}
    }
}
function setDoc(l, f) { var p = l.property("ADBE Text Properties").property("ADBE Text Document"); var d = p.value; f(d); p.setValue(d); }
function rectGroup(contents, name, w, h, cx, cy, fill, fop, stroke, sw, r) {
    var g = contents.addProperty("ADBE Vector Group"); g.name = name;
    var v = g.property("ADBE Vectors Group");
    var rc = v.addProperty("ADBE Vector Shape - Rect");
    rc.property("ADBE Vector Rect Size").setValue([Math.max(1, w - (sw || 0)), Math.max(1, h - (sw || 0))]);
    rc.property("ADBE Vector Rect Roundness").setValue(Math.max(0, (r || 0) - (sw || 0) / 2));
    if (stroke && sw) { var s = v.addProperty("ADBE Vector Graphic - Stroke"); s.property("ADBE Vector Stroke Color").setValue(hex(stroke[0])); s.property("ADBE Vector Stroke Width").setValue(sw); s.property("ADBE Vector Stroke Opacity").setValue(stroke[1]); }
    if (fill) { var f = v.addProperty("ADBE Vector Graphic - Fill"); f.property("ADBE Vector Fill Color").setValue(hex(fill[0])); f.property("ADBE Vector Fill Opacity").setValue(fop === undefined ? 100 : fop); }
    g.property("ADBE Vector Transform Group").property("ADBE Vector Position").setValue([cx, cy]);
    return g;
}
function shapeLayer(c, name) { var l = c.layers.addShape(); l.name = name || "shape"; tr(l, "ADBE Anchor Point").setValue([0, 0]); tr(l, "ADBE Position").setValue([0, 0]); return l; }
function roundedShape(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2); var k = 0.5523 * r, s = new Shape();
    s.vertices = [[x + r, y], [x + w - r, y], [x + w, y + r], [x + w, y + h - r], [x + w - r, y + h], [x + r, y + h], [x, y + h - r], [x, y + r]];
    s.inTangents = [[-k, 0], [0, 0], [0, -k], [0, 0], [k, 0], [0, 0], [0, k], [0, 0]];
    s.outTangents = [[0, 0], [k, 0], [0, 0], [0, k], [0, 0], [-k, 0], [0, 0], [0, -k]];
    s.closed = true; return s;
}
var SYM = /[←-⇿☀-➿✀-➿]/;

// ---------------------------------------------------------------- items
function addRect(c, it, O, dur) {
    var l = shapeLayer(c, it.name), org = it.origin || [it.box[0] + it.box[2] / 2, it.box[1] + it.box[3] / 2];
    var g = rectGroup(l.property("ADBE Root Vectors Group"), "box", it.box[2], it.box[3], it.box[0] + it.box[2] / 2 - org[0], it.box[1] + it.box[3] / 2 - org[1],
                      it.fill, it.fill ? it.fill[1] : 0, it.stroke, it.sw, it.radius);
    tr(l, "ADBE Position").setValue([org[0] - O[0], org[1] - O[1]]);
    transforms(l, it.anims, [org[0] - O[0], org[1] - O[1]], dur);
    if (it.anims && it.anims.backgroundColor) setKeys(g.property("ADBE Vectors Group").property("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color"), it.anims.backgroundColor, null, dur);
    shadowFx(l, it.shadow);
    return l;
}
function addGradient(c, it, O, dur) {
    var org = it.origin, l;
    if (it.glow) {
        l = shapeLayer(c, it.name); var g = l.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group"); var v = g.property("ADBE Vectors Group");
        v.addProperty("ADBE Vector Shape - Ellipse").property("ADBE Vector Ellipse Size").setValue([it.box[2] * 0.62, it.box[3] * 0.62]);
        v.addProperty("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue(hex(it.colors[0][0]));
        fx(l, "ADBE Gaussian Blur 2").property(1).setValue(it.box[2] * 0.22);
        tr(l, "ADBE Position").setValue([org[0] - O[0], org[1] - O[1]]);
        if (it.blend == "screen") l.blendingMode = BlendingMode.SCREEN;
        tr(l, "ADBE Opacity").setValue(0);
    } else {
        l = c.layers.addSolid([1, 1, 1], it.name, Math.round(it.box[2]), Math.round(it.box[3]), 1, dur);
        tr(l, "ADBE Position").setValue([it.box[0] + it.box[2] / 2 - O[0], it.box[1] + it.box[3] / 2 - O[1]]);
        var e = fx(l, "ADBE Ramp");
        try {
            e.property(1).setValue([it.box[2] * 0.5, it.box[3] * 0.4]); e.property(2).setValue(hex(it.colors[0][0]));
            e.property(3).setValue([it.box[2] * 0.5, it.box[3] * 1.15]); e.property(4).setValue(hex(it.colors[it.colors.length - 1][0])); e.property(5).setValue(2);
        } catch (er) { log("ramp " + er.toString()); }
    }
    transforms(l, it.anims, [org[0] - O[0], org[1] - O[1]], dur);
    return l;
}
function addText(c, it, O, dur) {
    var l = c.layers.addText(it.text);
    setDoc(l, function (d) {
        d.resetCharStyle(); d.resetParagraphStyle(); d.font = it.font; d.fontSize = it.size; d.applyFill = true; d.fillColor = hex(it.color ? it.color[0] : "#ffffff");
        d.applyStroke = false; d.tracking = it.track || 0; d.justification = ParagraphJustification.CENTER_JUSTIFY;
    });
    symbolFont(l, it.text);
    var org = it.origin || [it.x, it.base];
    tr(l, "ADBE Anchor Point").setValue([org[0] - it.x, org[1] - it.base]);
    tr(l, "ADBE Position").setValue([org[0] - O[0], org[1] - O[1]]);
    l.name = clean(it.name) || "symbol " + it.text;
    transforms(l, it.anims, [org[0] - O[0], org[1] - O[1]], dur);
    shadowFx(l, it.shadow);
    var sp = l.property("ADBE Text Properties").property("ADBE Text Document");
    if (it.anims && it.anims.textContent) {
        var ks = clipKeys(it.anims.textContent, dur);
        for (var j = 0; j < ks.length; j++) { var d = sp.value; d.text = String(ks[j][1]); sp.setValueAtTime(ks[j][0], d); }
        for (var j = 1; j <= sp.numKeys; j++) sp.setInterpolationTypeAtKey(j, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD);
    } else if (it.counter) {
        var k = it.counter;
        sp.expression = "var from=" + k.a + ", to=" + k.b + ", t0=" + k.t0 + ", t1=" + (k.t0 + k.dur) + ";\nvar v=Math.round(linear(time,t0,t1,from,to));\n\"0:\"+(v<10?\"0\"+v:v);";
    } else if (/[A-Za-z].*[A-Za-z]/.test(it.text)) TXT_REG.push({ l: l, text: it.text });
    return l;
}
// symbols (arrows, checks, sun, moon, bolt) are not in Outfit: set them in Segoe UI Symbol
function symbolFont(l, text) {
    if (!SYM.test(text)) return;
    try {
        var p = l.property("ADBE Text Properties").property("ADBE Text Document"), d = p.value;
        for (var i = 0; i < text.length; i++) if (SYM.test(text.charAt(i))) d.characterRange(i, i + 1).font = "SegoeUISymbol";
        p.setValue(d);
    } catch (er) { log("symbol font " + text + ": " + er.toString()); }
}
function addPath(c, it, O, dur) {
    var l = shapeLayer(c, it.name); var g = l.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group"); g.name = it.name; var v = g.property("ADBE Vectors Group");
    var s = new Shape(), pts = []; for (var i = 0; i < it.pts.length; i++) pts.push([it.pts[i][0] - O[0], it.pts[i][1] - O[1]]);
    s.vertices = pts; s.closed = it.closed; v.addProperty("ADBE Vector Shape - Group").property("ADBE Vector Shape").setValue(s);
    if (it.stroke && it.sw) { var st = v.addProperty("ADBE Vector Graphic - Stroke"); st.property("ADBE Vector Stroke Color").setValue(hex(it.stroke[0])); st.property("ADBE Vector Stroke Width").setValue(it.sw); if (it.cap == "round") st.property("ADBE Vector Stroke Line Cap").setValue(2); }
    if (it.fill) { var f = v.addProperty("ADBE Vector Graphic - Fill"); f.property("ADBE Vector Fill Color").setValue(hex(it.fill[0])); }
    // AE draws the first item of a group on top: stroke (added first) stays over the fill, like CSS
    if (it.anims && it.anims.strokeDashoffset) {
        var tm = v.addProperty("ADBE Vector Filter - Trim");
        setKeys(tm.property("ADBE Vector Trim End"), it.anims.strokeDashoffset, function (v) { return (1 - v) * 100; }, dur);
    }
    return l;
}
function addMedia(c, it, O, dur) {
    var src = foot(D.media + "/" + it.src); var l = c.layers.add(src); l.name = (it.kind == "video" ? "VIDEO " : "PICTURE ") + it.name + " (swap here)";
    var w = src.width, h = src.height, sx = it.box[2] / w, sy = it.box[3] / h, s;
    if (it.fit == "contain") s = [Math.min(sx, sy), Math.min(sx, sy)]; else if (it.fit == "cover") s = [Math.max(sx, sy), Math.max(sx, sy)]; else s = [sx, sy];
    tr(l, "ADBE Scale").setValue([s[0] * 100, s[1] * 100]);
    tr(l, "ADBE Position").setValue([it.box[0] + it.box[2] / 2 - O[0], it.box[1] + it.box[3] / 2 - O[1]]);
    var io = it.inout || [0, dur];
    if (it.kind == "video") {
        if (l.hasAudio) l.audioEnabled = false;
        if (it.rate != 1) l.stretch = 100 / it.rate;
        l.startTime = io[0] - it.mstart / it.rate;
    }
    l.inPoint = Math.max(0, io[0]); l.outPoint = Math.min(dur, io[1]);
    return l;
}
function bounds(it, acc) {
    function add(x0, y0, x1, y1) { acc[0] = Math.min(acc[0], x0); acc[1] = Math.min(acc[1], y0); acc[2] = Math.max(acc[2], x1); acc[3] = Math.max(acc[3], y1); }
    if (it.t == "path") { for (var i = 0; i < it.pts.length; i++) add(it.pts[i][0], it.pts[i][1], it.pts[i][0], it.pts[i][1]); }
    else if (it.box) add(it.box[0], it.box[1], it.box[0] + it.box[2], it.box[1] + it.box[3]);
    if (it.items && !it.clip) for (var i = 0; i < it.items.length; i++) bounds(it.items[i], acc);
    return acc;
}
var GN = {};
function uname(n) { n = clean(n) || "group"; if (GN[n]) { GN[n]++; return n + " " + GN[n]; } GN[n] = 1; return n; }
// group: its own comp (clips like CSS overflow:hidden; animates as one piece)
function addGroup(c, it, O, dur) {
    var b;
    if (it.clip) b = [it.box[0], it.box[1], it.box[0] + it.box[2], it.box[1] + it.box[3]];
    else { b = bounds(it, [1e9, 1e9, -1e9, -1e9]); var m = 60; b = [b[0] - m, b[1] - m, b[2] + m, b[3] + m]; }
    if (it.autofit) { b[0] -= 300; b[2] += 300; }
    var GO = [b[0], b[1]], gc = comp(uname(it.name), b[2] - b[0], b[3] - b[1], dur, F_EL);
    var layers = buildItems(gc, it.items, GO, dur);
    if (it.autofit) autoFit(gc, layers);
    var l = c.layers.add(gc); l.name = clean(it.name);
    var org = it.origin;
    tr(l, "ADBE Anchor Point").setValue([org[0] - GO[0], org[1] - GO[1]]);
    tr(l, "ADBE Position").setValue([org[0] - O[0], org[1] - O[1]]);
    if (it.clip && it.clip.radius > 0) {
        var mk = l.property("ADBE Mask Parade").addProperty("ADBE Mask Atom");
        mk.property("ADBE Mask Shape").setValue(roundedShape(it.box[0] - GO[0], it.box[1] - GO[1], it.box[2], it.box[3], it.clip.radius));
    }
    transforms(l, it.anims, [org[0] - O[0], org[1] - O[1]], dur);
    shadowFx(l, it.shadow);
    if (it.blend == "screen") l.blendingMode = BlendingMode.SCREEN;
    if (it.inout) { l.inPoint = Math.max(0, it.inout[0]); l.outPoint = Math.min(dur, it.inout[1]); }
    return l;
}
// background follows the text width (translation-safe); other pieces (the arrow) move with the edge
function autoFit(gc, layers) {
    var tl = null, rl = null;
    for (var i = 0; i < layers.length; i++) {
        var l = layers[i];
        if (!tl && l instanceof TextLayer && /[A-Za-z].*[A-Za-z]/.test(l.property("ADBE Text Properties").property("ADBE Text Document").value.text)) tl = l;
        if (!rl && l instanceof ShapeLayer) rl = l;
    }
    if (!tl || !rl) return;
    var w0 = tl.sourceRectAtTime(0, false).width;
    tl.name = clean(tl.name);
    rl.name = "Box (auto-fits text)";
    rl.property("ADBE Root Vectors Group").property(1).property("ADBE Vectors Group").property(1).property("ADBE Vector Rect Size").expression =
        "var r = thisComp.layer(\"" + tl.name + "\").sourceRectAtTime(time, false);\n[value[0] + r.width - " + w0.toFixed(1) + ", value[1]];";
    for (var i = 0; i < layers.length; i++) {
        var l = layers[i];
        if (l === tl || l === rl || !(l instanceof TextLayer)) continue;
        var p = tr(l, "ADBE Position");
        var e = "var r = thisComp.layer(\"" + tl.name + "\").sourceRectAtTime(time, false);\nvalue + (r.width - " + w0.toFixed(1) + ") / 2;";
        if (p.dimensionsSeparated) tr(l, "ADBE Position_0").expression = e; else p.expression = "var r = thisComp.layer(\"" + tl.name + "\").sourceRectAtTime(time, false);\n[value[0] + (r.width - " + w0.toFixed(1) + ") / 2, value[1]];";
        l.name = "Arrow (follows the text)";
    }
}
function buildItems(c, items, O, dur) {
    var out = [];
    for (var i = 0; i < items.length; i++) {
        var it = items[i], l = null;
        try {
            if (it.t == "rect") l = addRect(c, it, O, dur);
            else if (it.t == "gradient") l = addGradient(c, it, O, dur);
            else if (it.t == "text") l = addText(c, it, O, dur);
            else if (it.t == "path") l = addPath(c, it, O, dur);
            else if (it.t == "media") l = addMedia(c, it, O, dur);
            else if (it.t == "group") l = addGroup(c, it, O, dur);
        } catch (er) { log("  item " + it.t + " " + (it.name || "") + ": " + er.toString() + " line " + er.line); }
        if (l) out.push(l);
    }
    return out;
}
function mediaName(it) { if (it.t == "media") return it.name; if (it.items) for (var i = 0; i < it.items.length; i++) { var n = mediaName(it.items[i]); if (n) return n; } return ""; }

// ---------------------------------------------------------------- scenes: each one a full-frame comp in "scenes"
var SN = {};
function sceneComp(s) {
    var g = s.group, nm = clean(s.name);
    if (nm == "Fullscreen" || nm == "Card") nm += " - " + (mediaName(g) || s.id);
    else if (nm.indexOf("Fullscreen - ") === 0) nm = "Fullscreen - " + mediaName(g) + " (" + nm.substr(13) + ")";
    if (SN[nm]) { SN[nm]++; nm += " (" + SN[nm] + ")"; } else SN[nm] = 1;
    var dur = s.b - s.a, sc = comp(nm, W, H, dur, F_SC);
    buildItems(sc, g.items, [0, 0], dur);
    return sc;
}
function placeScenes(c, list) {
    list.sort(function (x, y) { return x.z - y.z; });
    for (var i = 0; i < list.length; i++) {
        var s = list[i];
        try {
            var sc = sceneComp(s), l = c.layers.add(sc); l.name = sc.name; l.startTime = s.a; l.outPoint = s.b;
            var org = s.group.origin;
            tr(l, "ADBE Anchor Point").setValue(org); tr(l, "ADBE Position").setValue(org);
            if (s.group.anims) transforms(l, shiftKeys(s.group.anims, s.a), org, c.duration);
            log("  scene ok " + sc.name);
        } catch (er) { log("  SCENE FAIL " + s.name + ": " + er.toString() + " line " + er.line); }
    }
}
function shiftKeys(an, dt) { var o = {}; for (var p in an) { o[p] = []; for (var i = 0; i < an[p].length; i++) o[p].push([an[p][i][0] + dt, an[p][i][1], an[p][i][2]]); } return o; }

// ---------------------------------------------------------------- video (a-roll with the eye-locked zooms), subtitles, parts
function videoComp(name, host, t0, dur, cam, fld) {
    var vc = comp(name, W, H, dur, fld), src = foot(host);
    var l = vc.layers.add(src); l.name = "A-roll (picture only, voice is the Voice layer)"; l.startTime = -t0; if (l.hasAudio) l.audioEnabled = false;
    var ax = src.width * 0.47, ay = src.height * 0.365;
    tr(l, "ADBE Anchor Point").setValue([ax, ay]); tr(l, "ADBE Position").setValue([W * 0.47, H * 0.365]);
    var ks = []; for (var i = 0; i < cam.length; i++) ks.push([cam[i][0], cam[i][1], cam[i][2]]);
    setKeys(tr(l, "ADBE Scale"), ks, function (v) { return [v, v]; }, dur);
    return vc;
}
function subsComp(name, caps, dur, fld) {
    var c = comp(name, W, H, dur, fld);
    for (var i = 0; i < caps.length; i++) {
        var g = caps[i];
        try {
            var txt = [], keyIdx = [], pos = 0;
            for (var j = 0; j < g.words.length; j++) { if (g.words[j].k) keyIdx.push([pos, g.words[j].w.length]); txt.push(g.words[j].w); pos += g.words[j].w.length + 1; }
            var s = txt.join(" "), l = c.layers.addText(s), dark = g.cls.indexOf("dark") >= 0;
            var col = g.words[0].color ? g.words[0].color[0] : "#ffffff";
            setDoc(l, function (d) { d.resetCharStyle(); d.resetParagraphStyle(); d.font = "Outfit-ExtraBold"; d.fontSize = g.fs; d.applyFill = true; d.fillColor = hex(col); d.applyStroke = false; d.tracking = -5; d.justification = ParagraphJustification.CENTER_JUSTIFY; });
            if (keyIdx.length) {
                try {
                    var sp = l.property("ADBE Text Properties").property("ADBE Text Document"), d = sp.value, kc = null;
                    for (var j = 0; j < g.words.length; j++) if (g.words[j].k && g.words[j].color) kc = g.words[j].color[0];
                    for (var j = 0; j < keyIdx.length; j++) d.characterRange(keyIdx[j][0], keyIdx[j][0] + keyIdx[j][1]).fillColor = hex(kc || "#9dbaff");
                    sp.setValue(d);
                } catch (er) { log("key colour " + s + ": " + er.toString()); }
            }
            tr(l, "ADBE Anchor Point").setValue([0, 0]); tr(l, "ADBE Position").setValue([g.box[0] + g.box[2] / 2, g.words[0].base]);
            l.inPoint = Math.max(0, g.start); l.outPoint = Math.min(dur, g.end); l.name = s;
            // word by word: an index range hides the words not said yet
            var an = l.property("ADBE Text Properties").property("ADBE Text Animators").addProperty("ADBE Text Animator"); an.name = "Reveal word by word";
            an.property("ADBE Text Animator Properties").addProperty("ADBE Text Opacity").setValue(0);
            var sel = an.property("ADBE Text Selectors").addProperty("ADBE Text Selector"), adv = sel.property("ADBE Text Range Advanced");
            adv.property("ADBE Text Range Units").setValue(2); adv.property("ADBE Text Range Type2").setValue(3);
            sel.property("ADBE Text Index End").setValue(100);
            var ks = [[Math.max(0, g.start), 0, "hold"]];
            for (var j = 0; j < g.words.length; j++) ks.push([Math.max(g.start, g.words[j].t), j + 1, "hold"]);
            var uk = []; for (var j = 0; j < ks.length; j++) { if (uk.length && Math.abs(uk[uk.length - 1][0] - ks[j][0]) < 1e-4) uk[uk.length - 1] = ks[j]; else uk.push(ks[j]); }
            setKeys(sel.property("ADBE Text Index Start"), uk, null, dur);
            shadowFx(l, g.shadow);
        } catch (er) { log("  caption fail " + i + ": " + er.toString() + " line " + er.line); }
    }
    return c;
}
function partComp(name, host, t0, dur, cam, scenes, caps, fld, voice) {
    var c = comp(name, W, H, dur, fld);
    c.layers.addSolid([0, 0, 0], "Black background", W, H, 1, dur);
    var vl = c.layers.add(videoComp(name + " Video (a-roll + zooms)", host, t0, dur, cam, fld)); vl.name = "Video";
    placeScenes(c, scenes);
    var sl = c.layers.add(subsComp(name + " Subs", caps, dur, fld)); sl.name = "Subs";
    // this part's own voice (re-recorded per language), under the picture layers in the list
    if (voice) {
        var vo = c.layers.add(foot(voice.file, F_AU)); vo.name = "Voice"; vo.startTime = -t0; vo.inPoint = 0; vo.outPoint = dur;
        vo.property("ADBE Audio Group").property("ADBE Audio Levels").setValue([voice.gain, voice.gain]);
        vo.moveToEnd();
    }
    return c;
}

// ---------------------------------------------------------------- body (once, shared) + hook per version
var B = D.body, BODY = null;
try { BODY = partComp("Body (shared by v4-v6)", B.host, D.J, B.dur, B.cam, B.scenes, B.caps, F_BODY, B.voice); log("body ok " + BODY.numLayers + " layers"); }
catch (er) { log("BODY FAIL " + er.toString() + " line " + er.line); }

var SAFE = new File(D.safe);
for (var vi = 0; vi < D.versions.length; vi++) {
    var V = D.versions[vi], tag = V.name.replace(/^pa15_sc4_/, "").replace(/_quiz.*$/, "");
    try {
        var HOOK = partComp("Hook " + tag, V.host, 0, V.he, V.cam, V.scenes, V.caps, F_HOOK, V.voice);
        var rc = comp(V.name, W, H, V.dur, F_RENDER);
        var bl = rc.layers.add(BODY); bl.startTime = V.he; bl.name = "Body";
        var hl = rc.layers.add(HOOK); hl.name = "Hook"; hl.outPoint = V.he; hl.moveAfter(bl);
        var music = [];
        for (var i = 0; i < V.audio.length; i++) {
            var A = V.audio[i];
            if (A.name == "Voice") continue;   // the voice lives inside Hook and Body
            var al = rc.layers.add(foot(A.file, F_AU)); al.name = A.name;
            al.startTime = A.start; al.inPoint = Math.max(0, A["in"]);
            if (A.out !== null && A.out !== undefined) al.outPoint = Math.min(A.out, V.dur);
            var lv = al.property("ADBE Audio Group").property("ADBE Audio Levels"), g = A.gain, ks = [];
            if (A.fade_in) { ks.push([al.inPoint, [-48, -48]]); ks.push([al.inPoint + A.fade_in, [g, g]]); }
            if (A.fade_out) { ks.push([al.outPoint - A.fade_out, [g, g]]); ks.push([al.outPoint, [-48, -48]]); }
            if (ks.length) { var tt = [], vv = []; for (var k = 0; k < ks.length; k++) { tt.push(ks[k][0]); vv.push(ks[k][1]); } lv.setValuesAtTimes(tt, vv); } else lv.setValue([g, g]);
            if (A.name == "Music") music.push(al); else al.moveToEnd();
        }
        for (var i = 0; i < music.length; i++) music[i].moveToEnd();   // music is always the last layer
        if (SAFE.exists) { var sz = rc.layers.add(foot(SAFE.fsName, F_GD)); sz.name = "Safe zone (guide)"; sz.guideLayer = true; sz.enabled = false; sz.moveToBeginning(); }
        log("version ok " + V.ver + " -> " + rc.name + " layers " + rc.numLayers);
    } catch (er) { log("VERSION FAIL " + V.ver + ": " + er.toString() + " line " + er.line); }
}

// ---------------------------------------------------------------- repeated copy lives once in "Shared Text"
var STC_NAME = "Shared Text (edit repeated text here)";
var cnt = {}, order = [];
for (var i = 0; i < TXT_REG.length; i++) { var k = TXT_REG[i].text; if (!cnt[k]) { cnt[k] = 0; order.push(k); } cnt[k]++; }
var shared = []; for (var i = 0; i < order.length; i++) if (cnt[order[i]] > 1) shared.push(order[i]);
var stc = comp(STC_NAME, W, H, 10, F_TXT); stc.layers.addSolid(hex("#e6ecfa"), "background (not rendered anywhere)", W, H, 1);
var MASTER = {};
for (var i = 0; i < shared.length; i++) {
    var k = shared[i], ml = stc.layers.addText(k);
    setDoc(ml, function (d) { d.resetCharStyle(); d.resetParagraphStyle(); d.font = "Outfit-ExtraBold"; d.fontSize = 44; d.applyFill = true; d.fillColor = hex("#1e2433"); d.applyStroke = false; d.justification = ParagraphJustification.LEFT_JUSTIFY; });
    var nm = "TXT " + (i + 1) + " - " + clean(k).substr(0, 40); ml.name = nm;
    tr(ml, "ADBE Position").setValue([60, 120 + i * 90]);
    MASTER[k] = nm;
}
var linked = 0;
for (var i = 0; i < TXT_REG.length; i++) {
    var g = TXT_REG[i]; if (!MASTER[g.text]) continue;
    try { g.l.property("ADBE Text Properties").property("ADBE Text Document").expression = "comp(\"" + STC_NAME + "\").layer(\"" + MASTER[g.text] + "\").text.sourceText.value;"; linked++; } catch (er) { log("link fail " + g.text + " " + er.toString()); }
}
log("shared text: " + shared.length + " strings, " + linked + " layers linked: " + shared.join(" | "));

// ---------------------------------------------------------------- labels: red = needs localisation, nothing else is red
var MEMO = {};
function hasText(c) {
    if (MEMO[c.id] !== undefined) return MEMO[c.id]; MEMO[c.id] = false;
    for (var i = 1; i <= c.numLayers; i++) { var l = c.layer(i); if (l instanceof TextLayer || (l.source instanceof CompItem && hasText(l.source))) { MEMO[c.id] = true; break; } }
    return MEMO[c.id];
}
var RED_L = 1, AQUA = 3, LAV = 5, SEA = 7, BLUE = 8, GRN = 9, BROWN = 12, SAND = 15;
for (var i = 1; i <= proj.numItems; i++) {
    var c = proj.item(i);
    if (c instanceof FolderItem) continue;
    try {
        if (!(c instanceof CompItem)) { c.label = (c.hasVideo ? (c.mainSource && c.mainSource.isStill ? LAV : AQUA) : SEA); continue; }
        c.label = hasText(c) ? RED_L : SAND;
        for (var j = 1; j <= c.numLayers; j++) {
            var l = c.layer(j), lb = SAND;
            if (l instanceof TextLayer) lb = RED_L;
            else if (l instanceof ShapeLayer) lb = BLUE;
            else if (l.nullLayer) lb = BROWN;
            else if (l.adjustmentLayer) lb = LAV;
            else if (l.source instanceof CompItem) lb = hasText(l.source) ? RED_L : SAND;
            else if (l.name == "Voice") lb = RED_L;
            else if (l.guideLayer) lb = GRN;
            else if (l.source && l.source.mainSource instanceof SolidSource) lb = BROWN;
            else if (l.hasAudio && !l.hasVideo) lb = SEA;
            else if (l.source && l.source.mainSource && l.source.mainSource.isStill) lb = LAV;
            else lb = AQUA;
            l.label = lb;
        }
    } catch (er) { log("label fail " + c.name + " " + er.toString()); }
}

app.endUndoGroup();
var of = new File(D.out); if (!of.parent.exists) of.parent.create();
proj.save(of); log("saved " + of.fsName + " " + of.exists);
} catch (er) { log("FATAL " + er.toString() + " line " + er.line); }
try { app.endSuppressDialogs(false); } catch (er) {}
writeLog();
})();
