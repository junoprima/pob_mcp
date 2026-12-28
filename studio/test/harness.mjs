// Starts a real studio with its own folder and port, on the PoB copy in pob2/. Nothing of the player's builds is touched.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const repo = path.join(import.meta.dirname, "../.."), target = path.join(repo, "studio/target/test");
export const fixture = (f) => fs.readFileSync(path.join(import.meta.dirname, "fixtures", f), "utf8");

export async function start() {
  // Its own target folder: the studio the player has open keeps the usual exe locked
  execFileSync("cargo", ["build", "--quiet", "--manifest-path", path.join(repo, "studio/Cargo.toml"), "--target-dir", target], { stdio: "inherit" });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "studio-test-"));
  fs.mkdirSync(path.join(home, "studio/pob-shim"), { recursive: true });
  for (const f of fs.readdirSync(path.join(repo, "studio/pob-shim"))) fs.copyFileSync(path.join(repo, "studio/pob-shim", f), path.join(home, "studio/pob-shim", f));
  fs.symlinkSync(path.join(repo, "pob2"), path.join(home, "pob2"), "junction");
  fs.copyFileSync(path.join(target, "debug/studio.exe"), path.join(home, "studio.exe"));
  const port = await new Promise((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
  let child, stopping = false;
  const launch = async () => {
    child = spawn(path.join(home, "studio.exe"), ["--no-open"], { env: { ...process.env, STUDIO_PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
    await new Promise((ok, bad) => { let out = ""; const see = (d) => { out += d; if (out.includes("(MCP:")) ok(); }; child.stdout.on("data", see); child.stderr.on("data", see); child.on("exit", () => bad(new Error("studio stopped: " + out))); });

    // A studio that dies in the middle of a test says how
    let said = ""; child.stderr.on("data", (d) => { said = (said + d).slice(-2000); });
    child.on("exit", (code, signal) => { if (!stopping) console.error(`studio died by itself: code ${code}, signal ${signal}\n${said}`); });
  };
  await launch();

  const url = `http://127.0.0.1:${port}`;
  const post = (p, body, headers = {}) => fetch(url + p, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const api = async (name, args = {}) => { const v = await (await post("/api/" + name, args)).json(); if (v.error) throw new Error(v.error); return v; };
  const mcp = async (method, params = {}) => (await (await post("/mcp", { jsonrpc: "2.0", id: 1, method, params })).json()).result;
  const tool = async (name, args = {}) => { const r = await mcp("tools/call", { name, arguments: args }); if (r.isError) throw new Error(r.content[0].text); return JSON.parse(r.content[0].text); };
  const view = async () => (await fetch(url + "/api/view")).json();
  const quit = async () => { stopping = true; const gone = new Promise((ok) => child.on("exit", ok)); child.kill(); await gone; };
  const restart = async () => { await quit(); stopping = false; await launch(); };
  const stop = async () => {
    await quit();
    fs.unlinkSync(path.join(home, "pob2")); // the link only, before anything is deleted recursively
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return { url, port, post, api, mcp, tool, view, restart, stop };
}
