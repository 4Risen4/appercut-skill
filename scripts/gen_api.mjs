// Generates images through the OpenAI Image API (paid). Without --approved it only shows the plan and the estimate.
// node gen_api.mjs <jobs.json> [--model gpt-image-2.6-flare] [--size 1088x1920] [--quality medium] [--approved]
// jobs.json: same format as gen_codex.mjs
import fs from "node:fs";
import path from "node:path";
import { flag, bool, readConfig, saveConfig, hasApiKey } from "./lib.mjs";

const args = process.argv.slice(2);
const model = flag(args, "--model", "gpt-image-2.6-flare");
const size = flag(args, "--size", "1088x1920");          // sides must be multiples of 16, so 1080 is not allowed
const quality = flag(args, "--quality", "medium");
const approved = bool(args, "--approved");
if (!args[0]) { console.error("usage: node gen_api.mjs <jobs.json> [--approved]"); process.exit(1); }
const file = path.resolve(args[0]), dir = path.dirname(file);
const jobs = JSON.parse(fs.readFileSync(file, "utf8"));

if (!hasApiKey()) { console.error("У тебя нет API: в среде нет OPENAI_API_KEY. Можно генерировать через Codex."); process.exit(2); }

const tag = `${model}|${size}|${quality}`;
const known = readConfig().apiCost?.[tag];
console.log(`Картинок: ${jobs.length}, модель ${model}, качество ${quality}, размер ${size}`);
console.log(known
  ? `Цена: ~$${known.toFixed(3)} за картинку (по прошлой генерации) x ${jobs.length} = ~$${(known * jobs.length).toFixed(2)}`
  : `Цена: OpenAI не публикует точную цену за картинку для этой модели. Ориентир $0.05-0.10 за штуку x ${jobs.length} = $${(0.05 * jobs.length).toFixed(2)}-${(0.1 * jobs.length).toFixed(2)}; точная сумма будет после первой картинки`);
if (!approved) { console.log("Ничего не сгенерировано: нужно согласие человека, затем запуск с --approved"); process.exit(0); }

const key = process.env.OPENAI_API_KEY;
if (!key) { console.error("Ключ сохранён в системе, но эта сессия его не видит. Перезапусти приложение Claude."); process.exit(2); }

const RATE = { imgIn: 8e-6, txtIn: 5e-6, out: 30e-6 };     // USD per token, developers.openai.com/api/docs/pricing, 2026-12
let total = 0, ok = 0, priced = 0;
for (const j of jobs) {
  try {
    let res;
    if (j.refs?.length) {
      const fd = new FormData();
      for (const [k, v] of Object.entries({ model, prompt: j.prompt, size, quality })) fd.append(k, v);
      for (const r of j.refs) {
        const p = path.resolve(dir, r), ext = path.extname(p).slice(1).toLowerCase().replace("jpg", "jpeg");
        fd.append("image[]", new Blob([fs.readFileSync(p)], { type: `image/${ext}` }), `ref.${ext}`);
      }
      res = await fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd });
    } else {
      res = await fetch("https://api.openai.com/v1/images/generations", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model, prompt: j.prompt, size, quality }) });
    }
    const d = await res.json();
    if (!res.ok) { console.log(`ОШИБКА ${j.out}: ${res.status} ${String(d.error?.message || "").replace(/sk-[\w*.-]+/g, "[ключ скрыт]")}`); if (res.status === 401 || res.status === 429) break; continue; }
    let dst = path.resolve(dir, j.out);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    const { dir: dd, name, ext } = path.parse(dst);
    for (let n = 2; fs.existsSync(dst); n++) dst = path.join(dd, `${name}_v${n}${ext}`);     // never overwrite
    fs.writeFileSync(dst, Buffer.from(d.data[0].b64_json, "base64"));
    ok++;
    const u = d.usage;
    if (u) {
      const i = u.input_tokens_details || {};
      total += (i.image_tokens || 0) * RATE.imgIn + (i.text_tokens ?? u.input_tokens ?? 0) * RATE.txtIn + (u.output_tokens || 0) * RATE.out;
      priced++;
    }
    console.log(`готово: ${dst}`);
  } catch (e) { console.log(`ОШИБКА ${j.out}: ${e.message}`); }
}
if (priced) saveConfig({ apiCost: { ...readConfig().apiCost, [tag]: total / priced } });
console.log(`API: ${ok} из ${jobs.length}, потрачено примерно $${total.toFixed(3)}`);
process.exit(ok === jobs.length ? 0 : 1);
