// Undying Hate and Heroic Tragedy: the number on the jewel cannot be computed, so what it may give, and what one gives once seen in game.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), s = {}; let found;
before(async () => { Object.assign(s, await start()); await s.api("load", { xml: XML, name: "case" }); const was = await xml(); found = await s.tool("studio_timeless", { goal: "dps" }); assert.equal(await xml(), was); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
const near = (a, b, by = 1e-4) => assert.ok(Math.abs(a - b) <= Math.max(1, Math.abs(b) * by), `${a} is not ${b}`), xml = async () => (await s.api("export")).xml;
const HATE = "Rarity: UNIQUE\nUndying Hate\nTimeless Jewel\nLimited to: 1 Historic\nRadius: Very Large\nImplicits: 0\nGlorifying the defilement of 1234 souls in tribute to Kurgal\nPassives in radius are Conquered by the Abyssals\nDesecration makes this item unstable\nHistoric";
const TRAGEDY = "Rarity: UNIQUE\nHeroic Tragedy\nTimeless Jewel\nLimited to: 1 Historic\nRadius: Very Large\nImplicits: 0\nRemembrancing 6790 songworthy deeds by the line of Vorana\nPassives in radius are Conquered by the Kalguur\nHistoric";
const place = (jewel, f = () => true) => found.sockets.find((x) => x.jewel === jewel && x.notables.length && f(x));

test("what each jewel can turn a notable into, and how likely", () => {
  const { abyss, kalguur } = found.pools; assert.equal(abyss.length, 29); assert.equal(kalguur.length, 37); assert.ok(!abyss.some((x) => x.name === "Buried Animosity"));
  for (const p of [abyss, kalguur]) near(p.reduce((a, x) => a + x.chance, 0) * 1e6, 1e8, 1e-3);
  assert.ok(kalguur.find((x) => x.name === "War Tactics").chance > kalguur.find((x) => x.name === "Kalguuran Forged").chance * 3.9);
});
test("each socket: the notables it takes, the chance of a gain, and the best to hope for", () => {
  assert.equal(found.sockets.length, 8); assert.equal(found.number_known, false);
  for (const x of found.sockets) {
    assert.ok(["Undying Hate", "Heroic Tragedy"].includes(x.jewel)); if (!x.notables.length) continue;
    assert.ok(x.chance >= 0 && x.chance <= 100); assert.ok(x.low.dps <= x.middle.dps && x.middle.dps <= x.high.dps); assert.ok(x.best.length > 0);
    if (["Jewel 16878", "Jewel 19598"].includes(x.slot)) assert.match(x.rage_lost.lines[0], /Rage/, x.jewel);
    for (let i = 1; i < x.best.length; i++) assert.ok(x.best[i - 1].dps_gain >= x.best[i].dps_gain); assert.ok(x.without.dps > 0);
  }
});
test("what was seen in game is measured, and is the same when worn", async () => {
  for (const [jewel, text] of [["Heroic Tragedy", TRAGEDY], ["Undying Hate", HATE]]) {
    const at = place(jewel), seen = at.notables.map((n, i) => ({ node: n.id, notable: at.best[i % 2].name })), was = await xml();
    const t = await s.tool("studio_try_timeless", { slot: at.slot, text, seen }); assert.equal(await xml(), was); assert.equal(t.unknown, 0); assert.ok(t.pool.length >= 29 && t.pool.includes(at.best[0].name)); assert.deepEqual(t.notables.filter((n) => n.becomes).map((n) => n.becomes).sort(), seen.map((x) => x.notable).sort());
    const st = await s.tool("studio_equip_timeless", { slot: at.slot, text, seen }); near(st.stats.CombinedDPS, t.after.CombinedDPS); near(st.stats.TotalEHP, t.after.TotalEHP); assert.equal(st.timeless.length, 1); assert.equal(st.timeless[0].jewel, jewel); assert.equal(st.timeless[0].unknown, 0);
    // It is kept in the saved build, and undo takes it away
    const saved = await xml(); await s.api("load", { xml: saved, name: "again" }); near((await s.tool("studio_state")).stats.CombinedDPS, t.after.CombinedDPS); await s.tool("studio_undo"); await s.tool("studio_undo"); assert.equal((await s.tool("studio_state")).timeless.length, 0);
    await s.api("load", { xml: XML, name: "case" });
  }
});
test("the estimate of a socket is near the numbers of the jewel itself", async () => {
  const at = place("Heroic Tragedy"), top = at.best[0], seen = at.notables.map((n) => ({ node: n.id, notable: top.name })), t = await s.tool("studio_try_timeless", { slot: at.slot, text: TRAGEDY, seen });
  near(t.after.CombinedDPS, at.without.dps * (1 + top.dps_gain / 100) ** at.counts, .03);
});
test("notables not yet named are counted as unknown, and wrong names are refused", async () => {
  const at = place("Heroic Tragedy", (x) => x.notables.length > 1) ?? place("Heroic Tragedy"), st = await s.tool("studio_equip_timeless", { slot: at.slot, text: TRAGEDY }); assert.equal(st.timeless[0].unknown, at.notables.length); assert.equal(st.timeless[0].leader, "Vorana"); assert.equal(st.timeless[0].number, 6790);
  // Later, without the text: the jewel now worn there
  const one = await s.tool("studio_equip_timeless", { slot: at.slot, seen: [{ node: at.notables[0].id, notable: "War Tactics" }] }); assert.equal(one.timeless[0].unknown, at.notables.length - 1);
  await assert.rejects(s.tool("studio_equip_timeless", { slot: at.slot, seen: [{ node: at.notables[0].id, notable: "Fast Rot" }] }), /Heroic Tragedy/);
  await assert.rejects(s.tool("studio_try_timeless", { slot: at.slot, text: TRAGEDY, seen: [{ node: 1, notable: "War Tactics" }] }), /circle/); await assert.rejects(s.tool("studio_try_timeless", { slot: at.slot, text: "Rarity: RARE\nX\nRuby\nImplicits: 0\n10% increased Fire Damage" }), /Undying Hate/);
});
