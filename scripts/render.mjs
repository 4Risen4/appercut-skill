// Fast HyperFrames render on any computer (Windows / macOS).
// node render.mjs bench <project dir>                      finds the fastest settings on a 10 s piece and remembers them
// node render.mjs run   <project dir> -o out.mp4 [--draft] [-- extra hyperframes flags]
// node render.mjs compress <in.mp4> <out.mp4> [--mb 28]     720p copy for sending
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WIN, MAC, HOME, readConfig, saveConfig, hardware, hwEncoder, shim, run, flag, bool } from "./lib.mjs";

const args = process.argv.slice(2);
const cut = args.indexOf("--"), extra = cut >= 0 ? args.splice(cut).slice(1) : [];
const cmd = args.shift();
const die = (m) => { console.error(m); process.exit(1); };

const hw = hardware();
const sig = `${hw.cpu}|${hw.threads}|${hw.ramGB}|${hw.gpus.join("+")}`;
// Each worker is a separate Chrome with video frames in memory: keep 8 GB for the system, ~1.9 GB per worker, half of the CPU threads.
const safeWorkers = Math.max(1, Math.min(Math.floor(hw.threads / 2), Math.floor((hw.ramGB - 8) / 1.9), 12));

function gpuFlags() {
  const f = [];
  if (hwEncoder()) f.push("--gpu");
  if (MAC || hw.gpus.some((g) => /nvidia|geforce|rtx|radeon|amd|intel|arc/i.test(g))) f.push("--browser-gpu");
  return f;
}
function defaults() {
  return [...gpuFlags(), "--workers", "auto"];
}
function render(dir, out, flags, more, quiet, minutes = 0) {
  const [c, a, o] = shim("npx", ["--yes", "hyperframes", "render", dir, "-o", out, "--fps", "30", ...flags, ...more]);
  const t = Date.now();
  const r = spawnSync(c, a, { ...o, stdio: quiet ? "pipe" : "inherit", encoding: "utf8", timeout: minutes ? minutes * 60e3 : undefined, maxBuffer: 1 << 26 });
  return { ok: r.status === 0 && fs.existsSync(out), sec: (Date.now() - t) / 1000, log: `${r.stdout || ""}${r.stderr || ""}` };
}

if (cmd === "bench") {
  const dir = path.resolve(args[0] || ".");
  const g = gpuFlags();
  const w = [...new Set([Math.max(1, Math.floor(safeWorkers / 2)), safeWorkers])];
  const variants = w.map((n) => [...g, "--workers", String(n)]);
  variants.push([...g, "--workers", "auto"]);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "appercut_bench_"));
  let best = null;
  console.log(`Тест скорости на 10 секундах ролика: ${hw.cpu}, ${hw.ramGB} ГБ, ${hw.gpus.join(" + ")}`);
  // The first run also fills the frame cache (minutes on a long film), so it is not measured.
  // Only the capture stage is compared: start-up time is the same for any film length and would hide the difference.
  render(dir, path.join(tmp, "warm.mp4"), variants[0], ["--quality", "draft", "--start", "4", "--end", "5"], true, 15);
  variants.forEach((f, i) => {
    const r = render(dir, path.join(tmp, `b${i}.mp4`), f, ["--quality", "delivery", "--start", "4", "--end", "14"], true, 5);
    const cap = Number(r.log.match(/capture (\d+(?:\.\d+)?)s/)?.[1]) || r.sec;
    console.log(`${r.ok ? cap.toFixed(1) + " с" : "не сработал"}  ${f.join(" ")}`);
    if (!r.ok) console.log(r.log.trim().split("\n").slice(-4).join("\n"));
    if (r.ok && (!best || cap < best.sec)) best = { sec: cap, flags: f };
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  if (!best) die("Ни один вариант не сработал: npx hyperframes doctor");
  saveConfig({ render: { sig, flags: best.flags, at: new Date().toISOString() } });
  console.log(`Запомнил самый быстрый: ${best.flags.join(" ")}`);
} else if (cmd === "run") {
  const out = path.resolve(flag(args, "-o") || die("нужен -o <файл>.mp4"));
  const draft = bool(args, "--draft");
  const saved = readConfig().render;
  const flags = saved?.sig === sig ? saved.flags : defaults();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  console.log(`Флаги: ${flags.join(" ")}${saved?.sig === sig ? " (подобраны тестом)" : " (без теста)"}`);
  let r = render(path.resolve(args[0] || "."), out, flags, ["--quality", draft ? "draft" : "delivery", ...extra]);
  if (!r.ok && flags.length > 2) {
    console.log("С ускорением не вышло, повторяю безопасно: 1 поток, без видеокарты");
    r = render(path.resolve(args[0] || "."), out, ["--workers", "1", "--no-browser-gpu"], ["--quality", draft ? "draft" : "delivery", ...extra]);
  }
  if (!r.ok) die("Рендер не удался");
  console.log(`Готово за ${Math.floor(r.sec / 60)} мин ${Math.round(r.sec % 60)} с: ${out}`);
} else if (cmd === "compress") {
  const mb = Number(flag(args, "--mb", 28));
  const [src, dst] = args;
  if (!src || !dst) die("usage: compress <in.mp4> <out.mp4> [--mb 28]");
  if (path.resolve(src) === path.resolve(dst)) die("Нельзя сжимать файл сам в себя");
  const dur = Number(run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src]).out);
  if (!dur) die("Не читается: " + src);
  const kbps = Math.min(6000, Math.floor((mb * 8192 * 0.93) / dur - 128));
  const enc = hwEncoder() || "libx264";
  const r = run("ffmpeg", ["-v", "error", "-y", "-i", src, "-vf", "scale=720:-2", "-c:v", enc, "-b:v", `${kbps}k`, "-maxrate", `${Math.round(kbps * 1.2)}k`, "-bufsize", `${kbps * 2}k`, "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", dst], { timeout: 20 * 60e3 });
  if (!r.ok) die(r.err);
  console.log(`${dst}: ${(fs.statSync(dst).size / 2 ** 20).toFixed(1)} МБ, ${enc}`);
} else die("usage: node render.mjs bench|run|compress ...");
