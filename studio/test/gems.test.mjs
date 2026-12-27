import { test } from "node:test";
import assert from "node:assert/strict";
import { INFERNAL_STEP, SANDBLAST, near, s } from "./case.mjs";

// ---------- 9
const suggest = (group, more = {}) => s.tool("studio_suggest_gems", { group, ...more });
test("gems 9.1: a skill is measured by its own DPS, not the main skill's", async () => {
  for (const [group, dps] of [[INFERNAL_STEP, 589674.64], [4, 4727719.49], [SANDBLAST, 427300.79]]) {
    const r = await suggest(group);
    near(r.dps, dps, 1);
    for (const c of r.current) assert.ok(c.loses <= 0.01, `${c.name} ${c.loses}`);
  }
});
test("gems 9.2: a triggered skill gets results", async () => {
  const r = await suggest(3);
  near(r.dps, 188881.75, 1); assert.ok(r.results.length > 0 || r.note, "neither results nor a reason");
  assert.ok(r.results.length > 3); assert.ok(r.results[0].dps > r.dps);
});
test("gems 9.3: always two numbers, conditions met and not met, with their names", async () => {
  await s.tool("studio_remove_item", { slot: "Belt" }); await s.tool("studio_undo");
  const r = await suggest(3, { replace: 4 });
  for (const x of [...r.results, ...r.current]) { assert.equal(typeof x.met, "number", x.name); assert.equal(typeof x.unmet, "number", x.name); assert.ok(Array.isArray(x.conditions)); assert.ok(x.met >= x.unmet - 0.01, x.name); }
  const t = await s.tool("studio_try_gem", { group: 3, index: 4, add: "Exploit Weakness" });
  assert.ok(t.conditions.some((c) => /Fully Broken Armour/.test(c)));
  near(t.met / t.unmet, 1.4, 0.05);
  await s.tool("studio_config", { set: { conditionEnemyArmourBroken: false } });
  const off = await s.tool("studio_try_gem", { group: 3, index: 4, add: "Exploit Weakness" });
  near(off.after.CombinedDPS, off.unmet, 1); assert.ok(off.met > off.unmet * 1.3);
});
test("gems 9.6: a Lineage support another skill holds is marked", async () => {
  const t = await s.tool("studio_try_gem", { group: INFERNAL_STEP, index: 5, add: "Zerphi's Infamy" });
  assert.ok(t.warnings.some((w) => w.kind === "lineage_used" && /Sandblast/.test(w.text)));
  assert.ok(!(await suggest(SANDBLAST)).current.find((c) => c.name === "Zerphi's Infamy").warnings.some((w) => w.kind === "lineage_used"));
});
test("gems 9.7: attributes and Spirit are checked in every weapon set", async () => {
  // Two passives from Strength to Intelligence leave set 1 with 161 Strength, sets 2 and 3 with 153; a warcry at level 21 asks for 157
  const st = await s.tool("studio_state"), two = Object.keys(st.attributes).filter((id) => st.attributes[id] === "Strength" && !st.weapon_sets[id]).slice(0, 2).map(Number);
  await s.tool("studio_attribute", { nodes: two, attribute: "int" });
  for (const group of [6, 8]) await s.tool("studio_gem", { group, index: 1, level: 10 });
  const t = await s.tool("studio_try_gem", { group: 6, index: 1, level: 21 });
  assert.deepEqual(t.weapon_sets.map((w) => [w.set, w.missing.map((m) => m.what)]), [[1, []], [2, ["Str"]], [3, ["Str"]]]);
  for (const x of (await suggest(INFERNAL_STEP, { replace: 4 })).results) assert.equal(x.weapon_sets.length, 3);
});
test("gems 9.8: old and new side by side: average hit, burst, area, mana, EHP", async () => {
  const t = await s.tool("studio_try_gem", { group: SANDBLAST, index: 3, add: "Magnified Area II" });
  assert.equal(t.instead_of, "Expanse");
  for (const side of [t.before, t.after]) for (const k of ["AverageHit", "AverageBurstDamage", "AreaOfEffectRadiusMetres", "ManaCost", "TotalEHP"]) assert.equal(typeof side[k], "number", k);
  const done = await s.tool("studio_gem", { group: SANDBLAST, index: 3, add: "Magnified Area II" });
  near(done.stats.CombinedDPS, t.after.CombinedDPS, 1); near(done.stats.AreaOfEffectRadiusMetres, t.after.AreaOfEffectRadiusMetres);
  await assert.rejects(s.tool("studio_try_gem", { group: SANDBLAST, add: "Magnified Area II" }), /5 supports/);
});
test("gems: Exploit Weakness uses up the Fully Broken Armour it needs", async () => {
  const w = (await s.tool("studio_try_gem", { group: 3, index: 5, add: "Exploit Weakness" })).warnings;
  assert.ok(w.some((x) => x.kind === "needs" && /Fully Broken Armour/.test(x.text) && x.on === true));
  assert.ok(w.some((x) => x.kind === "consumes" && /Consume Enemy Fully Broken Armour/.test(x.text)));
  assert.ok(w.some((x) => x.kind === "conflict" && /uses up Fully Broken Armour/.test(x.text)));
  assert.ok(w.some((x) => x.kind === "conflict" && /Eroding Sands/.test(x.text)));
});

// ---------- 15
test("gems: what a level and quality are worth, the same as after doing it", async () => {
  const r = await s.tool("studio_gem_upgrades", { group: 3 });
  const level = r.results.find((x) => x.what === "level"), quality = r.results.find((x) => x.what === "quality");
  assert.equal(level.from, 23); assert.equal(level.to, 24); assert.ok(level.dps > r.stats.CombinedDPS); assert.equal(quality.to, 20);
  await s.tool("studio_main_skill", { group: 3 });
  near((await s.tool("studio_gem", { group: 3, index: level.index, level: 24 })).stats.CombinedDPS, level.dps, 1);
  await assert.rejects(s.tool("studio_gem_upgrades", { group: INFERNAL_STEP }), /cannot be raised/);
});
test("gems: a Lineage support says so in the build", async () => {
  const g = (await s.tool("studio_state")).groups[SANDBLAST - 1].gems;
  assert.deepEqual(g.filter((x) => x.lineage).map((x) => x.name), ["Zerphi's Infamy"]);
});
