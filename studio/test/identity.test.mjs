// A build that does not say who it is, or says two things, gets an error in its row of a line-up; PoB would make it a Ranger.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

const ARMS = fixture("master-at-arms.xml"), s = {}; let mage, tree;
const load = (xml, name) => s.api("load", { xml, name }), line = async (builds) => (await s.tool("studio_line_up", { builds, config: "own" })).builds;
before(async () => {
  Object.assign(s, await start()); await s.tool("studio_new", { class: "Sorceress", ascendancy: "Stormweaver", level: 40 }); mage = (await s.api("export")).xml; tree = mage.match(/<Tree[\s>][\s\S]*?<\/Tree>/)[0]; await load(ARMS, "arms");
});
after(async () => { await s.stop?.(); });
const without = (re) => { const x = mage.replace(re, ""); assert.notEqual(x, mage, String(re)); return x; }, put = (a, b) => { const x = mage.replace(a, b); assert.notEqual(x, mage, String(a)); return x; };
const whole = async () => { const { undo, ...state } = await s.tool("studio_state"); return { state, summary: await s.tool("studio_summary"), xml: (await s.api("export")).xml }; };

test("no tree, or one that names no class, is an error of that build alone", async () => {
  const bare = '<PathOfBuilding2><Build level="20" className="Sorceress"/></PathOfBuilding2>', was = await whole(), [, good] = await line([{ xml: mage, name: "good" }]); assert.deepEqual([good.class, good.ascendancy, good.level], ["Sorceress", "Stormweaver", 40]);
  const bad = { "no Tree": put(tree, ""), "empty Tree": put(tree, '<Tree activeSpec="1"></Tree>'), "closed Tree": put(tree, "<Tree/>"), bare, "no such tree in use": put('activeSpec="1"', 'activeSpec="7"'), "tree in use 0": put('activeSpec="1"', 'activeSpec="0"'),
    "no class": without(/ class(?:Internal)?Id="[^"]*"/g), "no passives and no link": put(tree, tree.replace(/ nodes="[^"]*"/, "").replace(/<URL>[\s\S]*?<\/URL>/, "")), "unknown tree": put(/treeVersion="[^"]*"/, 'treeVersion="9_9"') };
  const rows = await line(Object.entries(bad).slice(0, 8).map(([name, xml]) => ({ name, xml }))), last = await line([{ xml: bad["unknown tree"], name: "unknown tree" }, { xml: mage, name: "good" }]);
  assert.deepEqual([...rows.slice(1), last[1]].map((b) => [b.name, b.error_code, b.class, b.stats]), Object.keys(bad).map((n) => [n, "identity_missing", undefined, undefined]));
  for (const b of rows.slice(1)) assert.ok(b.error.length > 10 && !/studio:|traceback/.test(b.error), b.error);
  assert.deepEqual(last[2], good); assert.deepEqual(await whole(), was);
});
test("a file that names one class and has the tree of another", async () => {
  const was = await whole(), rows = await line([{ xml: put('className="Sorceress"', 'className="Ranger"'), name: "class" }, { xml: mage, name: "good" }, { xml: put('ascendClassName="Stormweaver"', 'ascendClassName="Chronomancer"'), name: "ascendancy" }, { xml: put('ascendClassName="Stormweaver"', 'ascendClassName="None"'), name: "none" }]);
  assert.deepEqual(rows.map((b) => b.error_code), [undefined, "identity_mismatch", undefined, "identity_mismatch", "identity_mismatch"]);
  assert.match(rows[1].error, /Ranger.*Sorceress/); assert.match(rows[3].error, /Chronomancer.*Stormweaver/); assert.equal(rows[2].class, "Sorceress"); assert.deepEqual(await whole(), was);
});
test("other errors have a code too", async () => {
  const rows = await line([{ code: "nonsense", name: "a" }, { saved: "no such build", name: "b" }, { xml: mage.slice(0, -300), name: "cut" }, { xml: put(/ classId="[^"]*" classInternalId="[^"]*"/, ' classId="99"'), name: "class 99" }]);
  assert.deepEqual(rows.slice(1).map((b) => b.error_code), ["unreadable", "unreadable", "not_loaded", "not_loaded"]);
});
test("what PoB reads without a doubt is still read", async () => {
  const fine = { "no names in Build": without(/ (?:className|ascendClassName)="[^"]*"/g), "only the old class number": without(/ classInternalId="[^"]*"/), "a tree outside Tree": put(tree, tree.replace(/<\/?Tree[^>]*>/g, "")), "only a link": without(/ nodes="[^"]*"/), "no activeSpec": without(/ activeSpec="[^"]*"/), "two trees": put(tree, tree.replace(/<Spec[\s\S]*<\/Spec>/, (x) => x + x).replace('activeSpec="1"', 'activeSpec="2"')) };
  for (const b of (await line(Object.entries(fine).map(([name, xml]) => ({ name, xml })))).slice(1)) assert.deepEqual([b.name, b.error, b.class], [b.name, undefined, "Sorceress"]);
});
test("a build on a tree PoB does not know leaves the open one in working order, on every way in", async () => {
  const was = await whole(), xml = put(/treeVersion="[^"]*"/, 'treeVersion="9_9"');
  for (const f of [() => s.tool("studio_compare", { xml }), () => s.api("copy_flasks", { xml }), () => load(xml, "unknown")]) { await assert.rejects(f, /PoB could not load this build/); assert.deepEqual(await whole(), was); }
  await s.tool("studio_level", { level: 90 }); await s.tool("studio_undo"); assert.deepEqual((await whole()).xml, was.xml);
});
