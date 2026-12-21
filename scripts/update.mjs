// Skill updates from GitHub. Local edits are never overwritten or deleted.
// node update.mjs check            what is new
// node update.mjs apply [--stash]  install it; --stash first puts local edits aside (git stash)
import fs from "node:fs";
import path from "node:path";
import { SKILL, run, bool } from "./lib.mjs";

const args = process.argv.slice(2);
const stash = bool(args, "--stash");
const cmd = args[0] || "check";
const git = (...a) => run("git", ["-C", SKILL, ...a], { timeout: 60000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
const die = (m, code = 1) => { console.log(m); process.exit(code); };
const version = () => { try { return fs.readFileSync(path.join(SKILL, "VERSION"), "utf8").trim(); } catch { return "?"; } };

if (!["check", "apply"].includes(cmd)) die("usage: node update.mjs check|apply [--stash]");
if (!fs.existsSync(path.join(SKILL, ".git"))) die("Скилл скачан не через git, обновить его нельзя. Поставь заново по README.md: https://github.com/4Risen4/appercut-skill");
if (!git("fetch", "--quiet", "origin", "main").ok) die("Не удалось проверить обновления: нет интернета или GitHub недоступен. Работаем на версии " + version());

const behind = Number(git("rev-list", "--count", "HEAD..origin/main").out);
const ahead = Number(git("rev-list", "--count", "origin/main..HEAD").out);
const edits = git("status", "--porcelain").out;
if (!behind) die(`Обновлений нет, стоит последняя версия ${version()}`, 0);

const next = git("show", "origin/main:VERSION").out || "?";
const news = git("diff", "HEAD..origin/main", "--", "CHANGELOG.md").out.split("\n").filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)).join("\n").trim();
console.log(`Есть обновление: ${version()} -> ${next}\n${news || git("log", "--format=- %s", "HEAD..origin/main").out}`);
if (cmd === "check") process.exit(0);

if (ahead) die("\nНЕ ОБНОВЛЕНО: на этом компьютере есть свои сохранённые правки скилла (коммиты), их нужно объединить вручную.");
if (edits && !stash) die(`\nНЕ ОБНОВЛЕНО: в скилле есть свои правки:\n${edits}\nСпроси человека: отложить их и обновить (--stash) или остаться на текущей версии.`);
if (edits && !git("stash", "push", "-u", "-m", "appercut: правки до обновления").ok) die("\nНЕ ОБНОВЛЕНО: не удалось отложить правки.");
const r = git("merge", "--ff-only", "--quiet", "origin/main");
if (!r.ok) die("\nНЕ ОБНОВЛЕНО: " + r.err);
console.log(`\nСкилл ОБНОВЛЁН до ${version()}. Перечитай SKILL.md и нужные rules.${edits ? " Свои правки отложены, посмотреть: git stash show -p" : ""}`);
