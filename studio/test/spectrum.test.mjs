// Grand Spectrum: each of up to three jewels gives its bonus once per Grand Spectrum worn, so they can only be judged together.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), s = {}; let r, was;
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(1, Math.abs(b) * 1e-4), `${a} is not ${b}`), xml = async () => (await s.api("export")).xml;
before(async () => { Object.assign(s, await start()); was = (await s.api("load", { xml: XML, name: "case" })).stats; const now = await xml(); r = await s.tool("studio_spectrum", { goal: "ehp" }); assert.equal(await xml(), now); });
after(async () => { await s.stop?.(); });
const mix = (...b) => r.sets.find((x) => x.jewels.map((j) => j.base).sort().join() === b.sort().join());

test("every mix of one to three is there once, in its best sockets, the sound ones first", () => {
  assert.equal(r.sets.length, 19); assert.equal(new Set(r.sets.map((x) => x.jewels.map((j) => j.base).sort().join())).size, 19); near(r.now.ehp, was.TotalEHP);
  for (const x of r.sets) { assert.equal(new Set(x.jewels.map((j) => j.slot)).size, x.jewels.length); assert.equal(x.by_skill.length, r.skills.length); }
  const sound = r.sets.filter((x) => !x.worse.length), rest = r.sets.slice(sound.length); assert.ok(rest.every((x) => x.worse.length)); for (const l of [sound, rest]) for (let i = 1; i < l.length; i++) assert.ok(l[i - 1].ehp >= l[i].ehp - .01);
});
test("three count nine times what one does", () => {
  const bonus = (x) => x.gives.find((g) => g.base === "Ruby").total; assert.equal(bonus(mix("Ruby")), 2); assert.equal(bonus(mix("Ruby", "Ruby")), 8); assert.equal(bonus(mix("Ruby", "Ruby", "Ruby")), 18); assert.equal(bonus(mix("Ruby", "Emerald", "Sapphire")), 6);
  assert.equal(mix("Sapphire", "Sapphire", "Sapphire").gives[0].total, 54);
});
test("worn, a mix has the numbers it was given, in one undo step", async () => {
  for (const x of [r.sets[0], mix("Ruby", "Emerald", "Sapphire"), mix("Sapphire", "Sapphire", "Sapphire")]) {
    const st = await s.tool("studio_equip_spectrum", { jewels: x.jewels }); near(st.stats.CombinedDPS, x.dps); near(st.stats.TotalEHP, x.ehp); near(st.stats.Life, x.life); near(st.stats.Spirit, x.spirit); assert.equal(st.items.filter((i) => i.name === "Grand Spectrum").length, x.jewels.length);
    // With some worn already, the same mixes come out
    if (x === r.sets[0]) { const again = await s.tool("studio_spectrum", { goal: "ehp" }); assert.equal(again.worn, x.jewels.length); assert.equal(again.sets.length, 19); }
    const back = await s.tool("studio_undo"); near(back.stats.CombinedDPS, was.CombinedDPS); assert.equal(back.items.filter((i) => i.name === "Grand Spectrum").length, 0);
  }
  await assert.rejects(s.tool("studio_equip_spectrum", { jewels: [{ slot: "Helmet", base: "Ruby" }] }), /jewel socket/); await assert.rejects(s.tool("studio_equip_spectrum", { jewels: [{ slot: "Jewel 2491", base: "Diamond" }] }), /Ruby, Emerald or Sapphire/); await assert.rejects(s.tool("studio_equip_spectrum", { jewels: [{ slot: "Jewel 2491", base: "Ruby" }, { slot: "Jewel 2491", base: "Ruby" }] }), /twice/);
});
test("what goes out is named: the jewel, its Rage and the affinities it carried", () => {
  const x = mix("Ruby", "Ruby", "Ruby"); assert.equal(x.replaces.length, 3); const pale = r.sets.find((q) => q.jewels.some((j) => j.slot === "Jewel 2491")); if (pale) assert.ok(pale.affinity_lost.length); for (const q of r.sets) if (q.jewels.some((j) => ["Jewel 19598", "Jewel 16878"].includes(j.slot))) assert.ok(q.rage_lost);
});
