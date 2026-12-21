// Visual base on the network drive: list, look, copy. Never writes to the drive.
// node base.mjs folders <postava|kegel> [--refresh]
// node base.mjs list    <project> <folder or word>
// node base.mjs sheet   <project> <folder> --to <dir> [--page N]     contact sheet (30 per page) + names
// node base.mjs pick    <project> --to <dir> <rel path> [<rel path> ...]
import { execFile, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { IN_SANDBOX, SANDBOX_HELP, HOME, PROJECTS, findBase, projectKey, flag, bool, run } from "./lib.mjs";

// Network folders are listed in parallel; Node only allows 4 file calls at once unless this is set at start.
if (!process.env.UV_THREADPOOL_SIZE) {
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: "inherit", env: { ...process.env, UV_THREADPOOL_SIZE: "64" }, windowsHide: true });
  process.exit(r.status ?? 1);
}

const args = process.argv.slice(2);
const refresh = bool(args, "--refresh"), to = flag(args, "--to"), page = Number(flag(args, "--page", 1));
const [cmd, name, ...rest] = args;
const key = projectKey(name);
const die = (m) => { console.error(m); process.exit(1); };
if (!cmd || !key) die("usage: node base.mjs folders|list|sheet|pick <postava|kegel> ...");

const base = findBase(key);
if (!base && IN_SANDBOX) die(SANDBOX_HELP);
if (!base) die(`База ${PROJECTS[key].title} не найдена: диск не подключён. Запусти setup.mjs, там команда подключения.`);
const ROOT = path.join(base, "Visual_base");
const MEDIA = /\.(mp4|mov|webm|m4v|png|jpe?g|webp|gif)$/i, VIDEO = /\.(mp4|mov|webm|m4v|gif)$/i;
const SKIP = (n) => n.startsWith(".") || /archive|do not use|\(footage\)|\.aep$/i.test(n);   // archives and collected After Effects projects

async function walk(dir, rel = "") {
  const ents = await fs.promises.readdir(dir, { withFileTypes: true });
  const parts = await Promise.all(ents.filter((e) => !SKIP(e.name)).map((e) => {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) return walk(path.join(dir, e.name), r);
    return MEDIA.test(e.name) ? [r] : [];
  }));
  return parts.flat();
}

const IDX = path.join(HOME, `index_${key}.json`);
let idx = null;
try { idx = JSON.parse(fs.readFileSync(IDX, "utf8")); } catch { /* first run */ }
if (refresh || !idx || idx.root !== ROOT || Date.now() - idx.at > 12 * 3600e3) {
  const files = (await walk(ROOT)).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  idx = { root: ROOT, at: Date.now(), files };
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(IDX, JSON.stringify(idx));
}
const inFolder = (f) => idx.files.filter((x) => x.toLowerCase().startsWith(f.toLowerCase().replace(/\\/g, "/").replace(/\/$/, "") + "/"));

if (cmd === "folders") {
  const n = {};
  for (const f of idx.files) { const d = path.posix.dirname(f); n[d] = (n[d] || 0) + 1; }
  for (const [d, c] of Object.entries(n)) console.log(`${String(c).padStart(4)}  ${d}`);
  console.log(`Всего ${idx.files.length} файлов, список от ${new Date(idx.at).toLocaleString("ru")}`);
} else if (cmd === "list") {
  const q = rest.join(" ");
  const hit = inFolder(q);
  console.log((hit.length ? hit : idx.files.filter((f) => f.toLowerCase().includes(q.toLowerCase()))).join("\n") || "Ничего не найдено");
} else if (cmd === "sheet") {
  if (!to) die("нужен --to <папка>");
  const all = inFolder(rest.join(" "));
  const part = all.slice((page - 1) * 30, page * 30);
  if (!part.length) die("В папке нет файлов");
  const thumbs = path.join(HOME, "thumbs");
  fs.mkdirSync(thumbs, { recursive: true });
  const cell = "scale=200:300:force_original_aspect_ratio=decrease,pad=200:300:(ow-iw)/2:(oh-ih)/2:color=0x222222,setsar=1";
  const ff = (a) => new Promise((ok) => execFile("ffmpeg", ["-v", "error", "-y", ...a], { timeout: 45000, windowsHide: true }, (e) => ok(!e)));
  const thumb = async (rel) => {
    const src = path.join(ROOT, rel), out = path.join(thumbs, crypto.createHash("md5").update(src).digest("hex") + ".png");
    if (!fs.existsSync(out)) {
      const seek = VIDEO.test(rel) ? ["-ss", "1"] : [];
      const tail = ["-i", src, "-frames:v", "1", "-vf", cell, out];
      await ff([...seek, ...tail]);
      if (!fs.existsSync(out)) await ff(tail);                                   // clip shorter than 1 s
      if (!fs.existsSync(out)) await ff(["-f", "lavfi", "-i", "color=0x550000:s=200x300", "-frames:v", "1", out]);   // unreadable
    }
    return out;
  };
  const done = new Array(part.length);
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (next < part.length) { const i = next++; done[i] = await thumb(part[i]); } }));
  fs.mkdirSync(to, { recursive: true });
  const listFile = path.join(HOME, `sheet_${process.pid}.txt`);
  fs.writeFileSync(listFile, done.map((f) => `file '${f.replace(/\\/g, "/").replace(/'/g, "'\\''")}'\nduration 1`).join("\n"));
  const out = path.join(to, `sheet_${rest.join("_").replace(/[^\w-]+/g, "_")}_${page}.jpg`);
  const r = run("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", listFile, "-vf", `fps=1,tile=6x${Math.ceil(part.length / 6)}:padding=6:color=white`, "-frames:v", "1", "-q:v", "4", out], { timeout: 60000 });
  fs.rmSync(listFile, { force: true });
  if (!r.ok) die("Лист не собрался: " + r.err);
  console.log(`${out}\nСтраница ${page} из ${Math.ceil(all.length / 30)}. Ряд.место = файл:`);
  part.forEach((f, i) => console.log(`${Math.floor(i / 6) + 1}.${(i % 6) + 1} = ${f}`));
} else if (cmd === "pick") {
  if (!to || !rest.length) die("нужны --to <папка> и пути файлов");
  fs.mkdirSync(to, { recursive: true });
  let bad = 0;
  for (const rel of rest) {
    const src = path.resolve(ROOT, rel), dst = path.join(to, path.basename(rel));
    if (!src.startsWith(path.resolve(ROOT) + path.sep)) { console.log(`ПРОПУСК (вне базы): ${rel}`); bad++; continue; }
    if (fs.existsSync(dst)) { console.log(`уже есть: ${dst}`); continue; }
    try { fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL); console.log(`скопирован: ${dst}`); } catch (e) { console.log(`ОШИБКА ${rel}: ${e.code}`); bad++; }
  }
  process.exit(bad ? 1 : 0);
} else die("неизвестная команда " + cmd);
