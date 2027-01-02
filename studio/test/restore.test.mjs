// What the player set stays set, whatever puts the build back: a preview, a failure, undo, a file, a new start of the program.
// The views are compared and not only the XML: a value left out of the XML is gone from both sides of such a comparison.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const PALE = fixture("affinity-lv95.xml"), ARMS = fixture("master-at-arms.xml"), s = {};
const FIREBALL = '<Skill enabled="true" mainActiveSkill="1" label="" slot="" includeInFullDPS="false"><Gem enabled="true" count="1" enableGlobal1="true" enableGlobal2="true" level="1" quality="0" skillId="FireballPlayer" nameSpec="Fireball" variantId="Fireball" gemId="Metadata/Items/Gems/SkillGemFireball"/></Skill>';
let mage;
const t = (name, args) => s.tool("studio_" + name, args), set = (o) => t("config", { set: o }), xml = async () => (await s.api("export")).xml, load = (x, name = "mage") => s.api("load", { xml: x, name });
before(async () => {
  Object.assign(s, await start()); await t("new", { class: "Sorceress", level: 20 });
  mage = (await xml()).replace(/<SkillSet([^>]*?)\/?>(?:\s*<\/SkillSet>)?/, `<SkillSet$1>${FIREBALL}</SkillSet>`);
  await load(ARMS, "arms"); await s.api("save", { name: "arms" });
});
after(async () => { await s.stop?.(); });
const MINE = { enemyIsBoss: "None", enemyLevel: 82, enemyFireResist: 0, enemyChaosResist: 0, multiplierRage: 0, conditionEnemyShocked: false, companionInPresence: false, enemyColdResist: 7 };
beforeEach(async () => { await load(mage); await set(MINE); });

// value, or undefined when it is not set
const value = async (id) => (await t("config", { query: id })).options.find((o) => o.id === id).value;
const input = (x, id) => x.match(new RegExp(`<Input[^>]*name="${id}"[^>]*>`))?.[0].match(/(?:number|boolean|string)="[^"]*"/)[0];
const views = async () => { const { undo, ...state } = await t("state"); return { state, config: await t("config"), all: await t("config", { query: "enemy" }), summary: await t("summary"), numbers: await t("numbers"), quests: await t("quests"), tabs: await t("tabs") }; };
const same = (now, was, what) => { for (const k of Object.keys(was)) assert.deepEqual(now[k], was[k], `${what}: ${k}`); };
const pinnacle = async () => { const { stats: { CombinedDPS, AverageHit, TotalEHP } } = await set({ enemyIsBoss: "Pinnacle" }); return { CombinedDPS, AverageHit, TotalEHP }; };
// Runs what puts the build back, then sees that nothing moved, and that the numbers against another enemy are those of a build it was not done to
async function keeps(what, f) {
  const was = await views(), x = await xml(); await f(); same(await views(), was, what); assert.equal(await xml(), x, what);
  const now = await pinnacle(); await load(mage); await set(MINE); assert.deepEqual(now, await pinnacle(), `${what}: numbers against a Pinnacle boss`);
}

