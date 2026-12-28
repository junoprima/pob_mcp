// Minions: PoB keeps their damage apart from the player's, so a minion build showed 0 and nothing could be ranked
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fixture, start } from "./harness.mjs";

let s; before(async () => { s = await start(); }); after(() => s.stop());
const near = (a, b, by = 0.1) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const build = async (cls, asc, gem, level = 80) => { await s.api("new", { class: cls, ascendancy: asc, level }); return s.api("gem", { add: gem, main: true }); };
const row = (n, label) => parseFloat(n.rows.slice(0, n.rows.findIndex((r) => r.label === "Player")).find((r) => r.label === label)?.value.replace(/,/g, ""));

test("the damage of a minion skill is that of one minion, as PoB shows it, and the panel of PoB stays as it is", async () => {
  const st = await build("Witch", "Infernalist", "Skeletal Sniper"), n = await s.tool("studio_numbers"), m = st.minion;
  assert.ok(st.stats.CombinedDPS > 0); near(st.stats.CombinedDPS, row(n, "Hit DPS")); near(m.dps, st.stats.CombinedDPS); near(m.life, row(n, "Total Life"), 1); near(st.stats.AverageHit, row(n, "Average Damage"));
  assert.match(m.name, /Sniper/); assert.equal(m.count, 1); assert.equal(m.unknown, undefined);
  assert.ok(!n.rows.slice(n.rows.findIndex((r) => r.label === "Player")).some((r) => /DPS/.test(r.label)), JSON.stringify(n.rows));
});
test("how many there are can be set, costs Spirit, and is kept in the code", async () => {
  const one = await build("Witch", "Infernalist", "Skeletal Sniper"), three = await s.tool("studio_gem", { group: 1, count: 3 }).then(() => s.api("state"));
  assert.equal(three.minion.count, 3); near(three.minion.total, three.minion.dps * 3, 0.5); assert.ok(three.stats.SpiritUnreserved < one.stats.SpiritUnreserved);
  assert.equal((await s.api("load", { xml: (await s.api("export")).xml, name: "again" })).minion.count, 3);
  await assert.rejects(s.api("gem", { group: 1, count: 0 }), /count/);
});
test("a skill with a limit of minions tells the limit", async () => {
  const m = (await build("Witch", "Infernalist", "Raise Zombie")).minion; assert.equal(m.limit, row({ rows: [...(await s.tool("studio_numbers")).rows.filter((r) => /Limit/.test(r.label)), { label: "Player" }] }, "Active Minion Limit")); assert.equal(m.count, m.limit);
});
test("which skill the minion uses can be chosen", async () => {
  const st = await build("Witch", "Infernalist", "Skeletal Sniper"), m = st.minion; assert.ok(m.skills.length > 1, JSON.stringify(m)); assert.equal(m.skill, 1);
  const other = await s.tool("studio_main_skill", { group: 1, minion_skill: 2 }); assert.equal(other.minion.skill, 2); assert.notEqual(other.stats.CombinedDPS, st.stats.CombinedDPS);
  await assert.rejects(s.api("main_skill", { group: 1, minion_skill: 99 }), /minion/);
});
test("supports, items and passives are ranked by what they do to the minion", async () => {
  const st = await build("Witch", "Infernalist", "Skeletal Sniper"), was = st.stats.CombinedDPS;
  const g = await s.tool("studio_suggest_gems", { group: 1 }), top = g.results[0]; near(g.dps, was); assert.ok(top.dps > was);
  const on = await s.api("gem", { group: 1, add: top.name }); near(on.stats.CombinedDPS, top.dps, 0.5);
  const p = await s.tool("studio_plan", { goal: "dps", points: 10, seconds: 8 }); assert.ok(p.after.CombinedDPS > p.before.CombinedDPS, p.note);
  const t = await s.api("try_item", { text: "Rarity: RARE\nTest\nLunar Amulet\n--------\nMinions deal 50% increased Damage" }); assert.ok(t.slots[0].after.CombinedDPS > t.before.CombinedDPS);
  assert.ok((await s.tool("studio_summary")).skills.some((x) => x.stats.CombinedDPS > 0));
});
test("a build that hits by itself has no minion, and its numbers are the ones of PoB", async () => {
  const st = await s.api("load", { xml: fixture("affinity-lv95.xml"), name: "x" }); assert.equal(st.minion, undefined); assert.ok(st.stats.CombinedDPS > 0);
});
