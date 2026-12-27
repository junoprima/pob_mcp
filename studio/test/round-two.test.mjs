import { test } from "node:test";
import assert from "node:assert/strict";
import { INFERNAL_STEP, SANDBLAST, XML, near, s, xml } from "./case.mjs";

const MAGMA_BARRIER = 10, HERALD_OF_ASH = 11, SAND_OF_THE_DUNES = 3, EVISCERATE = 4;
const state = () => s.tool("studio_state"), suggest = (group, more = {}) => s.tool("studio_suggest_gems", { group, ...more });

// ---------- 1, 2: compare
test("compare: skills and supports that are on in one build and off in the other", async () => {
  await s.tool("studio_gem", { group: MAGMA_BARRIER, index: 1, enabled: false });
  await s.tool("studio_gem", { group: HERALD_OF_ASH, enabled: true });
  await s.tool("studio_gem", { group: SANDBLAST, index: 6, enabled: false });
  const r = await s.tool("studio_compare", { xml: XML }), row = (n) => r.gems.find((g) => g.skill === n);
  assert.equal(r.same, false);
  assert.deepEqual(row("Magma Barrier").enabled, { now: false, other: true });
  assert.deepEqual(row("Herald of Ash").enabled, { now: true, other: false });
  assert.deepEqual(row("Sandblast").switched, [{ name: "Stun II", now: false, other: true }]);
  assert.equal(row("Sandblast").enabled, undefined);
  assert.deepEqual(row("Sandblast").add, []);
});
test("compare: a gem's level and quality", async () => {
  await s.tool("studio_gem", { group: SANDBLAST, index: 1, level: 15, quality: 3 });
  const g = (await s.tool("studio_compare", { xml: XML })).gems.find((x) => x.skill === "Sandblast");
  assert.deepEqual(g.changed, [{ name: "Sandblast", level: { now: 15, other: 21 }, quality: { now: 3, other: 20 } }]);
});
test("compare: every skill and every weapon set, as studio_summary gives them", async () => {
  const theirs = await s.tool("studio_summary");
  const at0 = (await state()).groups[SANDBLAST - 1].gems.findIndex((g) => g.name === "Zerphi's Infamy") + 1;
  await s.tool("studio_gem", { group: SANDBLAST, index: at0, remove: true });
  await s.tool("studio_gem", { group: 5, index: 1, enabled: false });
  const was = await xml(), mine = await s.tool("studio_summary"), r = await s.tool("studio_compare", { xml: XML });
  assert.equal(await xml(), was);
  const at = (l, n, set) => l.find((x) => x.skill === n && x.weapon_set === set);
  for (const [n, set] of [["Sandblast", 1], ["Infernal Step", 3], ["Eviscerate", 1]]) {
    const row = at(r.skills, n, set);
    near(row.stats.CombinedDPS.now, at(mine.skills, n, set).stats.CombinedDPS); near(row.stats.CombinedDPS.other, at(theirs.skills, n, set).stats.CombinedDPS);
  }
  assert.ok(at(r.skills, "Sandblast", 1).stats.CombinedDPS.now !== at(r.skills, "Sandblast", 1).stats.CombinedDPS.other);
  assert.equal(at(r.skills, "Engage", 2).only, "other");
  assert.deepEqual(r.weapon_sets.map((w) => w.set), [1, 2, 3]);
  for (const w of r.weapon_sets) { near(w.stats.TotalEHP.other, theirs.weapon_sets[w.set - 1].stats.TotalEHP); assert.ok(w.weapons.now.length); }
});

