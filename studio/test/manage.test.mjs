// Saved builds put away, brought back and renamed; and the builds of the player's own PoB, only read
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fixture, start } from "./harness.mjs";

const theirs = fs.mkdtempSync(path.join(os.tmpdir(), "their-pob-"));
let s;
before(async () => {
  fs.rmdirSync(theirs); process.env.POB_MCP_BUILDS_DIR = theirs; s = await start();
  assert.deepEqual(await s.api("pob_builds"), { folder: null, builds: [] }, "PoB has saved nothing yet");
  // Its first save makes the folder while the studio is open
  fs.mkdirSync(theirs); fs.mkdirSync(path.join(theirs, "League")); fs.writeFileSync(path.join(theirs, "League/ตัวหลัก & co.xml"), fixture("master-at-arms.xml")); fs.writeFileSync(path.join(theirs, "note.txt"), "no build");
});
after(async () => { await s.stop(); fs.rmSync(theirs, { recursive: true, force: true }); });

test("a build taken off the list can be brought back, and never replaces another", async () => {
  await s.api("load", { xml: fixture("master-at-arms.xml"), name: "x" });
  await s.api("save", { name: "A" });
  const { removed } = await s.api("remove_build", { name: "A" });
  assert.deepEqual(await s.api("builds"), []);
  await s.api("save", { name: "A" });
  assert.equal((await s.api("restore_build", { removed })).name, "A 2");
  assert.deepEqual((await s.api("builds")).sort(), ["A", "A 2"]);
  assert.equal((await s.api("rename_build", { name: "A 2", to: "A" })).name, "A 2", "a name in use gets a number");
  assert.equal((await s.api("rename_build", { name: "A", to: "B/../C" })).name, "B..C");
  assert.equal((await s.api("state")).name, "B..C", "the open build goes by its new name");
  assert.deepEqual((await s.api("builds")).sort(), ["A 2", "B..C"]);
  for (const [call, args] of [["remove_build", { name: "../x" }], ["remove_build", { name: "none" }], ["restore_build", { removed: "../studio-session" }], ["rename_build", { name: "none", to: "y" }]]) await assert.rejects(s.api(call, args), `${call} ${JSON.stringify(args)}`);
});

test("agents get no tool that removes builds", async () => {
  const { tools } = await s.mcp("tools/list");
  assert.ok(!tools.some((t) => /remove_build|rename_build|restore_build/.test(t.name)));
  await assert.rejects(s.tool("studio_remove_build", { name: "A 2" }));
});

test("the builds of the player's PoB are listed and opened, and nothing there changes", async () => {
  const look = () => fs.readdirSync(theirs, { recursive: true }).sort().map((f) => [f, fs.statSync(path.join(theirs, f)).mtimeMs]), was = look();
  const { folder, builds } = await s.api("pob_builds");
  assert.equal(folder, theirs);
  assert.deepEqual(builds.map((b) => [b.name, b.level > 0, b.class]), [["League/ตัวหลัก & co", true, "Duelist"]]);
  const open = await s.api("open_pob_build", { name: builds[0].name });
  assert.equal(open.name, "ตัวหลัก & co"); assert.ok(open.stats.CombinedDPS > 0);
  await assert.rejects(s.api("open_pob_build", { name: "../secret" }));
  assert.deepEqual(look(), was);
});

test("every name a build is saved under opens it again", async () => {
  const { stats } = await s.api("load", { xml: fixture("master-at-arms.xml"), name: "x" });
  for (const name of ["x".repeat(80), "x".repeat(80), "a . .", "ชื่อไทย (2)"]) {
    const { saved } = await s.api("save", { name });
    await s.api("new", { class: "Witch" });
    const open = await s.api("open_saved", { name: saved });
    assert.deepEqual([open.name, open.stats], [saved, stats]);
    const { removed } = await s.api("remove_build", { name: saved });
    assert.equal((await s.api("restore_build", { removed })).name, saved);
  }
  await assert.rejects(s.api("open_saved", { name: "a:b" }));
});
