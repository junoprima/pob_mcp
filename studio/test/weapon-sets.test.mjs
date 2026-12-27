import { test } from "node:test";
import assert from "node:assert/strict";
import { GIANTS_BLOOD, INFERNAL_STEP, SANDBLAST, XML, near, s, xml } from "./case.mjs";

// ---------- 1
test("points: counted as poe.ninja does: main tree, fullest weapon set, free mastery", async () => {
  const { points } = await s.tool("studio_state");
  assert.equal(points.main, 102);
  assert.deepEqual(points.weapon_sets, [18, 18, 18]);
  assert.equal(points.used, 121);
  assert.equal(points.weapon_set_max, 30); // 24 from quests, 6 from Manifold Master
});
test("points: level 95 has 97 + 24, as on poe.ninja", async () => {
  const { points } = await s.tool("studio_state");
  assert.deepEqual(points.from, { level: 94, quests: 24, ascendancy: 1, free_mastery: 1, league: 1 });
  assert.equal(points.at_level, 121); assert.equal(points.over, 0);
  const low = (await s.tool("studio_level", { level: 94 })).points; // the league's point cannot cover a second one
  assert.equal(low.at_level, 120); assert.equal(low.over, 1);
});
test("points: a build without weapon sets counts as before", async () => {
  const { points } = await s.api("new", { class: "Ranger", level: 90 });
  assert.equal(points.used, 0); assert.equal(points.at_level, 113); assert.deepEqual(points.weapon_sets, [0, 0]);
});

