// In the game one shield can serve several weapon sets. A code carries it in one of them, so the other set comes with an empty hand.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const FULL = fixture("affinity-lv95.xml"), s = {}, INFERNAL_STEP = 1, SLOT = "Weapon 2 Set 3";
const CODE = FULL.replace(/<Slot [^>]*name="Weapon 2 Set 3"[^>]*\/>/g, (m) => m.replace(/itemId="\d+"/, 'itemId="0"'));
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: CODE, name: "case" }); });
const fire = (v, set) => v.affinities.find((a) => a.lines.some((l) => /Hits Ignore/.test(l.text))).counts.find((c) => c.set === set).items;

test("the empty hand is named, with what another set holds there", async () => {
  assert.notEqual(CODE, FULL); const v = await s.tool("studio_state");
  assert.equal(v.empty_hands.length, 1); const [h] = v.empty_hands;
  assert.deepEqual([h.slot, h.weapon_set, h.same_as, h.name], [SLOT, 3, "Weapon 2", "Chernobog's Pillar"]); assert.equal(fire(v, 3), 6);
  assert.equal(v.items.find((i) => i.slot === "Weapon 2").name, "Chernobog's Pillar", "nothing is put on by itself");
});
test("the same item goes in there, and the numbers are those of the full build", async () => {
  const r = await s.tool("studio_equip_item", { slot: SLOT, same_as: "Weapon 2" });
  assert.equal(r.equipped, SLOT); assert.deepEqual(r.empty_hands, []); assert.equal(fire(r, 3), 7); assert.equal(fire(r, 1), 6);
  const one = await s.tool("studio_main_skill", { group: INFERNAL_STEP });
  await s.api("load", { xml: (await s.api("export")).xml, name: "again" }); assert.deepEqual((await s.tool("studio_state")).empty_hands, []);
  await s.api("load", { xml: FULL, name: "full" }); const full = await s.tool("studio_main_skill", { group: INFERNAL_STEP });
  assert.equal(one.stats.CombinedDPS, full.stats.CombinedDPS); assert.equal(one.stats.TotalEHP, full.stats.TotalEHP); assert.deepEqual(full.empty_hands, []);
});
test("undo takes it out again, and a wrong slot says so", async () => {
  await s.tool("studio_equip_item", { slot: SLOT, same_as: "Weapon 2" }); assert.equal((await s.tool("studio_undo")).empty_hands.length, 1);
  await assert.rejects(s.tool("studio_equip_item", { slot: SLOT, same_as: "Helmet" }), /does not fit/);
  await assert.rejects(s.tool("studio_equip_item", { slot: SLOT, same_as: SLOT }), /holds no item/);
});
test("a weapon slot of a set not held now can be tried, filled and emptied by its name", async () => {
  await s.tool("studio_main_skill", { group: INFERNAL_STEP }); // a skill of set 3
  const text = "Rarity: RARE\nTest Wall\nBlacksteel Tower Shield\nImplicits: 0\n+100 to maximum Life\n+30% to Fire Resistance";
  const t = await s.tool("studio_try_item", { slot: SLOT, text }), e = await s.tool("studio_equip_item", { slot: SLOT, text });
  assert.equal(e.equipped, SLOT); const row = t.slots.find((x) => x.slot === SLOT);
  assert.equal(row.after.CombinedDPS, e.stats.CombinedDPS); assert.equal(row.after.TotalEHP, e.stats.TotalEHP);
  assert.equal((await s.tool("studio_remove_item", { slot: SLOT })).empty_hands.length, 1);
  await assert.rejects(s.tool("studio_remove_item", { slot: "Weapon 9" }), /There is no slot Weapon 9/);
});
