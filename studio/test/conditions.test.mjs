// What the numbers rest on: the conditions of a passive, Armour that the build breaks, Onslaught that an item gives.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), NOT_BROKEN = XML.replace(/\s*<Input boolean="true" name="conditionEnemyArmourBroken"\/>/, ""), s = {}, FLARE = 43584;
const NO_KILLS = XML.replace(/\s*<Input [^>]*name="(?:condition|multiplier)KilledRecently"[^>]*\/>/g, "");
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
const state = () => s.tool("studio_state"), xml = async () => (await s.api("export")).xml, near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(1, Math.abs(b) * 1e-4), `${a} is not ${b}`);
const flare = async () => (await s.tool("studio_find", { query: String(FLARE) })).nodes[0].conditions;
const shaky = (n) => n.conditions.some((c) => c.on && !c.sure);
// Everything that spends an Endurance Charge goes: Ancestral Cry and Infernal Cry
async function noSpender() {
  for (const name of ["Ancestral Cry", "Infernal Cry"]) await s.tool("studio_gem", { group: (await state()).groups.findIndex((g) => g.gems[0].name === name) + 1, enabled: false });
}

test("a passive names its condition, whether it counts now, and what in the build can meet it", async () => {
  const [c, ...more] = await flare(); assert.equal(more.length, 0);
  assert.match(c.text, /consumed.*Endurance Charge/); assert.equal(c.on, true); assert.equal(c.sure, true); assert.match(c.way, /Ancestral Cry|Infernal Cry/);
  await noSpender(); const [d] = await flare(); assert.deepEqual([d.on, d.sure, d.way], [true, false, undefined]);
  await s.tool("studio_config", { set: { useEnduranceCharges: false } }); assert.deepEqual((await flare()).map((x) => [x.on, x.sure]), [[false, false]]);
});
test("a passive without a condition has none, and what the gear itself gives is sure", async () => {
  const all = (await s.tool("studio_find", { query: "shield" })).nodes; assert.ok(all.some((n) => n.conditions.length === 0));
  const held = all.flatMap((n) => n.conditions).find((c) => /Using Shield/.test(c.text)); assert.ok(held); assert.equal(held.on, held.sure);
});
test("a plan shows the conditions, and with only_sure takes no passive that rests on an unsure one", async () => {
  await noSpender(); await s.tool("studio_main_skill", { group: 4 }); const was = await xml(), args = { goal: "dps", points: 12, seconds: 15 };
  const p = await s.tool("studio_plan", args); assert.ok(p.add.length > 0, p.note);
  for (const n of [...p.add_nodes, ...p.remove_nodes, ...p.steps]) assert.ok(Array.isArray(n.conditions), n.name);
  assert.deepEqual(p.uncertain, p.add_nodes.filter(shaky).map((n) => n.id)); assert.ok(p.uncertain.length > 0, `the test needs a plan with an unsure passive: ${JSON.stringify({ note: p.note, dps: [p.before.CombinedDPS, p.after.CombinedDPS], add: p.add_nodes.map((n) => [n.name, n.conditions]) })}`);
  const q = await s.tool("studio_plan", { ...args, only_sure: true }); assert.equal(q.only_sure, true); assert.ok(q.add.length > 0, q.note);
  assert.deepEqual(q.uncertain, []); assert.ok(!q.add_nodes.some(shaky)); assert.ok(q.left_out.length > 0 && q.left_out.every(shaky)); assert.ok(q.after.CombinedDPS > q.before.CombinedDPS);
  assert.equal(await xml(), was);
});
test("the boss is Rare or Unique without a doubt, what follows from another condition is as sure as that one, and being hit is not", async () => {
  const all = []; for (const query of ["Unique Enemies", "Burning", "Hit Recently"]) all.push(...(await s.tool("studio_find", { query })).nodes.flatMap((n) => n.conditions));
  const one = (re) => all.find((c) => re.test(c.text)); assert.deepEqual([one(/Rare Or Unique/).on, one(/Rare Or Unique/).sure], [true, true]); assert.deepEqual([one(/you: Been Hit Recently/).on, one(/you: Been Hit Recently/).sure], [true, false]);
  const burning = one(/the enemy: Burning/); assert.equal(burning.on, true); assert.equal(burning.sure, true);
});
test("a build that breaks Armour with Armour Broken not ticked says so when it is loaded", async () => {
  const armour = (x) => x.config_hints.filter((h) => h.kind === "armour_broken");
  assert.notEqual(NOT_BROKEN, XML); assert.deepEqual(armour(await state()), []);
  const st = await s.tool("studio_load", { xml: NOT_BROKEN }), [h] = armour(st); assert.equal(armour(st).length, 1);
  assert.equal(h.id, "conditionEnemyArmourBroken"); assert.equal(h.kind, "armour_broken"); assert.ok(h.ways.includes("Eroding Sands"), h.ways.join()); assert.ok(!h.ways.includes("Exploit Weakness")); assert.ok(h.used_up_by.includes("Exploit Weakness"));
  near(h.before.CombinedDPS, st.stats.CombinedDPS); assert.ok(h.after.CombinedDPS > h.before.CombinedDPS * 1.2);
  assert.deepEqual(armour(await state()).map((x) => x.id), [h.id]);
  const on = await s.tool("studio_config", { set: { conditionEnemyArmourBroken: true } }); near(on.stats.CombinedDPS, h.after.CombinedDPS); assert.deepEqual(armour(on), []);
});
test("a build that cannot break Armour is left alone", async () => {
  const st = await s.tool("studio_new", { class: "Warrior", level: 50 }); assert.deepEqual(st.config_hints, []);
});
test("The Fall of the Axe: the item says which option shows its Onslaught, and what it is worth then", async () => {
  const item = { unique: "The Fall of the Axe", slot: "Charm 1" };
  // This build's config counts kills: PoB then gives the Onslaught by itself, and there is nothing to tick
  const k = await s.tool("studio_try_item", item); assert.ok(k.slots[0].after.CombinedDPS > k.before.CombinedDPS); assert.deepEqual(k.slots[0].needs_config, []);
  assert.notEqual(NO_KILLS, XML); await s.api("load", { xml: NO_KILLS, name: "no kills" }); const was = await xml(), had = (await state()).stats;
  const t = await s.tool("studio_try_item", item), [n] = t.slots[0].needs_config; near(t.slots[0].after.CombinedDPS, t.before.CombinedDPS);
  assert.equal(n.id, "buffOnslaught"); assert.equal(n.on, false); assert.match(n.line, /Onslaught/); assert.equal(n.also, "conditionKilledRecently"); assert.equal(n.via, "Pragmatism"); assert.ok(n.after.CombinedDPS > t.before.CombinedDPS);
  assert.equal(await xml(), was); assert.deepEqual((await state()).stats, had);
  const e = await s.tool("studio_equip_item", item); assert.deepEqual(e.needs_config.map((x) => [x.id, x.on]), [["buffOnslaught", false]]); near(e.needs_config[0].after.CombinedDPS, n.after.CombinedDPS);
  const on = await s.tool("studio_config", { set: { buffOnslaught: true } }); near(on.stats.CombinedDPS, n.after.CombinedDPS);
  // Ticked, PoB counts it with or without the charm: say that, too
  assert.deepEqual((await s.tool("studio_try_item", item)).slots[0].needs_config.map((x) => [x.id, x.on]), [["buffOnslaught", true]]);
});
test("a bonus through Pragmatism alone counts as well, and a charm without one asks for nothing", async () => {
  const r = await s.tool("studio_uniques", { slot: "Charm 1", query: "Fall of the Axe" }); assert.equal(r.results[0].grants[0].config, "buffOnslaught");
  assert.deepEqual((await s.tool("studio_try_item", { text: "Rarity: NORMAL\nAmethyst Charm", slot: "Charm 1" })).slots[0].needs_config, []);
});
