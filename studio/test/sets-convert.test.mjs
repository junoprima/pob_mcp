// Sets of gear in one build, and an old passive tree taken to the newest
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fixture, start } from "./harness.mjs";

let s; before(async () => { s = await start(); }); after(() => s.stop());
const older = (xml) => xml.replace(/treeVersion="1_0"/g, 'treeVersion="0_5"');
const armour = (v) => v.items.find((i) => i.slot === "Body Armour").name;

test("a copied set can be changed without touching the first", async () => {
  const was = await s.api("load", { xml: fixture("master-at-arms.xml"), name: "x" }), first = was.item_sets.find((x) => x.active).id;
  const copy = await s.api("item_set", { copy: true, name: "Try" }), second = copy.item_sets.find((x) => x.active);
  assert.deepEqual([second.name, copy.item_sets.length, copy.stats], ["Try", was.item_sets.length + 1, was.stats]);
  assert.equal(armour(await s.api("remove_item", { slot: "Body Armour" })), undefined);
  const back = await s.api("item_set", { id: first });
  assert.deepEqual([armour(back), back.stats, back.main_skill], [armour(was), was.stats, was.main_skill]);
  const left = await s.api("item_set", { remove: second.id });
  assert.deepEqual(left.item_sets, was.item_sets);
  if (left.item_sets.length === 1) await assert.rejects(s.api("item_set", { remove: first }), /last item set/);
});

test("converting an old tree is shown first, done on demand and undone", async () => {
  await s.api("new", { class: "Warrior", ascendancy: "Titan", level: 60 });
  const near = (await s.api("find", { query: "life" })).nodes.filter((n) => n.type === "Notable" && n.points > 0 && !n.ascendancy).slice(0, 3);
  await s.api("change", { add: near.map((n) => n.id) });
  const old = await s.api("load", { xml: older((await s.api("export")).xml), name: "old" });
  assert.equal(old.tree, "0_5"); assert.notEqual(old.latest_tree, "0_5");
  const seen = await s.api("try_convert_tree"), still = await s.api("state");
  assert.deepEqual([still.tree, still.nodes, still.stats], [old.tree, old.nodes, old.stats], "looking changes nothing");
  const now = await s.api("convert_tree");
  assert.equal(now.tree, old.latest_tree);
  assert.deepEqual([now.converted.kept, now.converted.after], [seen.kept, seen.after]); assert.deepEqual(now.stats, seen.after);
  assert.ok(seen.kept > 0); assert.deepEqual(seen.before, old.stats);
  const undone = await s.api("undo");
  assert.deepEqual([undone.tree, undone.nodes, undone.stats], [old.tree, old.nodes, old.stats]);
  await s.api("load", { xml: fixture("master-at-arms.xml"), name: "new" });
  await assert.rejects(s.api("try_convert_tree"), /already the newest/);
});

test("a build that cannot be opened leaves the one before it open, and the next one opens", async () => {
  const xml = fixture("affinity-lv95.xml"), was = await s.api("load", { xml, name: "good" });
  await assert.rejects(s.api("load", { xml: older(xml), name: "a class this tree does not have" }), /could not load this build/);
  const now = await s.api("state"); assert.deepEqual([now.name, now.nodes, now.stats], [was.name, was.nodes, was.stats]);
  assert.deepEqual((await s.api("load", { xml, name: "again" })).stats, was.stats);
});

test("the same when nothing was open yet", async () => {
  const fresh = await start(), xml = fixture("affinity-lv95.xml");
  try {
    await assert.rejects(fresh.api("load", { xml: older(xml), name: "bad" }), /could not load this build/);
    assert.equal((await fresh.api("load", { xml, name: "good" })).name, "good");
  } finally { await fresh.stop(); }
});
