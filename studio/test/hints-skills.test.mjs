// What makes the jewel numbers wrong (Rage below its maximum, leech not ticked), the numbers of every skill used, and jewels that bring Rage.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), s = {}, EAGLE = "Jewel 19598", FOE = "Jewel 16878", RAGE = "Gain 1 Rage on Melee Hit";
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(1, Math.abs(b) * 1e-4), `${a} is not ${b}`), xml = async () => (await s.api("export")).xml;
const hint = (r, kind) => r.config_hints.find((h) => h.kind === kind), set = (o) => s.tool("studio_config", { set: o });
const PLAIN = "Rarity: RARE\nPlain\nTime-Lost Ruby\nRadius: Small\nImplicits: 0\nNotable Passive Skills in Radius also grant 5% increased Critical Hit Chance";

test("Rage below the maximum of the build is told, with what filling it gives", async () => {
  assert.equal(hint(await s.tool("studio_state"), "rage_below_max"), undefined);
  const low = await set({ multiplierRage: 30 }), h = hint(low, "rage_below_max"); assert.equal(h.id, "multiplierRage"); assert.equal(h.value, 30); assert.equal(h.max, 54); assert.ok(h.suggest > h.max); assert.ok(h.ways.length);
  const full = await set({ multiplierRage: h.suggest }); assert.equal(hint(full, "rage_below_max"), undefined); assert.ok(full.stats.CombinedDPS > low.stats.CombinedDPS * 1.2);
  // Exactly the maximum: the numbers are right, but a jewel that raises it still gives nothing
  const at = hint(await set({ multiplierRage: 54 }), "rage_below_max"); assert.equal(at.value, 54);
  await s.tool("studio_undo"); await s.tool("studio_undo");
  const r = await s.tool("studio_time_lost", { goal: "dps" }), was = hint(r, "rage_below_max"); near(was.before.CombinedDPS, low.stats.CombinedDPS); near(was.after.CombinedDPS, full.stats.CombinedDPS);
  const p = await s.tool("studio_plan", { goal: "dps", points: 1, seconds: 1 }); assert.ok(hint(p, "rage_below_max"));
});
test("leech without the option: the one PoB waits for is named", async () => {
  const off = await set({ conditionLeeching: false }), h = hint(off, "leeching"); assert.equal(h.id, "conditionLeechingLife"); assert.ok(h.ways.length);
  const r = await s.tool("studio_affinity", {}), told = hint(r, "leeching"); assert.ok(told.after.CombinedDPS > told.before.CombinedDPS);
  const on = await set({ conditionLeechingLife: true }); assert.equal(hint(on, "leeching"), undefined); near(on.stats.CombinedDPS, told.after.CombinedDPS);
  // Ticking Leeching alone leaves "while Leeching Life" out
  await s.api("load", { xml: XML, name: "case" }); assert.equal(hint(await s.tool("studio_state"), "leeching").id, "conditionLeechingLife");
});
test("Time-Lost and Pale give the numbers of every skill used", async () => {
  const st = await s.tool("studio_state"), r = await s.tool("studio_time_lost", { goal: "dps" }), was = await xml();
  assert.deepEqual(r.skills.map((x) => x.skill), ["Infernal Step", "Sandblast", "Sand of the Dunes", "Eviscerate", "Engage"]); assert.deepEqual(r.skills.filter((x) => x.ranked).map((x) => x.group), [st.main_skill]);
  const t = r.targets.find((x) => x.slot === EAGLE); assert.equal(t.by_skill.length, 5); near(t.by_skill[0].dps, t.dps);
  await s.tool("studio_equip_item", { text: t.text, slot: EAGLE });
  for (const g of [2, 4]) near((await s.tool("studio_main_skill", { group: g })).stats.CombinedDPS, t.by_skill.find((x) => x.group === g).dps);
  await s.api("load", { xml: XML, name: "case" }); const a = await s.tool("studio_affinity", {}); assert.equal(a.best.by_skill.length, 5); near(a.best.by_skill[0].dps, a.best.dps); assert.equal(await xml(), was);
});
test("ranked by the skills chosen, each counting the same", async () => {
  const one = await s.tool("studio_affinity", { skills: [4] }), two = await s.tool("studio_affinity", { skills: [1, 4] });
  assert.deepEqual(two.skills.filter((x) => x.ranked).map((x) => x.group), [1, 4]);
  const dps = (r, g) => r.best.by_skill.find((x) => x.group === g).dps; near(one.best.dps, dps(one, 4)); near(two.best.dps, Math.sqrt(dps(two, 1) * dps(two, 4))); near(two.now.dps, Math.sqrt(two.skills[0].dps * two.skills[3].dps));
  assert.ok(two.best.dps >= Math.sqrt(dps(one, 1) * dps(one, 4)) * .9999);
  await assert.rejects(s.tool("studio_affinity", { skills: [6] }), /no damage/); await assert.rejects(s.tool("studio_time_lost", { skills: [99] }), /no skill group/);
});
test("a jewel that brings Rage is not taken out without a word", async () => {
  const worn = (await s.tool("studio_state")).items.filter((i) => /^Jewel/.test(i.slot) && i.lines.some((l) => l.includes(RAGE))).map((i) => i.slot); assert.ok(worn.includes(EAGLE) && worn.includes(FOE));
  const r = await s.tool("studio_time_lost", { goal: "dps", text: PLAIN }), slot = worn[0];
  for (const t of [...r.targets.filter((x) => x.slot === slot), r.rated.slots.find((x) => x.slot === slot)]) { const has = t.text?.includes(RAGE); assert.equal(!!t.rage_lost, !has); if (!has) { assert.match(t.rage_lost.lines[0], /Rage/); assert.ok(Array.isArray(t.rage_lost.others)); } }
  assert.equal(r.targets.find((x) => !worn.includes(x.slot)).rage_lost, undefined);
  const tried = await s.tool("studio_try_item", { text: PLAIN, slot }); assert.ok(tried.slots[0].rage_lost);
});