// ---------- 3: supports of a skill that an item grants
test("granted skill: its supports can be changed, the skill itself cannot", async () => {
  const names = async () => (await state()).groups[INFERNAL_STEP - 1].gems.map((g) => g.name), was = await names();
  const at = was.length;
  await s.tool("studio_gem", { group: INFERNAL_STEP, index: at, remove: true });
  assert.deepEqual(await names(), was.slice(0, -1));
  await s.tool("studio_gem", { group: INFERNAL_STEP, add: "Heft" });
  assert.deepEqual(await names(), [...was.slice(0, -1), "Heft"]);
  await s.tool("studio_gem", { group: INFERNAL_STEP, index: at, add: "Elemental Focus" });
  const now = await names(); assert.deepEqual(now, [...was.slice(0, -1), "Elemental Focus"]);
  const kept = await xml(); await s.api("load", { xml: kept, name: "again" });
  assert.deepEqual(await names(), now); assert.equal((await state()).groups[INFERNAL_STEP - 1].source, true);
  for (const args of [{ index: 1, remove: true }, { index: 1, add: "Heft" }, { index: 1, level: 3 }]) await assert.rejects(s.tool("studio_gem", { group: INFERNAL_STEP, ...args }), /An item grants this skill/);
});
test("a support never takes the place of the skill itself", async () => {
  await assert.rejects(s.tool("studio_gem", { group: SANDBLAST, index: 1, add: "Heft" }), /the skill itself/);
});

// ---------- 4: a support that uses up what it needs
test("Exploit Weakness on a skill that hits many times: only the first hit has the bonus", async () => {
  const t = await s.tool("studio_try_gem", { group: SAND_OF_THE_DUNES, index: 5, add: "Exploit Weakness" });
  assert.ok(t.hits > 10, `${t.hits} hits`);
  await s.tool("studio_config", { set: { conditionEnemyArmourBroken: false } });
  const lost = (await s.tool("studio_try_gem", { group: SAND_OF_THE_DUNES, index: 5, add: "Exploit Weakness" })).after.CombinedDPS;
  near(t.expected, (t.after.CombinedDPS + (t.hits - 1) * lost) / t.hits, t.expected * .001);
  assert.ok(t.expected < t.after.CombinedDPS * .75);
  assert.ok(t.warnings.some((w) => w.kind === "conflict" && /only the first of/.test(w.text)));
});
test("supports are ranked by what they give over all the hits", async () => {
  const r = await suggest(SAND_OF_THE_DUNES, { replace: 4 });
  assert.ok(!r.results.slice(0, 3).some((x) => x.name === "Exploit Weakness"), r.results.map((x) => x.name).join());
  const x = [...r.results, ...r.used_up].find((g) => g.name === "Exploit Weakness");
  assert.ok(x.expected < x.dps && x.hits > 10);
  for (const g of r.results) near(g.value, (g.expected / r.dps - 1) * 100, .02);
  assert.ok(r.results.find((g) => g.name !== "Exploit Weakness" && g.expected === g.dps));
});
test("the same holds for Exploit Weakness already in the skill", async () => {
  await s.tool("studio_gem", { group: SAND_OF_THE_DUNES, index: 5, add: "Exploit Weakness" });
  const r = await suggest(SAND_OF_THE_DUNES, { replace: 4 }), c = r.current.find((x) => x.name === "Exploit Weakness");
  assert.ok(r.expected < r.dps * .75);
  assert.ok(c.expected_gain < c.met / 2, `${c.expected_gain} of ${c.met}`);
});

// ---------- 5: enemies a boosted strike reaches
test("Ancestral Call II reaches more enemies than I, as its boost comes more often", async () => {
  const st = await state(), at = st.groups[INFERNAL_STEP - 1].gems.findIndex((g) => g.name === "Ancestral Call II") + 1;
  const two = await s.tool("studio_try_gem", { group: INFERNAL_STEP, index: at, add: "Ancestral Call II" }), one = await s.tool("studio_try_gem", { group: INFERNAL_STEP, index: at, add: "Ancestral Call I" }), none = await s.tool("studio_try_gem", { group: INFERNAL_STEP, index: at, add: "Heft" });
  // Two more targets for one strike every 3 or 5 seconds, not for every strike
  const per = 1 / two.after.Speed;
  near(none.after.Targets, 1); near(two.after.Targets, 1 + 2 * per / 3, .011); near(one.after.Targets, 1 + 2 * per / 5, .011);
});