test("the value set is the value loaded, with the numbers it gives against another enemy", async () => {
  const cases = [["None", "enemyFireResist", 0], ["None", "enemyFireResist", 7], ["None", "enemyFireResist", -20], ["Pinnacle", "enemyFireResist", 0], ["Pinnacle", "enemyFireResist", 50], ["Boss", "enemyFireResist", 30], ["Pinnacle", "enemyChaosResist", 0], ["None", "enemySpeed", 700], ["None", "enemySpeed", 0], ["None", "enemyLevel", 20], ["None", "multiplierRage", 0], ["None", "multiplierRage", 10],
    ["None", "multiplierCurrentLifePercentage", 0], ["None", "multiplierCurrentLifePercentage", 100], ["None", "conditionEnemyShocked", false], ["None", "conditionEnemyShocked", true], ["None", "companionInPresence", false], ["None", "companionInPresence", true], ["None", "resistancePenalty", 0], ["None", "resistancePenalty", -60]];
  const lost = [];
  for (const [boss, id, v] of cases) {
    const other = boss === "None" ? "Pinnacle" : "None", nums = ({ stats }) => [stats.CombinedDPS, stats.AverageHit, stats.TotalEHP];
    await load(mage); await set({ enemyIsBoss: boss }); await set({ [id]: v }); const x = await xml(), here = nums(await t("state")), there = nums(await set({ enemyIsBoss: other })), kept = await value(id);
    await load(x); const got = [await value(id), nums(await t("state")), nums(await set({ enemyIsBoss: other })), await value(id)];
    if (JSON.stringify(got) !== JSON.stringify([v, here, there, kept])) lost.push([boss, id, v, got]);
  }
  assert.deepEqual(lost, []);
});
test("zero, false, not set and empty are four things", async () => {
  await load(mage); const bare = await xml(); assert.equal(input(bare, "enemyFireResist"), undefined); assert.equal(input(bare, "conditionEnemyShocked"), undefined);
  await load(bare); await set({ enemyIsBoss: "None" }); assert.equal(await value("enemyFireResist"), undefined); // not set does not turn into 0
  await set({ enemyFireResist: 0, conditionEnemyShocked: false }); const x = await xml(); assert.equal(input(x, "enemyFireResist"), 'number="0"'); assert.equal(input(x, "conditionEnemyShocked"), 'boolean="false"'); assert.equal(input(x, "enemyColdResist"), undefined);
  for (const bad of ["", "0", false]) await assert.rejects(set({ enemyColdResist: bad }), /is a number/); await assert.rejects(set({ conditionEnemyShocked: 0 }), /is true or false/);
  assert.equal(await xml(), x); assert.equal(await value("enemyFireResist"), 0); assert.equal(await value("enemyColdResist"), undefined);
});
test("a config set that is not in use keeps its values, whatever the one in use has", async () => {
  const two = mage.replace(/<Config[\s>][\s\S]*?<\/Config>/, '<Config activeConfigSet="1"><ConfigSet id="1" title="Boss"><Input name="enemyIsBoss" string="Pinnacle"/></ConfigSet><ConfigSet id="2" title="Map"><Input name="enemyIsBoss" string="None"/><Input name="enemyFireResist" number="0"/><Input name="enemyColdResist" number="50"/><Input name="enemyChaosResist" number="0"/><Input name="conditionEnemyShocked" boolean="false"/><Input name="companionInPresence" boolean="false"/></ConfigSet></Config>');
  assert.notEqual(two, mage); await load(two); await t("line_up", { builds: [{ saved: "arms" }] }); const x = await xml(), map = x.match(/<ConfigSet[^>]*id="2"[\s\S]*?<\/ConfigSet>/)[0];
  assert.deepEqual(["enemyIsBoss", "enemyFireResist", "enemyColdResist", "enemyChaosResist", "conditionEnemyShocked", "companionInPresence"].map((id) => input(map, id)), ['string="None"', 'number="0"', 'number="50"', 'number="0"', 'boolean="false"', 'boolean="false"']);
  const use2 = (y) => y.replace('activeConfigSet="1"', 'activeConfigSet="2"'); await load(use2(two)); const was = await views(); await load(use2(x)); same(await views(), was, "the other set");
});
for (const config of ["same", "enemy", "own"]) test(`three previews with config ${config}, good builds and bad ones mixed`, async () => {
  await keeps(config, async () => {
    const line = () => t("line_up", { config, builds: [{ saved: "arms" }, { code: "nonsense", name: "bad" }, { xml: PALE, name: "pale" }, { xml: mage.slice(0, -300), name: "cut" }] });
    const r = await line(); assert.deepEqual(r.builds.map((b) => !!b.error), [false, false, true, false, true]); for (let i = 0; i < 2; i++) assert.deepEqual(await line(), r);
  });
});
test("a full build keeps class, ascendancy, skills, items and quests through a preview", async () => {
  for (const [x, name] of [[PALE, "pale"], [ARMS, "arms"]]) {
    await load(x, name); await set({ enemyIsBoss: "None", enemyFireResist: 0, multiplierRage: 0 }); const was = await views(); assert.ok(was.state.ascendancy && was.state.items.length && was.state.groups.length);
    await t("line_up", { builds: [{ xml: mage, name: "mage" }, { code: "nonsense" }] }); same(await views(), was, name);
  }
});
test("nothing but builds that cannot be read", () => keeps("bad only", () => t("line_up", { builds: [{ code: "nonsense", name: "bad" }] })));
test("compare, and one that fails", () => keeps("compare", async () => { await t("compare", { xml: PALE, name: "pale" }); await assert.rejects(t("compare", { xml: mage.slice(0, -300) })); }));
test("a change that fails, and flasks of a build that has none", () => keeps("failures", async () => { await assert.rejects(set({ enemyFireResist: "x" })); await assert.rejects(s.api("copy_flasks", { xml: mage })); }));
test("undo", () => keeps("undo", async () => { await t("level", { level: 60 }); await t("undo"); }));
test("a saved build", () => keeps("saved", async () => { await s.api("save", { name: "mage" }); await load(ARMS, "arms"); await s.api("open_saved", { name: "mage" }); }));
test("a client that goes away in the middle", () => keeps("gone", async () => {
  const gone = new AbortController(), asked = fetch(s.url + "/api/line_up", { method: "POST", headers: { "content-type": "application/json" }, signal: gone.signal, body: JSON.stringify({ builds: Array(6).fill({ xml: PALE, name: "pale" }) }) });
  setTimeout(() => gone.abort(), 300); await assert.rejects(asked, { name: "AbortError" });
}));
test("a new start of the program", () => keeps("restart", () => s.restart()));
test("the program killed in the middle of a preview", () => keeps("killed", async () => {
  const asked = s.api("line_up", { builds: Array(6).fill({ xml: PALE, name: "pale" }) }).then(() => "finished", () => "cut off");
  await new Promise((ok) => setTimeout(ok, 300)); await s.restart(); assert.equal(await asked, "cut off");
}));
