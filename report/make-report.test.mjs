import assert from "node:assert/strict";
import test from "node:test";
import { activeTree, layout, render } from "./make-report.mjs";

const tree = { constants: { orbitRadii: [0, 100], orbitAnglesByOrbit: [[0], [0, Math.PI / 2]] }, groups: [{ x: 10, y: 20 }], nodes: {
  1: { group: 1, orbit: 0, orbitIndex: 0, name: "A", connections: [{ id: 2 }] }, 2: { group: 1, orbit: 1, orbitIndex: 1, name: "<b>B", stats: ["+1"], connections: [] } } };

test("nodes sit where PoB draws them", () => assert.deepEqual([layout(tree).get(2).x, layout(tree).get(2).y], [110, 20]));
test("the page marks changes, computes gains and escapes text", () => {
  const h = render({ title: "<script>x", stats: [{ label: "DPS", before: 100, after: 150 }, { label: "Cold (%)", before: 62, after: 75 }], steps: [], allocated: [1], add: [2] }, tree);
  assert.match(h, /class="add" cx="110"/); assert.match(h, /\+50\.0%/); assert.match(h, />\+13</); assert.match(h, /class="fresh" d="M10 20L110 20"/);
  assert.doesNotMatch(h, /<script>x|<b>B/);
});
test("a build with several trees gives the active one", () => {
  const xml = '<Tree activeSpec="2"><Spec treeVersion="0_4" nodes="1,2"/><Spec nodes="3" treeVersion="1_0"/></Tree>';
  assert.deepEqual(activeTree(xml), { allocated: [3], tree_version: "1_0" });
  assert.throws(() => render({ title: "x" }, tree), /needs "stats"/);
});
test("a finger on the map can still scroll the page", () => assert.match(render({ title: "x", stats: [], steps: [], allocated: [1] }, tree), /#tree\{[^}]*touch-action:pan-y/));
