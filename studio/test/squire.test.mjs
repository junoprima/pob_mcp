// The Knight's Squire: his own gear and gems, and what he gets from the player, computed by PoB's minion engine
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { start } from "./harness.mjs";

let s, g, st; before(async () => { s = await start(); }); after(() => s.stop());
const near = (a, b, by = 0.5) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const rare = (base, ...mods) => `Rarity: RARE\nTest\n${base}\n--------\n${mods.join("\n")}`;
const give = (slot, text) => s.api("equip_item", { slot, text }), gem = (add) => s.api("gem", { group: g, add });
// Chaos: the armour of the enemy and ailments would bend the shares
const MACE = rare("Wooden Club", "Adds 500 to 1000 Chaos Damage");
beforeEach(async () => {
  await s.api("new", { class: "Duelist", ascendancy: "Knight", level: 80 }); st = await s.api("change", { add: [52006] });
  g = st.groups.findIndex((x) => /Squire/.test(JSON.stringify(x))) + 1; st = await s.api("main_skill", { group: g });
});

test("he is one level below the player and has the attributes of his gem", () => {
  const q = st.squire, level = st.groups[g - 1].gems[0].level;
  assert.equal(st.minion.unknown, undefined); assert.equal(q.group, g); assert.equal(q.level, 79); assert.deepEqual(q.attributes, { Str: 6 * level, Dex: 6 * level, Int: 6 * level });
  assert.deepEqual(q.sockets, { used: 0, max: 5 }); assert.deepEqual(q.items.map((i) => i.slot), ["Weapon 1", "Weapon 2", "Helmet", "Body Armour", "Gloves", "Boots"].map((x) => "Squire " + x));
  assert.equal(st.minion.fire, 30); assert.ok(st.minion.life > 0);
});
test("his weapon and his skill make his damage, and the player's own numbers and gear stay as they are", async () => {
  const mine = ["Life", "Armour", "FireResist"].map((k) => st.stats[k]), armed = await give("Squire Weapon 1", MACE), on = await gem("Boneshatter");
  assert.notEqual(armed.stats.CombinedDPS, st.stats.CombinedDPS); assert.match(on.minion.skills[0], /Boneshatter/); assert.notEqual(on.stats.CombinedDPS, armed.stats.CombinedDPS); assert.ok(on.stats.CombinedDPS > 0);
  assert.deepEqual(["Life", "Armour", "FireResist"].map((k) => on.stats[k]), mine); assert.ok(on.items.every((i) => !i.name)); assert.equal(on.item_sets.length, 1);
  assert.equal(on.squire.items[0].name, "Test"); assert.equal(on.squire.sockets.used, 1); assert.equal(on.squire.attributes.Str, st.squire.attributes.Str + 50);
  // Twice the damage of the weapon is twice his
  const twice = await give("Squire Weapon 1", MACE.replace("500 to 1000", "1000 to 2000")); assert.deepEqual(twice.squire.lacks, []); near(twice.stats.CombinedDPS / on.stats.CombinedDPS, 2, 0.02);
});
test("each different skill gives 20% more damage", async () => {
  await give("Squire Weapon 1", MACE); const one = await gem("Boneshatter"), two = await gem("Rolling Slam");
  assert.equal(one.squire.more, 20); assert.equal(two.squire.more, 40); near(two.squire.skills[0].dps / one.squire.skills[0].dps, 1.4 / 1.2, 0.01);
  const second = await s.tool("studio_main_skill", { group: g, minion_skill: 2 }); assert.match(second.minion.skills[1], /Rolling Slam/); near(second.stats.CombinedDPS, second.squire.skills[1].dps); near((await s.tool("studio_main_skill", { group: g, minion_skill: 1 })).stats.CombinedDPS, two.squire.skills[0].dps);
  const off = await s.api("gem", { group: g, index: 2, enabled: false }); assert.equal(off.squire.more, 20); assert.equal(off.minion.skills.length, 1);
});
test("a skill he has no weapon for does nothing, and that is said", async () => {
  await give("Squire Weapon 1", rare("Golden Blade", "Adds 50 to 100 Physical Damage")).catch(() => give("Squire Weapon 1", rare("Shortsword", "Adds 50 to 100 Physical Damage")));
  const on = await gem("Boneshatter"); assert.equal(on.stats.CombinedDPS, 0); assert.ok(on.squire.lacks.some((l) => l.what === "weapon" && /Boneshatter/.test(l.name)), JSON.stringify(on.squire.lacks));
});
test("his armour gives him Life and resistances, and a try says what wearing it does", async () => {
  await give("Squire Weapon 1", MACE); const was = await gem("Boneshatter"), text = rare("Rusted Cuirass", "+100 to maximum Life", "+40% to Fire Resistance");
  const t = await s.tool("studio_try_item", { slot: "Squire Body Armour", text }); assert.deepEqual((await s.api("state")).stats, was.stats);
  const on = await give("Squire Body Armour", text); assert.equal(t.slots[0].after.CombinedDPS, on.stats.CombinedDPS); assert.equal(t.before.TotalEHP, was.minion.ehp); assert.equal(t.slots[0].after.TotalEHP, on.minion.ehp); assert.ok(on.minion.ehp > was.minion.ehp); assert.equal(on.stats.TotalEHP, was.stats.TotalEHP); near(on.minion.life, was.minion.life + 100, 1); assert.equal(on.minion.fire, was.minion.fire + 40); assert.equal(on.stats.Life, was.stats.Life);
  const off = await s.tool("studio_remove_item", { slot: "Squire Body Armour" }); assert.equal(off.minion.life, was.minion.life); near(off.stats.CombinedDPS, was.stats.CombinedDPS);
});
test("he gets the minion and companion mods and the Strength of the player", async () => {
  await give("Squire Weapon 1", MACE); const was = await gem("Boneshatter");
  // The passive before Esteemed Mentor gives Companions 15% already
  for (const line of ["Minions deal 50% increased Damage", "Companions deal 50% increased Damage"]) near((await give("Amulet", rare("Lunar Amulet", line))).stats.CombinedDPS, was.stats.CombinedDPS * 1.65 / 1.15, was.stats.CombinedDPS * 0.002);
  const strong = await give("Amulet", rare("Lunar Amulet", "Companions gain your Strength")); assert.equal(strong.squire.attributes.Str, was.squire.attributes.Str + strong.stats.Str);
  // Not what helps only the player
  assert.equal((await give("Amulet", rare("Lunar Amulet", "50% increased Attack Damage"))).stats.CombinedDPS, was.stats.CombinedDPS);
});
test("a support in his sockets works on his skill, and is ranked by it", async () => {
  await give("Squire Weapon 1", MACE); const was = await gem("Boneshatter"), r = await s.tool("studio_suggest_gems", { group: g }), top = r.results[0];
  near(r.dps, was.stats.CombinedDPS); assert.ok(top.dps > r.dps); const on = await gem(top.name); near(on.stats.CombinedDPS, top.dps); assert.equal(on.squire.sockets.used, 2);
});
test("what he cannot use is refused", async () => {
  await assert.rejects(give("Squire Weapon 1", rare("Crude Bow")), /does not fit/); await assert.rejects(give("Squire Ring 1", rare("Iron Ring")), /slot|fit/); await assert.rejects(give("Squire Weapon 2", rare("Leather Buckler")).then(() => give("Squire Weapon 2", rare("Broadhead Quiver", "+10 to maximum Life"))), /does not fit/);
  await assert.rejects(gem("Fireball"), /Squire/); await assert.rejects(gem("No Such Gem"), /There is no/);
  for (const n of ["Boneshatter", "Rolling Slam", "Earthquake", "Perfect Strike", "Infernal Cry"]) await gem(n); await assert.rejects(gem("Seismic Cry"), /5 sockets/);
  await assert.rejects(s.api("gem", { group: g, index: 1, remove: true }), /grants/); assert.equal((await s.api("gem", { group: g, index: 2, remove: true })).squire.sockets.used, 4);
});
test("the attributes and the level his gear and gems ask for are checked with his own", async () => {
  assert.deepEqual(st.squire.lacks, []); await s.api("level", { level: 20 }); const on = await give("Squire Weapon 1", rare("Fortified Hammer")).catch(() => give("Squire Weapon 1", rare("Anvil Maul")));
  const l = on.squire.lacks; assert.ok(l.some((x) => x.what === "level" && x.have === 19 && x.need > 19), JSON.stringify(l)); assert.ok(l.some((x) => x.what === "Str" && x.need > x.have), JSON.stringify(l));
});
test("he is kept in the code, apart from the item sets of the player, and undo takes him back", async () => {
  await give("Squire Weapon 1", MACE); await give("Helmet", rare("Rusted Greathelm")); const on = await gem("Boneshatter"), xml = (await s.api("export")).xml;
  await s.api("new", { class: "Witch", ascendancy: "None", level: 1 }); assert.equal((await s.api("state")).squire, undefined);
  const again = await s.api("load", { xml, name: "again" }); assert.deepEqual(again.squire, on.squire); near(again.stats.CombinedDPS, on.stats.CombinedDPS); assert.equal(again.item_sets.length, 1);
  const copy = await s.api("item_set", { copy: true, name: "B" }); assert.deepEqual(copy.squire.items, on.squire.items); near(copy.stats.CombinedDPS, on.stats.CombinedDPS);
  await s.api("remove_item", { slot: "Squire Weapon 1" }); const undone = await s.api("undo"); assert.equal(undone.squire.items[0].name, "Test");
});
test("uniques, mods and runes for his gear are ranked by his damage", async () => {
  await give("Squire Weapon 1", rare("Wooden Club", "Adds 5 to 10 Physical Damage")); const was = await gem("Boneshatter"), u = await s.tool("studio_uniques", { slot: "Squire Weapon 1" }), top = u.results[0];
  assert.ok(u.results.length > 5 && top.dps > was.stats.CombinedDPS, JSON.stringify(top)); assert.ok(u.results.every((x) => !/Bow|Talisman|Wand|Sceptre/.test(x.type)));
  near((await s.tool("studio_equip_item", { slot: "Squire Weapon 1", unique: top.unique })).stats.CombinedDPS, top.dps, 1);
  await s.api("undo"); const o = await s.tool("studio_item_options", { slot: "Squire Weapon 1", kind: "prefix", text: (await s.tool("studio_edit_item", { slot: "Squire Weapon 1", base: "Wooden Club" })).text }); assert.ok(o.results[0].dps > o.dps);
});
test("the gems he can use are listed", async () => {
  const names = await s.api("gem_names", { squire: true }); for (const n of ["Boneshatter", "Infernal Cry"]) assert.ok(names.includes(n), n); for (const n of ["Fireball", "Lightning Arrow", "Summon Squire"]) assert.ok(!names.includes(n), n);
});
test("his gear is measured by him also while another skill is the main one", async () => {
  await give("Squire Weapon 1", MACE); const his = await gem("Boneshatter"), mine = await s.api("gem", { add: "Boneshatter", main: true }); assert.equal(mine.main_skill, mine.groups.length);
  const u = await s.tool("studio_uniques", { slot: "Squire Body Armour", goal: "ehp" }); near(u.dps, his.stats.CombinedDPS); assert.equal(u.ehp, his.minion.ehp); assert.ok(u.results[0].ehp > u.ehp);
  const t = await s.tool("studio_edit_item", { slot: "Squire Weapon 1" }); near(t.before.CombinedDPS, his.stats.CombinedDPS); const now = await s.api("state"); assert.equal(now.main_skill, mine.main_skill); assert.deepEqual(now.stats, mine.stats);
});
test("a copied item goes to the slot of his that it fits", async () => {
  const t = await s.tool("studio_try_item", { slot: "Squire", text: MACE }); assert.deepEqual(t.slots.map((x) => x.slot).sort(), ["Squire Weapon 1", "Squire Weapon 2"]);
  const on = await give("Squire", MACE); assert.equal(on.equipped, "Squire Weapon 1"); assert.equal((await give("Squire", rare("Rusted Cuirass"))).equipped, "Squire Body Armour");
  await assert.rejects(give("Squire", rare("Iron Ring")), /does not fit/);
});
test("the damage of each of his skills is told, and his strongest one counts until another is chosen", async () => {
  await give("Squire Weapon 1", MACE); await gem("Infernal Cry"); await gem("Boneshatter"); const on = await gem("Rolling Slam"), dps = on.squire.skills.map((x) => x.dps);
  assert.deepEqual(on.squire.skills.map((x) => x.name), on.minion.skills); assert.ok(dps[0] < dps[1]); near(on.stats.CombinedDPS, Math.max(...dps)); assert.equal(on.minion.skill, dps.indexOf(Math.max(...dps)) + 1);
  const weak = dps[1] < dps[2] ? 2 : 3; assert.equal((await s.api("main_skill", { group: g, minion_skill: weak })).minion.skill, weak); assert.equal((await give("Squire Boots", rare("Rough Greaves"))).minion.skill, weak);
});
