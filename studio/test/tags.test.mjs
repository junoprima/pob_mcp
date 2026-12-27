// Item lines from poe.ninja carry no mod tags; Pale Sovereign's Demand counts equipped items by them.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), s = {};
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
const close = (now, want, what) => assert.ok(Math.abs(now / want - 1) <= 0.01, `${what}: ${now}, expected ${want}`);
const skill = (group) => s.tool("studio_main_skill", { group });
const SANDBLAST = 2, INFERNAL_STEP = 1, EVISCERATE = 4;
const tagsOf = async (line) => { const x = (await s.api("export")).xml, l = x.split("\n").find((t) => t.replace(/\{[^}]*\}/g, "").trim() === line); assert.ok(l, line); return (l.match(/\{tags:([^}]*)\}/)?.[1] ?? "").split(",").filter(Boolean); };

test("the numbers once every item has its tags", async () => {
  let st = await skill(SANDBLAST); close(st.stats.AverageHit, 81189, "Sandblast"); close(st.stats.TotalEHP, 25329, "EHP set I");
  st = await skill(INFERNAL_STEP); close(st.stats.AverageHit, 300939, "Infernal Step"); close(st.stats.TotalEHP, 33599, "EHP set III");
  st = await skill(EVISCERATE); close(st.stats.CombinedDPS, 7.41e6, "Eviscerate");
});
test("hits ignore fire resistance: the enemy's makes no difference", async () => {
  const hit = async () => [(await skill(SANDBLAST)).stats.AverageHit, (await skill(INFERNAL_STEP)).stats.AverageHit];
  const was = await hit(); await s.tool("studio_config", { set: { enemyFireResist: 0 } }); assert.deepEqual(await hit(), was);
});
test("tags are those of the right mod, and the export keeps them", async () => {
  const chaos = await tagsOf("+13% to Chaos Resistance"), armour = await tagsOf("95% increased Armour"), all = await tagsOf("+18% to all Elemental Resistances");
  assert.ok(chaos.includes("chaos") && !chaos.includes("fire"), chaos.join()); assert.ok(armour.includes("armour") && !armour.includes("life"), armour.join());
  for (const t of ["fire", "cold", "lightning"]) assert.ok(all.includes(t), all.join());
  const once = (await s.api("export")).xml; await s.api("load", { xml: once, name: "again" }); assert.equal((await s.api("export")).xml.replace(/again/g, "case"), once);
});
test("tags a line has already stay, and enchants get none", async () => {
  const x = XML.replace("95% increased Armour", "{tags:life}95% increased Armour"); await s.api("load", { xml: x, name: "case" });
  assert.deepEqual(await tagsOf("95% increased Armour"), ["life"]); assert.deepEqual(await tagsOf("+115 to maximum Life").then((t) => t.includes("life")), true); assert.deepEqual(await tagsOf("+180 to maximum Life"), []);
});
test("a line no mod is known for is named", async () => {
  assert.deepEqual((await s.tool("studio_load", { xml: XML })).untagged_lines, []);
  const r = await s.tool("studio_load", { xml: XML.replace("Immune to Chill", "Immune to Rain on Tuesdays") });
  assert.deepEqual(r.untagged_lines.map((l) => [l.slot, l.line]), [["Boots", "Immune to Rain on Tuesdays"]]);
});
test("penetration is no longer worth anything to skills that ignore fire resistance", async () => {
  const r = await s.tool("studio_suggest_gems", { group: SANDBLAST }), names = r.results.map((x) => x.name);
  for (const n of ["Fire Penetration", "Elemental Penetration"]) assert.ok(!names.some((x) => x.startsWith(n)), names.join());
  await skill(SANDBLAST); const p = await s.tool("studio_plan", { goal: "dps", points: 6, respec: 5, seconds: 10 }); assert.ok(!p.add.includes(31746));
});
