// Several builds side by side under one set of assumptions; and the enemy's level follows the character's.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const PALE = fixture("affinity-lv95.xml"), ARMS = fixture("master-at-arms.xml"), s = {};
before(async () => { Object.assign(s, await start()); await s.api("load", { xml: ARMS, name: "arms" }); await s.api("save", { name: "arms" }); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: PALE, name: "pale" }); });
const near = (a, b, what = "") => assert.ok(Math.abs(a - b) <= Math.max(.01, Math.abs(b) * 1e-6), `${what} ${a} is not ${b}`), xml = async () => (await s.api("export")).xml, set = (o) => s.tool("studio_config", { set: o });
const placeholder = async (id) => +(await xml()).match(new RegExp(`<Placeholder[^>]*name="${id}"[^>]*>`))[0].match(/number="([^"]*)"/)[1];

test("a new level moves the enemy's level at once, as in PoB's window", async () => {
  await s.tool("studio_new", { class: "Warrior", level: 20 }); await set({ enemyIsBoss: "None" }); const low = await placeholder("enemyLevel");
  const st = await s.tool("studio_level", { level: 60 }), now = await placeholder("enemyLevel"); assert.ok(now > low, `${low} ${now}`);
  const kept = await xml(); await s.api("load", { xml: kept, name: "again" }); assert.equal(await placeholder("enemyLevel"), now); near((await s.tool("studio_state")).stats.TotalEHP, st.stats.TotalEHP);
  await s.tool("studio_undo");
});
test("each build under the assumptions of the open one, which stays as it is", async () => {
  await set({ enemyIsBoss: "None", multiplierRage: 10 });
  const was = await xml(), mine = await s.tool("studio_state"), r = await s.tool("studio_line_up", { builds: [{ saved: "arms" }, { xml: ARMS, name: "pasted" }] });
  assert.equal(await xml(), was); assert.equal((await s.tool("studio_state")).undo, mine.undo);
  assert.deepEqual(r.builds.map((b) => b.name), ["pale", "arms", "pasted"]); assert.equal(r.builds[0].open, true); near(r.builds[0].stats.CombinedDPS, mine.stats.CombinedDPS); assert.deepEqual(r.builds[0].config_changed, []);
  await s.api("load", { xml: ARMS, name: "arms" }); const own = await s.tool("studio_state"); const same = await set({ enemyIsBoss: "None", multiplierRage: 10 });
  assert.notEqual(own.stats.CombinedDPS, same.stats.CombinedDPS); near(r.builds[1].stats.CombinedDPS, same.stats.CombinedDPS, "DPS"); near(r.builds[1].stats.TotalEHP, same.stats.TotalEHP, "EHP"); near(r.builds[2].stats.CombinedDPS, same.stats.CombinedDPS);
  assert.ok(r.builds[1].config_changed.some((c) => c.id === "enemyIsBoss" && c.used === "None"));
  assert.ok(r.builds[1].best.dps >= r.builds[1].stats.CombinedDPS - .01); assert.equal(r.builds[1].level, 95); assert.ok(r.builds[1].best.skill && r.builds[1].main_skill);
});
test("only the enemy the same, or each its own", async () => {
  await s.api("load", { xml: ARMS, name: "arms" }); const own = (await s.tool("studio_state")).stats.CombinedDPS, foe = (await set({ enemyIsBoss: "None" })).stats.CombinedDPS;
  await s.api("load", { xml: PALE, name: "pale" }); await set({ enemyIsBoss: "None", multiplierRage: 0 });
  const line = async (config) => (await s.tool("studio_line_up", { builds: [{ saved: "arms" }], config })).builds[1];
  near((await line("own")).stats.CombinedDPS, own); near((await line("enemy")).stats.CombinedDPS, foe); assert.ok(Math.abs((await line("same")).stats.CombinedDPS - foe) > 1);
});
test("the enemy has one level, whatever the characters have", async () => {
  await s.api("load", { xml: ARMS, name: "arms" }); await s.tool("studio_level", { level: 40 }); await set({ enemyIsBoss: "None" }); await s.api("save", { name: "low" }); const own = await placeholder("enemyLevel");
  await s.api("load", { xml: PALE, name: "pale" }); await set({ enemyIsBoss: "None" }); const mine = await placeholder("enemyLevel"); assert.ok(mine > own);
  const [open, low] = (await s.tool("studio_line_up", { builds: [{ saved: "low" }] })).builds;
  assert.equal(low.level, 40); assert.ok(low.enemy_level > own); assert.equal(low.enemy_level, open.enemy_level);
});
test("a tab is a build too; one that cannot be read says so and the others still come", async () => {
  const { id } = await s.api("open_tab"); await s.post("/api/load?tab=" + id, { xml: ARMS, name: "in a tab" });
  const r = await s.tool("studio_line_up", { builds: [{ code: "nonsense", name: "bad" }, { tab: id }, { saved: "no such build" }, { tab: 99 }] });
  assert.deepEqual(r.builds.map((b) => [b.name, !!b.error]), [["pale", false], ["bad", true], ["in a tab", false], ["no such build", true], ["Tab 99", true]]); assert.match(r.builds[1].error, /not a Path of Building code/);
  await s.api("close_tab", { id });
});
test("too many, none, or nothing to open is refused", async () => {
  for (const a of [{ builds: [] }, { builds: Array(9).fill({ saved: "arms" }) }, { builds: [{}] }, { builds: [{ saved: "arms" }], config: "luck" }]) await assert.rejects(s.tool("studio_line_up", a));
});
