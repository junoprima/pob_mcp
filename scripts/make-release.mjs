// npm run release: builds dist/PoE2-Studio-<version>-windows-x64.zip, which needs only Path of Building on the player's computer.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const repo = path.join(import.meta.dirname, "..");
const PARTS = ["poe2db", "report", "vendor/pob-verdict", "studio/pob-shim", "studio/lua/LICENSE-pob-verdict", "scripts/find-pob.ps1", "scripts/pob-builds.ps1", "scripts/sync-pob.ps1", "scripts/setup.ps1", ".claude/commands", "AGENTS.md", "CLAUDE.md", "package.json", "package-lock.json"];
const read = (f) => fs.readFileSync(path.join(repo, f), "utf8");
// Every replacement must hit: a changed source file stops the release instead of shipping this computer's paths
function swap(text, pairs) {
  for (const [from, to] of pairs) {
    const next = text.replaceAll(from, to);
    if (next === text) throw new Error(`make-release: "${from}" is not there any more`);
    text = next;
  }
  return text;
}

/** The folder is put together away from dist/: a player may run the studio from there, with builds of their own in it. */
export const place = (name) => ({ dir: path.join(repo, "studio/target/package", name), zip: path.join(repo, "dist", `${name}.zip`) });

/** Everything of the release but studio.exe. `modules` false leaves out node_modules, for the tests. */
export function stage(dir, { modules = true } = {}) {
  const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
  // Only files git knows: nothing private or left over gets in
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...PARTS], { cwd: repo, encoding: "utf8" }).split("\0").filter((f) => f && !f.endsWith(".test.mjs"));
  for (const f of files) put(f, fs.readFileSync(path.join(repo, f)));

  const root = [["D:/Coding/pob_mcp", "{{ROOT}}"]];
  put("scripts/config/mcp.json", swap(read(".mcp.json"), root));
  put("scripts/config/codex.toml", swap(read(".codex/config.toml"), root));
  put("scripts/config/claude-settings.json", JSON.stringify({ permissions: { deny: ["mcp__pob__pob_update", "Edit({{POB}}/**)"] } }, null, 2) + "\n");
  put("AGENTS.md", swap(read("AGENTS.md").replace(/^- Write in `D:.*$/m, "- Write in the user's own PoB folder, named in `.data/pob-source.txt`. The engine runs on the copy in `pob2/`."), [["`npm run studio`", "PoE2 Studio (`studio.exe`)"]]));
  const { name, private: hidden, type, engines, dependencies } = JSON.parse(read("package.json"));
  put("package.json", JSON.stringify({ name, private: hidden, type, engines, dependencies }, null, 2) + "\n");
  put("Install.cmd", read("scripts/release/Install.cmd").replace(/\r?\n/g, "\r\n")); // cmd.exe misreads bare line feeds
  put("README.txt", read("scripts/release/README.txt").replace(/\r?\n/g, "\r\n"));
  if (modules) fs.cpSync(path.join(repo, "node_modules"), path.join(dir, "node_modules"), { recursive: true, filter: () => true }); // the filter keeps Node off its native copy, which crashes on folder names outside ASCII
}

/** The licences of the Rust libraries inside studio.exe. */
function notices(target) {
  const meta = JSON.parse(execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", target, "--manifest-path", "studio/Cargo.toml"], { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }));
  return meta.packages.filter((p) => p.name !== "studio").map((p) => {
    const dir = path.dirname(p.manifest_path);
    const texts = fs.readdirSync(dir).filter((f) => /^(licen[sc]e|copying|notice|unlicense)/i.test(f) && fs.statSync(path.join(dir, f)).isFile()).map((f) => fs.readFileSync(path.join(dir, f), "utf8").trim());
    return `${p.name} ${p.version} (${p.license ?? "see text"})\n${p.repository ?? ""}\n\n${texts.join("\n\n")}`;
  }).join(`\n\n${"=".repeat(78)}\n\n`);
}

function release() {
  const target = "x86_64-pc-windows-msvc", version = /^version = "(.+)"/m.exec(read("studio/Cargo.toml"))[1];
  const cargo = process.env.CARGO_HOME ?? path.join(process.env.USERPROFILE, ".cargo");
  // crt-static: runs without the Visual C++ runtime. The rest keeps this computer's folder names out of the exe
  const flags = ["-Ctarget-feature=+crt-static", `--remap-path-prefix=${cargo}=cargo`, `--remap-path-prefix=${path.resolve(repo)}=pob_mcp`];
  execFileSync("cargo", ["build", "--release", "--locked", "--target", target, "--manifest-path", "studio/Cargo.toml"], { cwd: repo, stdio: "inherit", env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f") } });
  execFileSync("cmd.exe", ["/d", "/c", "npm ls --omit=dev --all"], { cwd: repo, stdio: "ignore" }); // node_modules must match the lock file

  const name = `PoE2-Studio-${version}-windows-x64`, { dir, zip } = place(name);
  fs.rmSync(dir, { recursive: true, force: true });
  stage(dir);
  fs.copyFileSync(path.join(repo, "studio/target", target, "release/studio.exe"), path.join(dir, "studio.exe"));
  fs.writeFileSync(path.join(dir, "THIRD-PARTY.txt"), notices(target));
  fs.mkdirSync(path.dirname(zip), { recursive: true });
  fs.rmSync(zip, { force: true });
  execFileSync(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-a", "-c", "-f", zip, name], { cwd: path.dirname(dir), stdio: "inherit" });
  console.log(`dist/${name}.zip  ${(fs.statSync(zip).size / 1e6).toFixed(1)} MB`);
}

if (process.argv[1] === import.meta.filename) release();
