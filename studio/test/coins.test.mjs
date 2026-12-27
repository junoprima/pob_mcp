// Prospero's Coins: two slots an Assassin gets from Prospero's Blade
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { start } from "./harness.mjs";

const BLADE = 1053, ONE = "Prospero's Coin 1", TWO = "Prospero's Coin 2"; let s;
before(async () => { s = await start(); await s.api("new", { class: "Shadow", ascendancy: "Assassin", level: 90 }); await s.api("equip_item", { slot: "Weapon 1", unique: "Heartbreaker" }).catch(() => {}); }); after(() => s.stop());
const coins = (st) => st.items.filter((i) => /Coin/.test(i.slot)).map((i) => [i.slot, i.name]);
const coin = "Item Class: Coins\nRarity: Magic\nProspero's Coin\n--------\n5% increased maximum Life\n+10% to all Elemental Resistances\n--------\nCorrupted";

test("the slots are there only with Prospero's Blade, and a coin tried without it says so", async () => {
  assert.deepEqual(coins(await s.api("state")), []); await assert.rejects(s.api("try_item", { text: coin }), /Prospero's Blade/);
  assert.deepEqual(coins(await s.api("change", { add: [BLADE] })).map(([slot]) => slot), [ONE, TWO]);
});
test("a coin copied in game counts in either slot and comes off again", async () => {
  const was = await s.api("state"), t = await s.api("try_item", { text: coin }); assert.deepEqual(t.slots.map((x) => x.slot).sort(), [ONE, TWO]);
  const on = await s.api("equip_item", { slot: TWO, text: coin }); assert.ok(on.stats.Life > was.stats.Life); assert.equal(on.stats.FireResist, was.stats.FireResist + 10);
  const kept = await s.api("load", { xml: (await s.api("export")).xml, name: "again" }); assert.deepEqual(kept.stats, on.stats); assert.equal(coins(kept).find(([slot]) => slot === TWO)[1], on.items.find((i) => i.slot === TWO).name);
  const gone = await s.api("change", { remove: [BLADE] }); assert.deepEqual(coins(gone), []); assert.equal(gone.stats.FireResist, was.stats.FireResist); await s.api("undo");
  assert.deepEqual((await s.api("remove_item", { slot: TWO })).stats, was.stats);
});
test("a coin made here is magic: one prefix and one suffix", async () => {
  const d = await s.tool("studio_edit_item", { slot: ONE, base: "Prospero's Coin" }); assert.deepEqual([d.rarity, d.prefixes.length, d.suffixes.length], ["MAGIC", 1, 1]);
  const top = (await s.tool("studio_item_options", { slot: ONE, text: d.text, kind: "suffix", goal: "ehp" })).results[0], e = await s.tool("studio_edit_item", { slot: ONE, text: d.text, mods: [top.id] }); assert.ok(e.after.TotalEHP > e.before.TotalEHP);
});
test("the best coins for the build are whole coins, measured as worn", async () => {
  const r = await s.tool("studio_uniques", { slot: ONE, goal: "ehp" }), [best, next] = r.results; assert.ok(r.results.length > 10); assert.ok(best.ehp >= next.ehp && best.ehp > r.ehp); assert.equal(best.mods.length, 2);
  const on = await s.api("equip_item", { slot: ONE, text: best.text }); assert.ok(Math.abs(on.stats.TotalEHP - best.ehp) < 1); await s.api("undo");
  // no better single suffix is left out
  const d = await s.tool("studio_edit_item", { slot: ONE, base: "Prospero's Coin" }), one = (await s.tool("studio_item_options", { slot: ONE, text: d.text, kind: "suffix", goal: "ehp" })).results[0]; assert.ok(best.ehp >= one.ehp);
  const some = await s.tool("studio_uniques", { slot: ONE, query: "movement speed" }); assert.ok(some.results.length > 0 && some.results.every((x) => /movement speed/i.test(x.mods.join())));
  // a mod without a number in PoB is named as such, not passed off as worth nothing
  const shade = (await s.tool("studio_uniques", { slot: ONE, query: "per Shade" })).results; assert.ok(shade.some((x) => x.not_counted.some((m) => /per Shade/.test(m)))); assert.ok(r.results.every((x) => x.not_counted.every((m) => x.mods.includes(m))));
});
