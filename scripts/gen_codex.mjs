// Generates images with Codex through the person's ChatGPT subscription. No API key is used.
// node gen_codex.mjs <jobs.json> [--parallel 2]
// jobs.json: [{ "out": "images/01.png", "prompt": "...", "refs": ["ref.png"] }]   paths are relative to jobs.json
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { IN_CODEX, codexState, shim, flag } from "./lib.mjs";

const args = process.argv.slice(2);
const parallel = Math.max(1, Number(flag(args, "--parallel", 2)));
if (!args[0]) { console.error("usage: node gen_codex.mjs <jobs.json> [--parallel 2]"); process.exit(1); }
if (IN_CODEX) { console.error("Ты уже в Codex: генерируй прямо в этой сессии встроенным image_gen, см. rules/13_codex.md"); process.exit(3); }
const file = path.resolve(args[0]), dir = path.dirname(file);
const jobs = JSON.parse(fs.readFileSync(file, "utf8"));

const st = codexState();
if (!st.installed) { console.error("Codex не установлен: npm install -g @openai/codex, затем codex login"); process.exit(2); }
if (st.login !== "chatgpt") { console.error("Codex не вошёл через ChatGPT: человек сам выполняет codex login"); process.exit(2); }

// The key is removed from Codex's environment, so it can only use the subscription.
const env = { ...process.env };
delete env.OPENAI_API_KEY;
delete env.CODEX_API_KEY;
const store = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "generated_images");

function one(job) {
  return new Promise((done) => {
    const refs = (job.refs || []).map((r) => path.resolve(dir, r));
    const task = `Use your BUILT-IN image generation tool. Generate exactly ONE image, at most one retry if it fails. Do not call any API directly, do not run scripts, do not write files.${refs.length ? " The attached images are references." : ""} Portrait 9:16 composition unless the prompt says otherwise. When the image is generated, reply DONE.\n\nPrompt, verbatim:\n${job.prompt}`;
    const [c, a, o] = shim("codex", ["exec", ...refs.flatMap((r) => ["-i", r]), "--json", "--skip-git-repo-check", "-s", "read-only", "-C", dir, "-"]);
    const p = spawn(c, a, { ...o, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.setEncoding("utf8").on("data", (d) => (out += d));
    p.stderr.setEncoding("utf8").on("data", (d) => (err += d));
    const timer = setTimeout(() => p.kill(), 8 * 60e3);
    p.on("error", (e) => (err += e.message));
    p.stdin.end(task);
    p.on("close", () => {
      clearTimeout(timer);
      const id = out.match(/"thread_id":"([\w-]+)"/)?.[1];
      const d = id && path.join(store, id);
      const pics = d && fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /\.(png|webp|jpe?g)$/i.test(f)).map((f) => path.join(d, f)).sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs) : [];
      if (!pics.length) {
        const why = [...out.matchAll(/"(?:message|text)":"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).pop() || err.slice(-400);
        console.log(`ОШИБКА ${job.out}: ${why}`);
        return done(false);
      }
      let dst = path.resolve(dir, job.out);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      const { dir: dd, name, ext } = path.parse(dst);
      for (let n = 2; fs.existsSync(dst); n++) dst = path.join(dd, `${name}_v${n}${ext}`);   // never overwrite
      fs.copyFileSync(pics[0], dst);
      console.log(`готово: ${dst}`);
      done(true);
    });
  });
}

let next = 0, ok = 0;
await Promise.all(Array.from({ length: Math.min(parallel, jobs.length) }, async () => { while (next < jobs.length) if (await one(jobs[next++])) ok++; }));
console.log(`Codex: ${ok} из ${jobs.length}`);
process.exit(ok === jobs.length ? 0 : 1);
