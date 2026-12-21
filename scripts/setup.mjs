// Checks this computer and updates the skill. Installs nothing and changes no system settings.
// usage: node setup.mjs [--no-update]
import path from "node:path";
import { IN_CODEX, SKILL, HOME, SHARE, WIN, MAC, PROJECTS, run, runShim, readConfig, saveConfig, findBase, hardware, hwEncoder, hasApiKey, codexState, bool } from "./lib.mjs";

const args = process.argv.slice(2);
const lines = [], todo = [];
const row = (ok, name, text) => lines.push(`${ok ? "OK  " : "НЕТ "} ${name}: ${text}`);

// 1. skill update (update.mjs never overwrites local edits)
if (!bool(args, "--no-update")) {
  const u = run(process.execPath, [path.join(SKILL, "scripts", "update.mjs"), "apply"], { timeout: 90000 });
  lines.push("Скилл: " + (u.out || "обновления не проверены"), "");
}

// 2. hardware and tools
lines.push(`     Программа: ${IN_CODEX ? "Codex, прочитай rules/13_codex.md" : "не Codex"}`);
const hw = hardware();
lines.push(`     Компьютер: ${hw.os}, ${hw.cpu}, потоков ${hw.threads}, память ${hw.ramGB} ГБ, видео: ${hw.gpus.join(" + ") || "?"}`);

const node = Number(process.versions.node.split(".")[0]);
row(node >= 22, "Node.js", process.version);
if (node < 22) todo.push("Node.js 22+: " + (WIN ? "winget install OpenJS.NodeJS.LTS" : "brew install node"));

const ff = run("ffmpeg", ["-version"]).ok && run("ffprobe", ["-version"]).ok;
row(ff, "ffmpeg", ff ? "есть" : "не установлен");
if (!ff) todo.push("ffmpeg: " + (WIN ? "winget install Gyan.FFmpeg" : "brew install ffmpeg"));

const enc = ff ? hwEncoder() : null;
row(!!enc, "Кодирование на видеокарте", enc || "нет, будет на процессоре");

const hf = runShim("npx", ["--yes", "hyperframes", "--version"], { timeout: 120000 });
row(hf.ok, "HyperFrames", hf.ok ? hf.out.split("\n").pop() : "не запускается");
if (!hf.ok) todo.push("HyperFrames: npx --yes hyperframes doctor");

const venv = path.join(HOME, "venv", WIN ? "Scripts/python.exe" : "bin/python");
const py = [[venv, []], ["python3", []], ["python", []], ["py", ["-3"]]].map(([c, a]) => [c, a, run(c, [...a, "-c", "import faster_whisper"])]).find((x) => x[2].ok);
row(!!py, "Python + faster-whisper (нарезка)", py ? py[0] : "не найдено");
if (!py) todo.push("Нарезка: Python 3 (" + (WIN ? "winget install Python.Python.3.12" : "brew install python") + "), затем окружение ~/.appercut/venv с faster-whisper и numpy");

// 3. visual base on the network drive
const base = {};
for (const k of Object.keys(PROJECTS)) {
  base[k] = findBase(k);
  row(!!base[k], `База ${PROJECTS[k].title}`, base[k] || "диск не найден");
}
if (!base.postava || !base.kegel) {
  todo.push(`Сетевой диск (нужна сеть офиса или VPN): ` + (WIN
    ? `net use ${SHARE.letter} \\\\${SHARE.host}\\${SHARE.name} /persistent:yes`
    : `open "smb://${SHARE.host}/${SHARE.name}"`) + " ; логин и пароль человек вводит сам");
}

// 4. image generation
const cx = IN_CODEX ? null : codexState();
if (IN_CODEX) row(true, "Генерация по подписке", "ты уже в Codex, встроенный image_gen прямо в этой сессии");
else row(cx.login === "chatgpt", "Codex (генерация по подписке)", !cx.installed ? "не установлен" : cx.login === "chatgpt" ? `вход через ChatGPT, ${cx.version}` : cx.login === "api-key" ? "вошёл по API-ключу, нужен вход через ChatGPT" : "не выполнен вход");
const key = hasApiKey();
row(key, "OpenAI API", key ? "ключ есть в среде" : "у тебя нет API");

// 5. render profile
const cfg = readConfig();
const sig = `${hw.cpu}|${hw.threads}|${hw.ramGB}|${hw.gpus.join("+")}`;
const tuned = cfg.render?.sig === sig;
row(tuned, "Настройка рендера", tuned ? `подобрана: ${cfg.render.flags.join(" ")}` : "ещё не подобрана, перед первым рендером запустить render.mjs bench");
saveConfig({ base: { ...cfg.base, ...Object.fromEntries(Object.entries(base).filter(([, v]) => v)) }, hw: { ...hw, encoder: enc, sig }, checkedAt: new Date().toISOString() });

console.log(lines.join("\n"));
console.log("     ElevenLabs: скрипт не видит, проверь инструменты elevenlabs в этой сессии");
if (IN_CODEX && (!base.postava || !base.kegel || !hw.gpus.length)) console.log("\nВНИМАНИЕ: похоже, скрипт запущен в песочнице Codex, она прячет диск, видеокарту и интернет. Запусти его ещё раз ВНЕ песочницы (запроси разрешение), прежде чем верить строкам НЕТ.");
if (todo.length) console.log("\nЧТО ПОСТАВИТЬ (спросив человека):\n- " + todo.join("\n- "));
if (MAC && !run("brew", ["--version"]).ok) console.log("- Homebrew не найден: https://brew.sh");