// ---------- flasks and charms a code came without
test("flasks and charms can be taken from another build, into empty slots only", async () => {
  await s.tool("studio_equip_item", { slot: "Charm 1", text: "Rarity: NORMAL\nAmethyst Charm" });
  await s.tool("studio_equip_item", { slot: "Charm 2", text: "Rarity: NORMAL\nRuby Charm" });
  await s.tool("studio_equip_item", { slot: "Flask 1", text: "Rarity: NORMAL\nUltimate Life Flask" });
  await s.tool("studio_save", { name: "with charms" });
  await s.api("load", { xml: XML, name: "bare" });
  await s.tool("studio_equip_item", { slot: "Charm 2", text: "Rarity: NORMAL\nTopaz Charm" });
  const r = await s.tool("studio_copy_flasks", { name: "with charms" }), at = (n) => r.items.find((i) => i.slot === n)?.name;
  assert.deepEqual(r.copied.sort(), ["Charm 1", "Flask 1"]);
  assert.match(at("Charm 1"), /Amethyst/); assert.match(at("Charm 2"), /Topaz/); assert.match(at("Flask 1"), /Life Flask/);
  assert.equal(r.name, "bare"); assert.equal(r.nodes.length, (await state()).nodes.length);
  await s.tool("studio_undo"); assert.ok(!(await state()).items.find((i) => i.slot === "Charm 1").name);
  await assert.rejects(s.tool("studio_copy_flasks", { xml: XML }), /no flasks or charms/);
});
test("a poe.ninja profile link says what to do instead", async () => {
  const was = await xml();
  await assert.rejects(s.api("load", { code: "https://poe.ninja/poe2/profile/someone-1234/league/character/Name" }), (e) => /poe\.ninja does not let other programs/.test(e.message) && !/flasks|charms/i.test(e.message));
  assert.equal(await xml(), was);
});

// ---------- charm slots 4 to 6 that a code does not know
const CHARMS = ["Amethyst", "Ruby", "Topaz", "Sapphire", "Stone", "Golden"], worn = (st) => [1, 2, 3, 4, 5, 6].map((n) => st.items.find((i) => i.slot === "Charm " + n)?.name ?? null);
const wearAll = async () => { await s.api("load", { xml: XML, name: "six" }); for (const [i, n] of CHARMS.entries()) await s.tool("studio_equip_item", { slot: `Charm ${i + 1}`, text: `Rarity: NORMAL\n${n} Charm` }); };
const without = (x) => x.replace(/<Slot [^>]*name="Charm [456]"[^>]*\/>/g, "");
test("charms a code carries but has no slot for go into the slots the armour gives", async () => {
  await wearAll();
  const r = await s.tool("studio_load", { xml: without(await xml()), name: "from the game" });
  assert.deepEqual(worn(r).map((n) => n?.split(" ")[0]).sort(), [...CHARMS].sort());
  assert.deepEqual(r.charms_worn.map((n) => n.split(" ")[0]).sort(), ["Golden", "Sapphire", "Stone"]); assert.deepEqual(r.charms_left, []);
});
test("a charm that finds no slot is named", async () => {
  await wearAll();
  const x = without(await xml()), id = Math.max(...[...x.matchAll(/<Item [^>]*id="(\d+)"/g)].map((m) => +m[1])) + 1;
  const r = await s.tool("studio_load", { xml: x.replace(/([\s\S]*<\/Item>)/, `$1<Item id="${id}">Rarity: NORMAL\nThawing Charm</Item>`), name: "seven" });
  assert.equal(r.charms_worn.length, 3); assert.deepEqual(r.charms_left.map((n) => n.split(" ")[0]), ["Thawing"]);
});
test("a charm taken off by hand stays off when the build is opened again", async () => {
  await wearAll(); await s.tool("studio_remove_item", { slot: "Charm 5" });
  const r = await s.tool("studio_load", { xml: await xml(), name: "again" });
  assert.equal(worn(r)[4], null); assert.equal(r.charms_worn, undefined);
});
