// Morior Invictus (mods "per Socket filled", three of ten chosen when it drops) and Bonded modifiers of runes and idols
import { test } from "node:test";
import assert from "node:assert/strict";
import { near, s } from "./case.mjs";

const BODY = "Body Armour", I = "Greater Iron Rune", FOX = "Fox Idol", WISDOM = 42253;
const draft = (a) => s.tool("studio_edit_item", { slot: BODY, ...a }), morior = (runes) => draft({ unique: "Morior Invictus", runes });
const of = (r, re) => r.bonded.find((b) => re.test(b.text));

test("bonded: without an unlock no line works, and each says why", async () => {
  const r = await morior(["Hawk Idol", "Stoat Idol", "Rune of Foundations", I]);
  assert.ok(r.bonded.length >= 4); assert.ok(r.bonded.every((b) => !b.active && b.why === "locked"), JSON.stringify(r.bonded));
  // The page marks the lines of the tooltip by their order
  assert.deepEqual(r.lines.map((l) => l.replace(/\^x[0-9A-F]{6}|\^\d/gi, "")).filter((l) => l.startsWith("Bonded:")), r.bonded.map((b) => b.text));
});
test("bonded: Fox Idol wakes the other idols, not runes and not itself", async () => {
  const r = await morior([FOX, "Hawk Idol", "Stoat Idol", I]);
  assert.equal(of(r, /Cold Resistance/).active, true); assert.equal(of(r, /Lightning Resistance/).active, true); assert.equal(of(r, /Cold Resistance/).why, undefined);
  assert.deepEqual([of(r, /maximum Life/).active, of(r, /maximum Life/).why], [false, "rune"]);
  assert.deepEqual([of(r, /Quality of all Skills/).active, of(r, /Quality of all Skills/).why], [false, "own_idol"]);
});
test("bonded: a Shaman with Wisdom of the Maji gets every line, and the item worn and its tooltip say the same", async () => {
  const { text } = await morior(["Hawk Idol", "Rune of Foundations", I, I]);
  await s.api("new", { class: "Druid", level: 90, ascendancy: "Shaman" });
  const worn = (v) => v.items.find((i) => i.slot === BODY).bonded, before = await s.tool("studio_equip_item", { slot: BODY, text });
  assert.ok(worn(before).every((b) => !b.active));
  const after = await s.tool("studio_change", { add: [WISDOM] });
  assert.ok(worn(after).length && worn(after).every((b) => b.active)); assert.ok(after.stats.Life > before.stats.Life); assert.equal(after.stats.ColdResist, before.stats.ColdResist + 12);
  assert.deepEqual((await s.api("item_tip", { slot: BODY })).bonded, worn(after));
});
test("bonded: items without such lines say nothing of it", async () => {
  assert.ok((await s.tool("studio_state")).items.filter((i) => !(i.lines || []).some((l) => l.startsWith("Bonded:"))).every((i) => !i.bonded));
});
test("choices: the mods of Morior Invictus are chosen from those of today, each once", async () => {
  const r = await morior([I, I, I, I]); assert.equal(r.choices.length, 3);
  for (const c of r.choices) { assert.equal(c.options.length, 10); assert.ok(c.options.some((o) => o.id === c.id)); assert.ok(c.options.every((o) => /per Socket filled/.test(o.text)), JSON.stringify(c.options)); }
  const id = (re) => r.choices[0].options.find((o) => re.test(o.text)).id, ids = [id(/Elemental Resistances/), id(/Chaos Resistance/), id(/all Attributes/)];
  const n = await draft({ text: r.text, choices: ids });
  assert.deepEqual(n.choices.map((c) => c.id), ids); assert.deepEqual(n.runes.map((x) => x.name), [I, I, I, I]);
  const lines = n.rolls.map((x) => x.text).join("\n"); assert.match(lines, /Elemental Resistances per/); assert.match(lines, /all Attributes per/); assert.doesNotMatch(lines, /Spirit per/);
  // Four sockets filled at +6 are the same as one plain line of +24 (the build has increased attributes, so not 24 on the panel)
  const plain = (line) => draft({ text: `Rarity: UNIQUE\nMorior Invictus\nGrand Regalia\nSockets: S S S S\n${`Rune: ${I}\n`.repeat(4)}LevelReq: 65\nImplicits: 0\n${line}` });
  const [four, one, none] = [await plain("+6 to all Attributes per Socket filled"), await plain("+24 to all Attributes"), await plain("+0 to all Attributes")];
  assert.equal(four.after.Str, one.after.Str); assert.ok(four.after.Str >= none.after.Str + 24); assert.equal(n.after.Str - r.after.Str, four.after.Str - none.after.Str);
  await assert.rejects(draft({ text: r.text, choices: [ids[0], ids[0], ids[1]] }), /once/); await assert.rejects(draft({ text: r.text, choices: [1, ids[0], ids[1]] })); await assert.rejects(draft({ text: r.text, choices: ids.slice(0, 2) }));
});
test("choices: an item copied from the game has none, and neither has a unique with one version", async () => {
  assert.deepEqual((await draft({ text: "Rarity: UNIQUE\nMorior Invictus\nGrand Regalia\nSockets: S S S S\nLevelReq: 65\nImplicits: 0\n350% increased Armour, Evasion and Energy Shield\n+12 to Spirit per Socket filled" })).choices, []);
  assert.deepEqual((await draft({ unique: "Pragmatism" })).choices, []);
});
test("uniques: Morior Invictus is judged with its sockets filled and the mods that suit the build, and says so", async () => {
  const empty = await draft({ unique: "Morior Invictus" });
  const r = await s.tool("studio_uniques", { slot: BODY, goal: "ehp", query: "morior" }), [x] = r.results;
  assert.equal(x.unique, "Morior Invictus, Grand Regalia"); assert.equal(x.assumes.runes.length, 4); assert.ok(!x.assumes.runes.includes("None")); assert.equal(x.assumes.mods.length, 3); assert.equal(new Set(x.assumes.mods).size, 3);
  assert.ok(x.ehp > empty.after.TotalEHP * 1.05, `${x.ehp} against ${empty.after.TotalEHP}`);
  for (const [k, c] of empty.choices.entries()) for (const o of c.options) if (k === 0) { const other = await draft({ text: x.text, choices: [o.id, ...(await draft({ text: x.text })).choices.slice(1).map((y) => y.id)] }).catch(() => null); if (other) assert.ok(other.after.TotalEHP <= x.ehp * 1.02, o.text); }
  near((await s.tool("studio_equip_item", { slot: BODY, text: x.text })).stats.TotalEHP, x.ehp, 1);
});
test("uniques: the runes worn now are the ones assumed, and other uniques are judged as before", async () => {
  await s.tool("studio_equip_item", { slot: BODY, text: (await morior([FOX, "Hawk Idol", I, I])).text });
  const r = await s.tool("studio_uniques", { slot: BODY, goal: "dps" }), x = r.results.find((y) => /^Morior/.test(y.name));
  assert.deepEqual([...x.assumes.runes].sort(), [FOX, "Hawk Idol", I, I].sort()); assert.ok(r.results.filter((y) => y !== x).every((y) => !y.assumes && !y.text));
});
