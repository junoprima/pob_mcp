// Versions of a unique, skill groups without a gem, and the name of a saved build.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), s = {}, NOW = "(150-200)% increased Armour, Evasion and Energy Shield", OLD = "(100-150)% increased Armour, Evasion and Energy Shield";
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
const state = () => s.tool("studio_state"), helmet = (st) => st.items.find((i) => i.slot === "Helmet");
const only = (lines) => { assert.deepEqual(lines.filter((l) => /increased Armour, Evasion/.test(l)), [NOW]); assert.deepEqual(lines.filter((l) => /Lineage Support Gem/.test(l)), ["You can Socket 2 additional copies of each Lineage Support Gem, in different Skills"]); };

test("Solus Ipse shows the lines of its current version only, tried, worn, and after a reload", async () => {
  const solus = { unique: "Solus Ipse", slot: "Helmet" }; only((await s.tool("studio_try_item", solus)).lines);
  const e = await s.tool("studio_equip_item", solus); only(helmet(e).lines); assert.equal(helmet(e).lines.length, 5);
  only(helmet(await s.api("load", { xml: (await s.api("export")).xml, name: "again" })).lines);
});
test("its defences count once: the same as an item that has the current line alone, and more than the old version", async () => {
  const text = (line) => `Rarity: UNIQUE\nSolus Ipse\nGrand Visage\nQuality: 20\nImplicits: 0\n{range:0.5}${line}\n{range:0.5}+(60-100) to maximum Mana\n25% increased Light Radius\nEquipment and Skill Gems have 25% increased Attribute Requirements\nYou can Socket 2 additional copies of each Lineage Support Gem, in different Skills`;
  const armour = async (a) => (await s.tool("studio_try_item", { ...a, slot: "Helmet" })).slots[0].after.Armour;
  const [real, now, old] = [await armour({ unique: "Solus Ipse" }), await armour({ text: text(NOW) }), await armour({ text: text(OLD) })];
  assert.equal(real, now); assert.ok(real > old, `${real} > ${old}`);
});
test("no gem of a skill group is without a name, Thorns included", async () => {
  await s.tool("studio_gem", { add: "Scavenged Plating" });
  const st = await state(); assert.ok(st.groups.some((g) => g.label === "Thorns"), "the test needs the Thorns group");
  for (const g of st.groups) for (const x of g.gems) assert.ok(x.name, g.label);
  assert.equal(st.groups.find((g) => g.label === "Thorns").gems[0].name, "Thorns");
});
test("saving under a new name gives the open build that name, keeps the plan and stays after undo", async () => {
  await s.tool("studio_level", { level: 94 }); await s.tool("studio_plan", { goal: "dps", points: 1, seconds: 1 });
  assert.equal((await s.tool("studio_save", { name: "new name" })).saved, "new name");
  const v = await s.view(); assert.equal(v.state.name, "new name"); assert.ok(v.plan); assert.equal((await state()).name, "new name");
  assert.equal((await s.tool("studio_undo")).name, "new name");
  // A name already used gets a number, and the page shows that one
  assert.equal((await s.tool("studio_save", { name: "new name" })).saved, "new name 2"); assert.equal((await state()).name, "new name 2");
});
test("undoing the load of a build brings the other one back with its own name", async () => {
  await s.tool("studio_load", { xml: XML, name: "second" }); await s.tool("studio_save", { name: "saved" }); assert.equal((await s.tool("studio_undo")).name, "case");
});
