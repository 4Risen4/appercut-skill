// Shared helpers for the appercut skill scripts (Windows + macOS). No dependencies.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const HOME = path.join(os.homedir(), ".appercut");
export const WIN = process.platform === "win32";
export const MAC = process.platform === "darwin";

const CONFIG = path.join(HOME, "config.json");
export function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG, "utf8")); } catch { return {}; }
}
export function saveConfig(patch) {
  const next = { ...readConfig(), ...patch };
  try {
    fs.mkdirSync(HOME, { recursive: true });
    fs.writeFileSync(CONFIG, JSON.stringify(next, null, 2));
  } catch { console.log("!!   Настройки не сохранены: нет доступа к " + HOME); }
  return next;
}

// Codex sets this for every command it runs. Codex started from Claude Code also has CLAUDE* variables, so check Codex first.
export const IN_CODEX = "CODEX_THREAD_ID" in process.env;

// On Windows the Codex sandbox runs commands as a separate user that has neither the mapped drive nor its saved password.
const user = (() => { try { return os.userInfo().username; } catch { return process.env.USERNAME || ""; } })();
export const IN_SANDBOX = /^codexsandbox/i.test(user) || "CODEX_SANDBOX" in process.env;
export const SANDBOX_HELP = `Диск, скорее всего, подключён, но песочница Codex его не видит: команда запущена от пользователя "${user}", а не от человека. Подключать диск заново НЕ нужно.
1. Запроси разрешение запустить эту команду вне песочницы.
2. Разрешение не появляется - скажи человеку: чат должен быть открыт в режиме Codex, а не ChatGPT (переключатель слева вверху), и рядом с полем ввода нужно выбрать полный доступ (Full access). Предупреди, что тогда Codex может менять любые файлы без вопросов.`;

// Runs a program without a shell. Never throws.
export function run(cmd, args = [], opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 20000, windowsHide: true, maxBuffer: 1 << 26, ...opts });
  return { ok: r.status === 0, out: (r.stdout || "").trim(), err: (r.stderr || "").trim(), missing: r.error?.code === "ENOENT", timedOut: r.error?.code === "ETIMEDOUT" };
}

// npm-installed CLIs (npx, codex, claude) are .cmd shims on Windows and need cmd.exe there.
// Every argument is quoted, so paths with spaces and Cyrillic work.
export function shim(name, args) {
  if (!WIN) return [name, args, {}];
  const q = (a) => (/^[\w@.,:=\/\\-]+$/.test(a) ? a : `"${String(a).replace(/"/g, '\\"')}"`);
  return ["cmd.exe", ["/d", "/s", "/c", `"${[name, ...args].map(q).join(" ")}"`], { windowsVerbatimArguments: true }];
}
export function runShim(name, args, opts = {}) {
  const [c, a, o] = shim(name, args);
  return run(c, a, { ...o, ...opts });
}

// A dead network drive can hang fs calls for a long time, so probe it in a child process.
export function reachable(dir, ms = 8000) {
  return run(process.execPath, ["-e", "process.exit(require('fs').existsSync(process.argv[1])?0:1)", dir], { timeout: ms }).ok;
}

export const PROJECTS = {
  postava: { title: "Postava", folder: "Postava" },
  kegel: { title: "Dr. Kegel", folder: "Dr_Kegel" },
};
export const SHARE = { host: "192.168.88.56", name: "design_assets", letter: "W:" };

export function projectKey(name = "") {
  const n = name.toLowerCase().replace(/[^a-z]/g, "");
  if (n.startsWith("postava")) return "postava";
  if (n.includes("kegel")) return "kegel";
  return null;
}

export function findBase(key) {
  const saved = readConfig().base?.[key];
  const f = PROJECTS[key].folder;
  const roots = WIN ? [`${SHARE.letter}\\`, `\\\\${SHARE.host}\\${SHARE.name}`] : [`/Volumes/${SHARE.name}`];
  if (MAC) {
    try { for (const v of fs.readdirSync("/Volumes")) roots.push(path.join("/Volumes", v)); } catch { /* no volumes */ }
  }
  for (const c of [saved, ...new Set(roots.map((r) => path.join(r, f)))]) if (c && reachable(c)) return c;
  return null;
}

export function hardware() {
  const cpu = os.cpus();
  let gpus = [];
  if (WIN) {
    const r = run("powershell.exe", ["-NoProfile", "-Command", "(Get-CimInstance Win32_VideoController).Name"]);
    gpus = r.out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } else if (MAC) {
    const r = run("system_profiler", ["SPDisplaysDataType"]);
    gpus = [...r.out.matchAll(/Chipset Model: (.+)/g)].map((m) => m[1].trim());
  }
  return { os: `${process.platform} ${os.release()} ${process.arch}`, cpu: cpu[0]?.model?.trim() || "?", threads: cpu.length, ramGB: Math.round(os.totalmem() / 2 ** 30), gpus };
}

// First H.264 hardware encoder that really encodes on this machine (a listed encoder may still fail without its GPU).
export function hwEncoder() {
  const list = MAC ? ["h264_videotoolbox"] : ["h264_nvenc", "h264_amf", "h264_qsv"];
  for (const e of list) {
    const r = run("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=black:s=640x640:r=30:d=0.2", "-pix_fmt", "yuv420p", "-c:v", e, "-f", "null", "-"]);
    if (r.ok) return e;
  }
  return null;
}

// Presence only: the value of the key is never read or printed.
export function hasApiKey() {
  if ("OPENAI_API_KEY" in process.env) return true;
  if (WIN) return run("powershell.exe", ["-NoProfile", "-Command", "if ((Get-Item HKCU:\\Environment).Property -contains 'OPENAI_API_KEY') { exit 0 } else { exit 1 }"]).ok;
  return run("/bin/zsh", ["-ilc", '[ -n "${OPENAI_API_KEY+x}" ]']).ok;
}

export function codexState() {
  const v = runShim("codex", ["--version"]);
  if (!v.ok) return { installed: false, login: "none" };
  const s = runShim("codex", ["login", "status"]);
  const t = `${s.out} ${s.err}`;
  return { installed: true, version: v.out.split("\n").pop(), login: /chatgpt/i.test(t) ? "chatgpt" : /api key/i.test(t) ? "api-key" : "none" };
}

export function flag(args, name, def) {
  const i = args.indexOf(name);
  if (i < 0) return def;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
}
export function bool(args, name) {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
}
