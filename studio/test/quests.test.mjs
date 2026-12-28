// The permanent rewards of quests are free passives of their own on the tree. A build that ticks none reads lower than the character.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const QUESTS = new Set("7753,7855,9654,14354,17386,22820,30762,34570,44745,46213,48343,49123,49308,52660,55625,57906,61559,61963,64768".split(","));
const FULL = fixture("affinity-lv95.xml"), XML = FULL.replace(/ nodes="([^"]*)"/g, (_, ids) => ` nodes="${ids.split(",").filter((id) => !QUESTS.has(id)).join(",")}"`), s = {}, LIFE = 17386, COLD = 34570, SPIRIT = 14354, FIRE_TATTOO = 7855, FIRE = 47471, STRENGTH = 28411;
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
const state = () => s.tool("studio_state"), xml = async () => (await s.api("export")).xml, taken = async (id) => (await s.tool("studio_quests")).rewards.find((r) => r.id === id).taken;

test("a build without any is told, with those its level can have", async () => {
  const st = await state(); assert.equal(st.quest_rewards.taken, 0); assert.ok(st.quest_rewards.missing >= 9);
  const was = await xml(), q = await s.tool("studio_quests"); assert.equal(await xml(), was);
  const life = q.rewards.find((r) => r.id === LIFE); assert.deepEqual([life.act, life.area, life.level, life.text, life.taken], ["Act 1", "Ogham Manor", 15, "+20 to maximum Life", false]);
  const tattoo = q.rewards.find((r) => r.id === FIRE_TATTOO); assert.deepEqual(tattoo.options.map((o) => o.effect), [STRENGTH, FIRE]); assert.equal(tattoo.options[1].text, "+5% to Fire Resistance");
  const levels = q.rewards.map((r) => r.level ?? 101); assert.deepEqual(levels, [...levels].sort((a, b) => a - b));
});
test("a build that has them says so", async () => {
  await s.api("load", { xml: FULL, name: "full" }); const q = (await state()).quest_rewards; assert.equal(q.taken, 16);
  const r = (await s.tool("studio_quests")).rewards; assert.equal(r.filter((x) => x.taken).length, 16); assert.ok(r.filter((x) => x.taken && x.options).every((x) => x.options.some((o) => o.effect === x.effect)));
});
test("a low character misses only what its acts gave", async () => {
  await s.tool("studio_level", { level: 20 }); assert.equal((await state()).quest_rewards.missing, 3);
  await s.tool("studio_level", { level: 1 }); assert.equal((await state()).quest_rewards.missing, 0);
});
test("taking them counts at once, costs no point, and is one undo step", async () => {
  const st = await state(), now = await s.tool("studio_quests", { set: { [LIFE]: true, [COLD]: true, [SPIRIT]: true } });
  assert.ok(now.stats.Life > st.stats.Life); assert.equal(now.stats.Spirit, st.stats.Spirit + 30); assert.equal(now.undo, st.undo + 1); assert.equal(now.points.used, st.points.used);
  assert.equal(now.quest_rewards.taken, 3); assert.ok(await taken(LIFE));
  const once = await xml(); await s.api("load", { xml: once, name: "again" }); assert.equal((await state()).stats.Life, now.stats.Life);
  await s.api("load", { xml: XML, name: "case" }); await s.tool("studio_quests", { set: { [LIFE]: true } }); const off = await s.tool("studio_quests", { set: { [LIFE]: false } }); assert.equal(off.stats.Life, st.stats.Life); assert.equal(off.quest_rewards.taken, 0);
  await s.tool("studio_undo"); assert.ok(await taken(LIFE)); await s.tool("studio_undo"); assert.equal((await state()).stats.Life, st.stats.Life);
});
test("they count in every weapon set, whatever set new points go to", async () => {
  const life = async () => (await s.tool("studio_summary")).weapon_sets.map((w) => w.stats.Life), was = await life();
  await s.tool("studio_quests", { set: { [LIFE]: true } }); (await life()).forEach((v, i) => assert.ok(v > was[i], `set ${i + 1}`));
});
test("a choice takes the option named, and can be changed", async () => {
  const st = await state(), over = async () => +(await xml()).match(/stat="FireResistOverCap" value="([^"]*)"/)[1], was = await over();
  await s.tool("studio_quests", { set: { [FIRE_TATTOO]: FIRE } }); assert.equal(await over(), was + 5);
  const str = await s.tool("studio_quests", { set: { [FIRE_TATTOO]: STRENGTH } }); assert.equal(await over(), was); assert.ok(str.stats.Str > st.stats.Str); assert.equal(str.quest_rewards.taken, 1);
  assert.equal((await s.tool("studio_quests")).rewards.find((r) => r.id === FIRE_TATTOO).effect, STRENGTH);
  const kept = await xml(); await s.api("load", { xml: kept, name: "again" }); assert.equal((await state()).stats.Str, str.stats.Str);
});
test("what cannot be is refused and nothing changes", async () => {
  const was = await xml();
  for (const set of [{ [FIRE_TATTOO]: true }, { [FIRE_TATTOO]: 1 }, { [LIFE]: 5 }, { 1: true }, { 46454: true }, {}]) await assert.rejects(s.tool("studio_quests", { set }), /quest reward|a choice|true or false/, JSON.stringify(set));
  assert.equal(await xml(), was);
});
test("a plan leaves them alone", async () => {
  await s.tool("studio_quests", { set: { [LIFE]: true, [COLD]: true } });
  const p = await s.tool("studio_plan", { goal: "ehp", points: 3, respec: 10, seconds: 3 }); assert.ok(p.remove.length && p.add.length); assert.ok(!p.remove.some((id) => id === LIFE || id === COLD)); await s.tool("studio_apply_plan"); assert.ok(await taken(LIFE)); assert.ok(await taken(COLD));
});
test("a tree from before they were on it says nothing", async () => {
  await s.tool("studio_new", { class: "Warrior", level: 50 }); assert.ok((await state()).quest_rewards.missing);
  const st = await s.tool("studio_load", { xml: (await xml()).replaceAll('treeVersion="1_0"', 'treeVersion="0_5"') }); assert.equal(st.tree, "0_5"); assert.equal(st.quest_rewards, undefined);
  await assert.rejects(s.tool("studio_quests"), /no quest rewards/);
});
