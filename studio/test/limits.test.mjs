// What the game does not let you socket: a Lineage support twice, two supports of one category in a skill. And small finds.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), s = {}, INFERNAL_STEP = 1, SANDBLAST = 2, EVISCERATE = 4, ENGAGE = 5;
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
const state = () => s.tool("studio_state"), suggest = (args) => s.tool("studio_suggest_gems", args), xml = async () => (await s.api("export")).xml;
const at = (st, group, name) => st.groups[group - 1].gems.findIndex((g) => g.name === name) + 1;
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(1, Math.abs(b) * 1e-4), `${a} is not ${b}`);

test("a Lineage support over its number is refused, tried with allowed false, and an ordinary one is not", async () => {
  const was = await xml(), i = at(await state(), EVISCERATE, "Elemental Focus");
  await assert.rejects(s.tool("studio_gem", { group: EVISCERATE, index: i, add: "Zerphi's Infamy" }), /Zerphi's Infamy.*Sandblast/); assert.equal(await xml(), was);
  const t = await s.tool("studio_try_gem", { group: EVISCERATE, index: i, add: "Zerphi's Infamy" }); assert.equal(t.allowed, false); assert.equal(t.blocked[0].kind, "lineage_used"); assert.ok(t.after.CombinedDPS > 0);
  const j = at(await state(), ENGAGE, "Rapid Attacks II"), ok = await s.tool("studio_try_gem", { group: ENGAGE, index: j, add: "Elemental Armament II" }); assert.equal(ok.allowed, true); assert.deepEqual(ok.blocked, []);
  await s.tool("studio_gem", { group: ENGAGE, index: j, add: "Elemental Armament II" });
  // In place of itself it may stay
  assert.equal((await s.tool("studio_try_gem", { group: SANDBLAST, index: at(await state(), SANDBLAST, "Zerphi's Infamy"), add: "Zerphi's Infamy" })).allowed, true);
});
test("Solus Ipse: two more copies, in different skills, and none once it is off", async () => {
  await s.tool("studio_equip_item", { unique: "Solus Ipse", slot: "Helmet" }); const Z = "Zerphi's Infamy";
  const ids = async (group, name) => at(await state(), group, name);
  await s.tool("studio_gem", { group: EVISCERATE, index: await ids(EVISCERATE, "Elemental Focus"), add: Z });
  await assert.rejects(s.tool("studio_gem", { group: EVISCERATE, index: await ids(EVISCERATE, "Heightened Charges"), add: Z }), /already in this skill/);
  await s.tool("studio_gem", { group: INFERNAL_STEP, index: await ids(INFERNAL_STEP, "Close Combat II"), add: Z });
  await assert.rejects(s.tool("studio_gem", { group: ENGAGE, index: 2, add: Z }), /Zerphi's Infamy/); assert.deepEqual((await state()).gem_conflicts, []);
  const off = await s.tool("studio_remove_item", { slot: "Helmet" }), c = off.gem_conflicts.find((x) => x.name === Z);
  assert.deepEqual([c.kind, c.allowed, c.used_in.length], ["lineage_over", 1, 3]);
  const r = await suggest({ group: ENGAGE }); assert.ok(!r.results.some((x) => x.name === Z));
  // The extra copies go, and without the helmet none may come back
  for (const [g, was] of [[EVISCERATE, "Elemental Focus"], [INFERNAL_STEP, "Close Combat II"]]) {
    const index = await ids(g, Z); assert.ok(index > 0); await s.tool("studio_gem", { group: g, index, add: was });
    const t = await s.tool("studio_try_gem", { group: g, index, add: Z }); assert.equal(t.allowed, false); assert.equal(t.blocked[0].kind, "lineage_used");
    await assert.rejects(s.tool("studio_gem", { group: g, index, add: Z }), /Zerphi's Infamy.*Sandblast/);
  }
  assert.deepEqual((await state()).gem_conflicts, []);
  // On again, it may
  await s.tool("studio_equip_item", { unique: "Solus Ipse", slot: "Helmet" }); assert.equal((await s.tool("studio_try_gem", { group: EVISCERATE, index: await ids(EVISCERATE, "Elemental Focus"), add: Z })).allowed, true);
});
test("a build that comes with a Lineage support twice says so", async () => {
  assert.deepEqual((await state()).gem_conflicts, []);
  const gem = XML.match(/<Gem [^>]*nameSpec="Zerphi(?:'|&apos;)s Infamy"[^>]*?(?:\/>|>[\s\S]*?<\/Gem>)/)[0], x = XML.replace(/<Gem [^>]*nameSpec="Rage III"[^>]*?(?:\/>|>[\s\S]*?<\/Gem>)/, gem); assert.notEqual(x, XML);
  const c = (await s.tool("studio_load", { xml: x })).gem_conflicts; assert.deepEqual(c.map((q) => [q.kind, q.name, q.allowed, q.used_in.map((u) => u.skill).sort()]), [["lineage_over", "Zerphi's Infamy", 1, ["Engage", "Sandblast"]]]);
});
test("two supports of one category do not go into one skill, but one may take the other's place", async () => {
  const was = await xml(), i = at(await state(), INFERNAL_STEP, "Rageforged II"), other = at(await state(), INFERNAL_STEP, "Close Combat II");
  for (const args of [{ index: other }]) {
    const t = await s.tool("studio_try_gem", { group: INFERNAL_STEP, add: "Rageforged I", ...args }); assert.equal(t.allowed, false); assert.equal(t.blocked[0].kind, "same_category"); assert.match(t.blocked[0].text, /Rageforged II/);
    await assert.rejects(s.tool("studio_gem", { group: INFERNAL_STEP, add: "Rageforged I", ...args }), /Rageforged II/);
  }
  await s.tool("studio_gem", { group: INFERNAL_STEP, index: other, remove: true }); await assert.rejects(s.tool("studio_gem", { group: INFERNAL_STEP, add: "Rageforged I" }), /Rageforged II/); await s.tool("studio_undo"); assert.equal(await xml(), was);
  assert.equal((await s.tool("studio_try_gem", { group: INFERNAL_STEP, index: i, add: "Rageforged I" })).allowed, true);
  const st = await s.tool("studio_gem", { group: INFERNAL_STEP, index: i, add: "Rageforged I" }); assert.equal(st.groups[0].gems[i - 1].name, "Rageforged I");
});
test("a full skill says that the category is the reason, too", async () => {
  await assert.rejects(s.tool("studio_gem", { group: INFERNAL_STEP, add: "Rageforged I" }), /same category as Rageforged II.*5 supports/);
  await assert.rejects(s.tool("studio_gem", { group: INFERNAL_STEP, add: "Zerphi's Infamy" }), /already used in Sandblast.*5 supports/);
});
test("a passive is found by its number", async () => {
  const r = await s.tool("studio_find", { query: "31746" }); assert.equal(r.nodes[0].id, 31746); assert.match(r.nodes[0].stats, /Penetrat/i);
});
test("a plan names its passives", async () => {
  const p = await s.tool("studio_plan", { goal: "dps", points: 4, respec: 3, seconds: 4 }); assert.ok(p.add.length > 0);
  assert.deepEqual(p.add_nodes.map((n) => n.id), p.add); assert.deepEqual(p.remove_nodes.map((n) => n.id), p.remove);
  for (const n of [...p.add_nodes, ...p.remove_nodes]) assert.ok(n.name && typeof n.stats === "string", JSON.stringify(n)); assert.ok(p.add_nodes.some((n) => n.stats));
});
test("Hit and Run says it wants you to have moved", async () => {
  let seen = 0;
  for (const [i, g] of (await state()).groups.entries()) {
    const index = g.gems.findIndex((x) => x.support) + 1; if (!index) continue;
    const t = await s.tool("studio_try_gem", { group: i + 1, index, add: "Hit and Run" }).catch((e) => { assert.match(e.message, /cannot support/); }); if (!t) continue;
    seen++; assert.match(t.warnings.find((x) => x.kind === "usage_condition").text, /moved a certain distance/);
    const r = await suggest({ group: i + 1, replace: index }); for (const x of [...r.results, ...r.not_counted]) if (x.name === "Hit and Run") assert.ok(x.warnings.some((w) => w.kind === "usage_condition"));
    if (seen > 1) break;
  }
  assert.ok(seen > 0);
});
