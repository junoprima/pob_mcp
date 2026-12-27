// What the game does not let you socket: a Lineage support twice, two supports of one category in a skill. What is suggested keeps to it.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), s = {}, INFERNAL_STEP = 1, SANDBLAST = 2, EVISCERATE = 4, ENGAGE = 5;
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
const state = () => s.tool("studio_state"), suggest = (args) => s.tool("studio_suggest_gems", args), xml = async () => (await s.api("export")).xml;
const at = (st, group, name) => st.groups[group - 1].gems.findIndex((g) => g.name === name) + 1;
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(1, Math.abs(b) * 1e-4), `${a} is not ${b}`);

test("a used one is set apart, with whose it is and what moving it does to both skills", async () => {
  const r = await suggest({ group: EVISCERATE }), z = r.blocked.find((x) => x.name === "Zerphi's Infamy"), m = r.blocked.find((x) => x.name === "Medved's Felling");
  assert.deepEqual([z.kind, z.used_in.map((u) => u.skill), m.used_in.map((u) => u.skill)], ["lineage_used", ["Sandblast"], ["Infernal Step"]]);
  // The move by hand
  const st = await state(), i = at(st, SANDBLAST, "Zerphi's Infamy");
  assert.deepEqual([z.move.from.group, z.move.from.index], [SANDBLAST, i]);
  const main = async (group) => (await s.tool("studio_main_skill", { group })).stats.CombinedDPS;
  const was = [await main(SANDBLAST), await main(EVISCERATE)]; near(z.move.from.before, was[0]); near(z.move.to.before, was[1]);
  await s.tool("studio_gem", { group: SANDBLAST, index: i, remove: true });
  near(z.move.from.after, await main(SANDBLAST)); near(z.move.to.after, (await s.tool("studio_try_gem", { group: EVISCERATE, add: "Zerphi's Infamy", index: z.move.to.index })).after.CombinedDPS);
});
test("several skills at once never share one Lineage support", async () => {
  const r = await suggest({ groups: [INFERNAL_STEP, SANDBLAST, EVISCERATE, ENGAGE] }); assert.deepEqual(r.groups.map((g) => g.group), [INFERNAL_STEP, SANDBLAST, EVISCERATE, ENGAGE]);
  const names = r.groups.flatMap((g) => g.results.filter((x) => x.lineage).map((x) => x.name)); assert.equal(new Set(names).size, names.length, names.join()); assert.ok(names.length > 0);
  assert.ok(r.groups.some((g) => g.blocked.some((x) => x.kind === "lineage_recommended")));
});
test("what is suggested can be put in", async () => {
  for (const group of [SANDBLAST, EVISCERATE]) {
    const index = 3, r = await suggest({ group, replace: index });
    for (const x of r.results) assert.equal((await s.tool("studio_try_gem", { group, index, add: x.name })).allowed, true, x.name);
  }
});
test("a move is offered only when it can be done", async () => {
  // Zerphi's Infamy in two skills already: taking it out of one leaves it in the other
  const gem = XML.match(/<Gem [^>]*nameSpec="Zerphi(?:'|&apos;)s Infamy"[^>]*?(?:\/>|>[\s\S]*?<\/Gem>)/)[0], x = XML.replace(/<Gem [^>]*nameSpec="Rage III"[^>]*?(?:\/>|>[\s\S]*?<\/Gem>)/, gem); assert.notEqual(x, XML);
  await s.api("load", { xml: x, name: "case" });
  assert.equal((await state()).gem_conflicts[0]?.kind, "lineage_over");
  const over = (await suggest({ group: INFERNAL_STEP })).blocked.find((x) => x.name === "Zerphi's Infamy");
  assert.equal(over.used_in.length, 2); assert.equal(over.move, undefined);
  // Barred by its category too, for any place but that of the other one
  await s.api("load", { xml: XML, name: "case" });
  const st = await state(), rage = at(st, ENGAGE, "Rage III"), other = st.groups[ENGAGE - 1].gems.findIndex((g, i) => g.support && i + 1 !== rage) + 1; assert.ok(rage && other);
  const m = (await suggest({ group: ENGAGE, replace: other })).blocked.find((x) => x.name === "Medved's Felling");
  assert.ok(m); assert.equal(m.move, undefined);
});
test("a support barred by its category is measured in the place it is offered for", async () => {
  const other = at(await state(), INFERNAL_STEP, "Exploit Weakness");
  let seen = 0;
  for (const args of [{ group: INFERNAL_STEP }, { group: INFERNAL_STEP, replace: other }, { group: ENGAGE, replace: 2 }]) for (const x of (await suggest(args)).blocked.filter((b) => b.kind === "same_category")) {
    const t = await s.tool("studio_try_gem", { group: args.group, index: x.index, add: x.name }); seen++;
    assert.equal(t.allowed, true, x.name); assert.equal(x.instead_of, t.instead_of); near(x.dps, t.after.CombinedDPS);
  }
  // Those that only looked good beside the one they may not stand with are gone; what is left does the skill good
  const r = await suggest({ group: INFERNAL_STEP, replace: other }); for (const x of r.blocked.filter((b) => b.kind === "same_category")) assert.ok(x.value > 0, x.name);
  // Close Combat I in, so that II is worth offering in its place
  await s.tool("studio_gem", { group: INFERNAL_STEP, index: at(await state(), INFERNAL_STEP, "Close Combat II"), add: "Close Combat I" });
  const two = (await suggest({ group: INFERNAL_STEP, replace: other })).blocked.find((x) => x.name === "Close Combat II"), t = await s.tool("studio_try_gem", { group: INFERNAL_STEP, index: two.index, add: "Close Combat II" });
  assert.equal(two.instead_of, "Close Combat I"); near(two.dps, t.after.CombinedDPS); seen++; assert.ok(seen > 0);
});
