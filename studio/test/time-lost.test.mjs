// Time-Lost jewels: what is in the circle of each socket, which mods pay there, where the jewels worn belong, and what one for sale is worth.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), s = {}, FOE = "Jewel 16878", EAGLE = "Jewel 19598", PALE = "Jewel 2491";
let tree, found; // the search of the untouched build, once
before(async () => { Object.assign(s, await start()); await s.api("load", { xml: XML, name: "case" }); tree = await s.api("tree"); const was = await xml(); found = await s.tool("studio_time_lost", { goal: "dps" }); assert.equal(await xml(), was); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(1, Math.abs(b) * 1e-4), `${a} is not ${b}`), xml = async () => (await s.api("export")).xml, state = () => s.tool("studio_state");
const RUBY = `Rarity: RARE\nSale\nTime-Lost Ruby\nRadius: Small\nImplicits: 0\nUpgrades Radius to Medium\nNotable Passive Skills in Radius also grant +1 to Maximum Rage\nNotable Passive Skills in Radius also grant 5% increased Critical Hit Chance`;

test("what lies in the circle of each socket", async () => {
  const r = found, st = await state(); assert.deepEqual(st.jewel_radii, r.sockets[0].radii.map((q) => q.radius));
  assert.deepEqual(r.sockets.map((x) => x.slot).sort(), ["Jewel 16878", "Jewel 19598", "Jewel 2491", "Jewel 24912"]);
  const at = new Map((tree.nodes ?? tree).map((n) => [n.id, n]));
  for (const x of r.sockets) {
    const c = at.get(x.node); assert.equal(x.x, c.x); assert.equal(x.y, c.y); assert.deepEqual(x.radii.map((q) => q.size), ["Small", "Medium", "Large"]);
    for (const q of x.radii) {
      const inside = st.nodes.map((id) => at.get(id)).filter((n) => n && !n.asc && n.id !== x.node && Math.hypot(n.x - c.x, n.y - c.y) <= q.radius && [undefined, 0, st.skill_weapon_set].includes(st.weapon_sets[n.id]));
      assert.equal(q.notable, inside.filter((n) => n.type === "Notable").length, x.slot + q.size); assert.equal(q.small, inside.filter((n) => n.type === "Normal" && !st.attributes[n.id]).length, x.slot + q.size);
      assert.deepEqual([...q.names].sort(), inside.filter((n) => n.type === "Notable").map((n) => n.name).sort());
    }
  }
  assert.equal(r.sockets.find((x) => x.slot === FOE).time_lost, true); assert.equal(r.sockets.find((x) => x.slot === PALE).time_lost, false);
});
test("a jewel tried in a socket has the numbers it has when worn", async () => {
  for (const slot of [FOE, EAGLE, PALE]) {
    const t = (await s.tool("studio_try_item", { text: RUBY, slot })).slots[0].after, st = await s.tool("studio_equip_item", { text: RUBY, slot }); near(st.stats.CombinedDPS, t.CombinedDPS); near(st.stats.TotalEHP, t.TotalEHP); await s.tool("studio_undo");
  }
});
test("the best mods for each socket and base, as a jewel to look for", async () => {
  const r = found; assert.ok(r.mods.length > 10); assert.ok(r.mods[0].dps_each > 0); for (let i = 1; i < r.mods.length; i++) assert.ok(r.mods[i - 1].dps_each >= r.mods[i].dps_each - .01);
  for (const slot of r.sockets.map((x) => x.slot)) assert.deepEqual(r.targets.filter((t) => t.slot === slot).map((t) => t.base).sort(), ["Time-Lost Diamond", "Time-Lost Emerald", "Time-Lost Ruby", "Time-Lost Sapphire"]);
  const t = r.targets.find((x) => x.slot === EAGLE && x.base === "Time-Lost Ruby"), st = await s.tool("studio_equip_item", { text: t.text, slot: EAGLE }); near(st.stats.CombinedDPS, t.dps); near(st.stats.TotalEHP, t.ehp); assert.ok(t.mods.length <= 4); await s.tool("studio_undo");
  // Better than the same jewel with one of the best single mods only
  const blank = r.sockets.find((x) => x.slot === EAGLE).empty; assert.ok(t.dps > blank.dps);
  for (const m of r.mods.filter((m) => m.bases.includes("Ruby")).slice(0, 3)) { const one = (await s.tool("studio_try_item", { text: `Rarity: RARE\nOne\nTime-Lost Ruby\nRadius: Small\nImplicits: 0\n${m.text.split(" / ").join("\n")}`, slot: EAGLE })).slots[0].after; assert.ok(t.dps >= one.CombinedDPS - 1, m.text); }
});
test("jewels in the wrong sockets are sent to the right ones", async () => {
  const good = await state(), r0 = found, top = r0.arrange ? r0.arrange.dps : r0.now.dps; assert.ok(top >= good.stats.CombinedDPS - 1);
  const mixed = await s.tool("studio_move_jewels", { moves: [{ slot: FOE, from: PALE }, { slot: PALE, from: FOE }] }); const name = (st, slot) => st.items.find((i) => i.slot === slot).name; assert.equal(name(mixed, FOE), name(good, PALE)); assert.equal(name(mixed, PALE), name(good, FOE));
  const was = await xml(), r = await s.tool("studio_time_lost", { goal: "dps" }); assert.equal(await xml(), was);
  { assert.ok(mixed.stats.CombinedDPS < top - 1); assert.ok(r.arrange); near(r.arrange.dps, top); const st = await s.tool("studio_move_jewels", { moves: r.arrange.moves }); near(st.stats.CombinedDPS, top); near(st.stats.TotalEHP, r.arrange.ehp); }
  await assert.rejects(s.tool("studio_move_jewels", { moves: [{ slot: FOE, from: "Helmet" }] }), /jewel socket/); await assert.rejects(s.tool("studio_move_jewels", { moves: [{ slot: FOE, from: PALE }] }), /both ways/);
});
test("a jewel for sale: what it is worth in each socket, line by line", async () => {
  const r = await s.tool("studio_time_lost", { text: RUBY, goal: "dps" }); assert.equal(r.rated.slots.length, 4);
  for (let i = 1; i < 4; i++) assert.ok(r.rated.slots[i - 1].dps >= r.rated.slots[i].dps - .01);
  const tried = (await s.tool("studio_try_item", { text: RUBY })).slots; for (const x of r.rated.slots) near(tried.find((t) => t.slot === x.slot).after.CombinedDPS, x.dps);
  assert.equal(r.rated.lines.length, 2); assert.ok(r.rated.lines.some((l) => l.dps_gain > 0)); assert.ok(r.rated.slots[0].of_best > 0 && r.rated.slots[0].of_best <= 110);
  await assert.rejects(s.tool("studio_time_lost", { text: "Rarity: RARE\nX\nRuby\nImplicits: 0\n10% increased Fire Damage" }), /Time-Lost/);
});
test("sockets not taken yet: how far, and what is in reach", async () => {
  const r = found, st = await state(); assert.ok(r.nearby.length > 0);
  for (const n of r.nearby) { assert.ok(!st.nodes.includes(n.node)); assert.ok(n.points > 0); const t = await s.api("try", { add: [n.node] }); assert.equal(t.added.length, n.points); assert.equal(n.radii.length, 3); }
});
