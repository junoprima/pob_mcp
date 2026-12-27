import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import * as maker from "./make-release.mjs";
const { stage } = maker;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio setup ไทย "));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Just enough of a Path of Building folder for the scripts to recognise and copy
function fakePob(name, app, version = "9.9.9") {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, "Data"), { recursive: true });
  fs.writeFileSync(path.join(dir, "Launch.lua"), `APP_NAME = "${app}"\n`);
  fs.writeFileSync(path.join(dir, "lua51.dll"), "x");
  fs.writeFileSync(path.join(dir, "Data", "Gems.lua"), version);
  fs.writeFileSync(path.join(dir, "Settings.xml"), "secret");
  fs.writeFileSync(path.join(dir, "manifest.xml"), `<PoBVersion><Version branch="master" number="${version}"/></PoBVersion>`);
  return dir;
}
const poe2 = fakePob("PoB สอง (PoE2)", "Path of Building (PoE2)"), poe1 = fakePob("PoB one", "Path of Building");

function release(name) {
  const dir = path.join(tmp, name);
  stage(dir, { modules: false });
  return dir;
}
// `node` false: a computer without Node.js
function setup(dir, args = [], node = true) {
  const env = { ...process.env };
  delete env.POB_SOURCE;
  for (const k of Object.keys(env)) if (k.toUpperCase() === "PATH") delete env[k];
  const sys = path.join(process.env.SystemRoot, "System32");
  env.PATH = [sys, path.join(sys, "WindowsPowerShell", "v1.0"), ...(node ? [path.dirname(process.execPath)] : [])].join(";");
  const r = spawnSync("cmd.exe", ["/d", "/c", ".\\Install.cmd", ...args, ...(args.includes("-ShortcutDir") ? [] : ["-NoShortcut"]), "-NoStart", "-NoAsk"], { cwd: dir, env, encoding: "utf8", input: "" });
  return { code: r.status, out: r.stdout + r.stderr };
}
const read = (...p) => fs.readFileSync(path.join(...p), "utf8");

test("the release holds what a player needs and nothing about the computer it was made on", () => {
  const dir = release("content");
  for (const f of ["Install.cmd", "README.txt", "AGENTS.md", "CLAUDE.md", "scripts/setup.ps1", "scripts/sync-pob.ps1", "studio/pob-shim/HeadlessWrapper.lua", "poe2db/server.mjs", "vendor/pob-verdict/src/server.mjs", "vendor/pob-verdict/LICENSE", "report/make-report.mjs", "package.json"]) assert.ok(fs.existsSync(path.join(dir, f)), f);
  for (const f of fs.readdirSync(dir, { recursive: true })) {
    assert.doesNotMatch(f, /^(pob2|builds|reports|\.data|\.playwright-mcp)|\.test\.mjs$/);
    const file = path.join(dir, f);
    if (fs.statSync(file).isFile() && !f.startsWith("vendor")) assert.doesNotMatch(read(file), /Coding[\\/]+pob_mcp|D:\\+(Tools|Relax)|\/\/d\/|npm run studio|Users[\\/]Junior/, f);
  }
});

test("making a release never clears a folder in dist/, where a player may run the studio with builds in it", () => {
  const { dir, zip } = maker.place("PoE2-Studio-9.9.9-windows-x64");
  assert.ok(!path.relative("dist", dir).split(path.sep)[0].startsWith("PoE2"), dir);
  assert.equal(path.dirname(zip), path.resolve("dist"));
  assert.doesNotMatch(fs.readFileSync("scripts/make-release.mjs", "utf8"), /path\.join\(dist, name\)/);
});
test("setup copies PoB, points every agent at this folder and can run again", () => {
  const dir = release("โฟลเดอร์ (one) & two's"), root = dir.replaceAll("\\", "/");
  const first = setup(dir, ["-Pob", poe2]);
  assert.equal(first.code, 0, first.out);
  assert.equal(read(dir, "pob2/Data/Gems.lua"), "9.9.9");
  assert.ok(!fs.existsSync(path.join(dir, "pob2/Settings.xml")), "Settings.xml may hold login tokens");
  const mcp = JSON.parse(read(dir, ".mcp.json")).mcpServers;
  assert.deepEqual(Object.keys(mcp).sort(), ["pob", "poe2db", "studio"]);
  assert.equal(mcp.pob.args[0], `${root}/vendor/pob-verdict/src/server.mjs`);
  assert.equal(mcp.pob.env.POB_MCP_POB_DIR, `${root}/pob2`);
  assert.ok(read(dir, ".codex/config.toml").includes(`args = ["${root}/poe2db/server.mjs"]`));
  const deny = JSON.parse(read(dir, ".claude/settings.json")).permissions.deny;
  assert.ok(deny.includes("mcp__pob__pob_update"));
  assert.ok(deny.some((d) => d.includes("PoB สอง (PoE2)/**")), "agents must not write in the player's own PoB");

  fs.mkdirSync(path.join(dir, "builds"));
  fs.writeFileSync(path.join(dir, "builds/mine.xml"), "mine");
  fs.writeFileSync(path.join(dir, ".mcp.json"), '{"mcpServers":{"other":{}}}');
  const again = setup(dir);
  assert.equal(again.code, 0, "the PoB folder is remembered: " + again.out);
  assert.equal(read(dir, "builds/mine.xml"), "mine");
  assert.ok(JSON.parse(read(dir, ".mcp.json")).mcpServers.pob);
  assert.match(read(dir, ".mcp.json.bak"), /other/);
});

