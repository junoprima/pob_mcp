// Pale Sovereign's Demand: every affinity against the gear worn, what the next bonus is worth and what to change for it.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), s = {}, SLOT = "Jewel 2491";
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(1, Math.abs(b) * 1e-4), `${a} is not ${b}`), xml = async () => (await s.api("export")).xml, state = () => s.tool("studio_state");
const jewel = (names) => `Rarity: UNIQUE\nPale Sovereign's Demand\nDiamond\nImplicits: 0\n${names.map((n) => `Grants ${n}`).join("\n")}`, ring = (tag) => `Rarity: RARE\nPlain\nRuby Ring\nImplicits: 0\n${tag}+1 to Strength`;

test("all 97 affinities are measured with the gear worn, and the best three make one jewel", async () => {
  const was = await xml(), r = await s.tool("studio_affinity", { goal: "dps" }); assert.equal(await xml(), was);
  assert.equal(r.slot, SLOT); assert.equal(r.affinities.length, 97); assert.deepEqual(r.worn.map((a) => a.name).sort(), ["Greater Molten Affinity", "Lesser Agility Affinity", "Moderate Hunger Affinity"]);
  for (let i = 1; i < r.affinities.length; i++) assert.ok(r.affinities[i - 1].dps >= r.affinities[i].dps - .01);
  const st = await state(); near(r.now.dps, st.stats.CombinedDPS); const fire = r.affinities.find((a) => a.name === "Greater Molten Affinity"); assert.equal(fire.items, st.affinities.find((a) => a.tag === "fire").counts[st.skill_weapon_set - 1].items); assert.equal(fire.worn, true);
  for (const a of [r.affinities[0], fire]) near((await s.tool("studio_try_item", { text: jewel([a.name]), slot: SLOT })).slots[0].after.CombinedDPS, a.dps);
  // The best of all may cost life; the best that breaks nothing is given too
  assert.ok(r.best.worse.length > 0); assert.deepEqual(r.safe.worse, []); assert.ok(r.safe.dps >= r.now.dps - 1 && r.safe.dps <= r.best.dps); near((await s.tool("studio_try_item", { text: r.safe.text, slot: SLOT })).slots[0].after.CombinedDPS, r.safe.dps);
  assert.deepEqual(r.best.names.map((n) => n.split(" ")[0]).sort(), ["Greater", "Lesser", "Moderate"]); assert.ok(r.best.dps >= r.now.dps - 1);
  near((await s.tool("studio_equip_item", { text: r.best.text, slot: SLOT })).stats.CombinedDPS, r.best.dps);
});
test("the next bonus is worth what it gives once one more item has the tag", async () => {
  await s.tool("studio_equip_item", { slot: "Ring 1", text: ring("") });
  const w = (await s.tool("studio_affinity", {})).worn.find((a) => a.tag === "fire"), next = w.next[0]; assert.equal(next.needs, w.items + 1); assert.equal(next.short, 1); assert.equal(w.next.length, 7 - w.items);
  const st = await s.tool("studio_equip_item", { slot: "Ring 1", text: ring("{tags:fire}") }); near(st.stats.CombinedDPS, next.dps); near(st.stats.TotalEHP, next.ehp); assert.equal(st.affinities.find((a) => a.tag === "fire").counts[st.skill_weapon_set - 1].items, next.needs);
});
test("reach: what to change on which item, with numbers the build then has", async () => {
  await s.tool("studio_equip_item", { slot: "Ring 1", text: `Rarity: RARE\nPlain\nRuby Ring\nImplicits: 0\n+100 to maximum Life\n+30 to Dexterity\n+30 to Intelligence\n+20% to Cold Resistance` });
  const was = await xml(), r = await s.tool("studio_affinity", { reach: "Greater Molten Affinity", goal: "dps" }); assert.equal(await xml(), was);
  assert.equal(r.reach.name, "Greater Molten Affinity"); assert.ok(r.reach.changes.length > 0);
  for (let i = 1; i < r.reach.changes.length; i++) assert.ok(r.reach.changes[i - 1].dps >= r.reach.changes[i].dps - .01 || r.reach.changes[i - 1].worse.length < r.reach.changes[i].worse.length);
  const own = r.reach.changes.find((c) => c.slot === "Ring 1" && c.kind === "mod"); assert.ok(own); assert.match(own.add, /Fire/); assert.ok(r.reach.changes.some((c) => c.kind === "unique"));
  // Three suffixes are full, prefixes are not: a prefix needs nothing taken off, a suffix does
  assert.equal(own.affix === "Suffix", !!own.remove);
  for (const c of [own, r.reach.changes.find((x) => x.kind === "unique")]) {
    const st = await s.tool("studio_equip_item", c.kind === "unique" ? { slot: c.slot, unique: c.unique } : { slot: c.slot, text: c.text }); near(st.stats.CombinedDPS, c.dps); near(st.stats.TotalEHP, c.ehp); assert.equal(st.affinities.find((a) => a.tag === "fire").counts[st.skill_weapon_set - 1].items, r.reach.items + 1); await s.tool("studio_undo");
  }
  // Slots that already count are not offered
  const names = new Set(r.reach.changes.map((c) => c.slot)); for (const h of r.reach.have) assert.ok(!names.has(h.slot));
  await assert.rejects(s.tool("studio_affinity", { reach: "Greater Nonsense Affinity" }), /no affinity/);
  // Limb slots few characters have are no advice, nor is a weapon the main skill cannot use
  assert.ok(![...r.reach.lacking, ...r.reach.changes].some((x) => /^(Arm|Leg) /.test(x.slot))); assert.ok(r.reach.changes.every((c) => c.dps > 0));
  assert.deepEqual(r.reach.next.map((n) => n.needs), [7]); assert.ok(r.reach.next[0].dps > 0);
  await assert.rejects(s.tool("studio_affinity", { reach: "Moderate Hunger Affinity" }), /every bonus/);
});
test("two items short: the changes are measured together", async () => {
  for (const slot of ["Ring 1", "Ring 2"]) await s.tool("studio_equip_item", { slot, text: ring("") });
  const w = (await s.tool("studio_affinity", {})).worn.find((a) => a.tag === "fire"), aim = w.items + 2;
  const r = await s.tool("studio_affinity", { reach: w.name, items: aim }); assert.equal(r.reach.aim, aim); assert.equal(r.reach.together.changes.length, 2);
  let st; for (const c of r.reach.together.changes) st = await s.tool("studio_equip_item", c.kind === "unique" ? { slot: c.slot, unique: c.unique } : { slot: c.slot, text: c.text });
  near(st.stats.CombinedDPS, r.reach.together.dps); assert.equal(st.affinities.find((a) => a.tag === "fire").counts[st.skill_weapon_set - 1].items, aim);
});
test("without the jewel, it is measured in the socket named", async () => {
  await s.tool("studio_remove_item", { slot: SLOT }); await assert.rejects(s.tool("studio_affinity", { slot: "Helmet" }), /jewel/i);
  const r = await s.tool("studio_affinity", { slot: SLOT }); assert.deepEqual(r.worn, []); assert.equal(r.affinities.length, 97); assert.ok(r.best.dps >= r.now.dps);
});