// ---------- the shield that fell out
test("trying to remove Giant's Blood leaves the shield on, and says it would come off", async () => {
  const was = await xml();
  const r = await s.tool("studio_try", { remove: [GIANTS_BLOOD] });
  assert.deepEqual(r.unequipped.map((u) => u.slot), ["Weapon 2"]);
  assert.match(r.unequipped[0].name, /Chernobog's Pillar/);
  assert.equal(await xml(), was);
  near((await s.tool("studio_state")).stats.BlockChance, 50);
});
test("no tool that only reads changes the build", async () => {
  const was = await xml();
  for (const [name, args] of [["try", { remove: [GIANTS_BLOOD] }], ["plan", { goal: "dps", respec: 3, seconds: 1 }], ["suggest_gems", { group: SANDBLAST }], ["summary", {}], ["config", {}], ["compare", { xml: XML }], ["try_gem", { group: 1, add: "Exploit Weakness", index: 5 }], ["gem_upgrades", { group: 3 }], ["uniques", { slot: "Ring 1" }], ["item_options", { slot: "Ring 1", kind: "mod" }], ["find", { query: "life" }]]) {
    await s.tool("studio_" + name, args);
    assert.equal(await xml(), was, `studio_${name} changed the build`);
  }
});

// ---------- 3
test("spirit: what is free belongs to the main skill's weapon set, whichever weapon is held", async () => {
  for (const [group, free] of [[INFERNAL_STEP, 0], [SANDBLAST, 0], [6, 30]]) {
    for (const set of [1, 2, 3]) {
      await s.tool("studio_weapon_set", { set });
      near((await s.tool("studio_main_skill", { group })).stats.SpiritUnreserved, free);
    }
  }
});

// ---------- 4
test("choosing the main skill is not an edit: no undo step, and undo keeps the choice", async () => {
  const { undo } = await s.tool("studio_state");
  assert.equal((await s.tool("studio_main_skill", { group: 3 })).undo, undo);
  await s.tool("studio_level", { level: 96 });
  await s.tool("studio_main_skill", { group: 4 });
  const back = await s.tool("studio_undo");
  assert.equal(back.level, 95); assert.equal(back.main_skill, 4); assert.equal(back.undo, undo);
  await assert.rejects(s.tool("studio_main_skill", { group: 99 }), /no skill group/);
});

// ---------- 13
test("items: a jewel in a weapon's socket, and the weapons of every set", async () => {
  const st = await s.tool("studio_weapon_set", { set: 3 }), sword = st.items.find((i) => i.slot === "Weapon 1 Set 3");
  assert.deepEqual(sword.jewels.map((j) => [j.name, j.base]), [["Behemoth Eye", "Ruby"]]);
  assert.ok((await s.api("item_tip", { slot: sword.jewels[0].slot })).lines.length > 2);
  const first = await s.tool("studio_weapon_set", { set: 1 });
  assert.equal(first.weapons.find((i) => i.slot === "Weapon 1 Set 3").jewels.length, 1);
  assert.deepEqual(first.items.find((i) => i.slot === "Helmet").enchants, ["+1 to Maximum Power Charges", "+90 to maximum Life", "+4 to Maximum Rage"]);
});
test("items: runes put in here are named", async () => {
  const made = await s.tool("studio_edit_item", { slot: "Helmet", base: "Viper Cap", sockets: 2, runes: ["Perfect Ward Rune"] });
  const st = await s.tool("studio_equip_item", { text: made.text, slot: "Helmet" }), helmet = st.items.find((i) => i.slot === "Helmet");
  assert.equal(helmet.sockets, 2); assert.deepEqual(helmet.runes, ["Perfect Ward Rune"]);
});

// ---------- 14
test("attributes: every taken attribute passive says what it gives, and those never chosen are listed", async () => {
  const { attributes, attribute_choice: c } = await s.tool("studio_state");
  assert.deepEqual([c.str, c.dex, c.int], [15, 7, 9]);
  assert.equal(c.unset.length, 8);
  assert.equal(Object.keys(attributes).length, 39);
});
test("attributes: a taken passive can be given another attribute", async () => {
  await s.tool("studio_main_skill", { group: SANDBLAST });
  const st = await s.tool("studio_state"), id = st.attribute_choice.unset.find((i) => st.weapon_sets[i] === 1);
  const done = await s.tool("studio_attribute", { nodes: [id], attribute: "str" });
  assert.equal(done.attributes[id], "Strength"); assert.equal(done.stats.Str, st.stats.Str + 5); assert.equal(done.weapon_sets[id], 1);
  assert.equal((await s.tool("studio_undo")).attributes[id], st.attributes[id]);
  await assert.rejects(s.tool("studio_attribute", { nodes: [GIANTS_BLOOD], attribute: "str" }), /not an attribute/);
});

// Master at Arms: each weapon set holds one Weapon Mastery, chosen on the passive
const RUIN = 32805, DETERMINATION = 46444, PINPOINT = 49122;
const masteries = (st) => Object.fromEntries([RUIN, DETERMINATION, PINPOINT].map((id) => [id, st.weapon_sets[id]]).filter(([, v]) => v));
test("Weapon Mastery: the tree says which passives need a weapon set chosen", async () => {
  const nodes = (await s.api("tree")).nodes;
  assert.equal(nodes.filter((n) => n.set_only).length, 7); assert.ok(nodes.find((n) => n.id === PINPOINT).set_only);
});
test("Weapon Mastery: taken for a free set, and in place of the one a set has", async () => {
  const st = await s.tool("studio_state"); assert.deepEqual(masteries(st), { [RUIN]: 3, [DETERMINATION]: 1 });
  assert.deepEqual(masteries(await s.tool("studio_change", { add: [PINPOINT], weapon_set: 2 })), { [RUIN]: 3, [DETERMINATION]: 1, [PINPOINT]: 2 });
  await s.tool("studio_undo");
  const r = await s.tool("studio_change", { add: [PINPOINT], weapon_set: 1 });
  assert.deepEqual(masteries(r), { [RUIN]: 3, [PINPOINT]: 1 }); assert.deepEqual(r.removed, [DETERMINATION]);
  await assert.rejects(s.tool("studio_change", { add: [DETERMINATION] }), /weapon set/);
});
test("Weapon Mastery: moved to another set, with an undo step", async () => {
  const was = await s.tool("studio_state"), go = { remove: [RUIN], add: [RUIN], weapon_set: 2 };
  const t = await s.tool("studio_try", go); assert.deepEqual(t.moved, [RUIN]);
  const r = await s.tool("studio_change", go);
  assert.deepEqual(masteries(r), { [RUIN]: 2, [DETERMINATION]: 1 }); assert.deepEqual(r.moved, [RUIN]);
  assert.equal(r.undo, was.undo + 1); near(r.stats.CombinedDPS, t.after.CombinedDPS);
  assert.deepEqual(masteries(await s.tool("studio_undo")), { [RUIN]: 3, [DETERMINATION]: 1 });
});