test("a folder moved after setup is pointed at its new place", () => {
  const dir = release("before");
  assert.equal(setup(dir, ["-Pob", poe2]).code, 0);
  const moved = path.join(tmp, "after");
  fs.renameSync(dir, moved);
  assert.equal(setup(moved).code, 0);
  assert.doesNotMatch(read(moved, ".mcp.json") + read(moved, ".codex/config.toml"), /before/);
});

test("without Node.js only the studio is connected", () => {
  const dir = release("no node");
  const r = setup(dir, ["-Pob", poe2], false);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(Object.keys(JSON.parse(read(dir, ".mcp.json")).mcpServers), ["studio"]);
  const toml = read(dir, ".codex/config.toml");
  assert.ok(toml.includes("[mcp_servers.studio]") && !toml.includes("server.mjs"));
});

test("the PoE1 version of PoB and other folders are refused, and nothing is copied", () => {
  const dir = release("wrong");
  for (const pob of [poe1, tmp, path.join(tmp, "nowhere")]) {
    const r = setup(dir, ["-Pob", pob]);
    assert.equal(r.code, 1);
    assert.ok(r.out.includes("ไม่พบ Path of Building ของ PoE2"), r.out);
    assert.ok(!fs.existsSync(path.join(dir, "pob2")) && !fs.existsSync(path.join(dir, ".mcp.json")));
  }
});

test("the shortcut opens studio.exe, also from a folder with a Thai name", () => {
  const dir = release("โปรแกรม"), desk = path.join(tmp, "เดสก์ท็อป"), exe = path.join(dir, "studio.exe");
  fs.mkdirSync(desk);
  fs.writeFileSync(exe, "x");
  const r = setup(dir, ["-Pob", poe2, "-ShortcutDir", desk]);
  assert.equal(r.code, 0, r.out);
  const ask = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $l=(New-Object -ComObject Shell.Application).NameSpace('${desk}').ParseName('PoE2 Studio.lnk').GetLink; $l.Path; $l.WorkingDirectory`;
  const link = spawnSync("powershell", ["-NoProfile", "-Command", ask], { encoding: "utf8" });
  assert.deepEqual(link.stdout.trim().split(/\r?\n/), [exe, dir], link.stderr + r.out);
});

test("a new PoB version is copied at the next start, from the remembered folder", () => {
  const dir = release("update"), pob = fakePob("PoB updating", "Path of Building (PoE2)", "1.0.0");
  assert.equal(setup(dir, ["-Pob", pob]).code, 0);
  fakePob("PoB updating", "Path of Building (PoE2)", "1.1.0");
  const env = { ...process.env };
  delete env.POB_SOURCE;
  const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(dir, "scripts/sync-pob.ps1"), "-IfChanged"], { env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(read(dir, "pob2/Data/Gems.lua"), "1.1.0");
});

test("opened inside the zip, Install.cmd says to extract first", () => {
  const dir = path.join(tmp, "alone");
  fs.mkdirSync(dir);
  fs.copyFileSync("scripts/release/Install.cmd", path.join(dir, "Install.cmd"));
  const r = setup(dir);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /Extract/);
});
