import assert from "node:assert/strict";
import test from "node:test";
import { layout, render } from "./make-report.mjs";

const tree = { constants: { orbitRadii: [0, 100], orbitAnglesByOrbit: [[0], [0, Math.PI / 2]] }, groups: [{ x: 10, y: 20 }], nodes: {
  1: { group: 1, orbit: 0, orbitIndex: 0, name: "A", connections: [{ id: 2 }] }, 2: { group: 1, orbit: 1, orbitIndex: 1, name: "<b>B", stats: ["+1"], connections: [] } } };

test("nodes sit where PoB draws them", () => assert.deepEqual([layout(tree).get(2).x, layout(tree).get(2).y], [110, 20]));
test("the page marks changes, computes gains and escapes text", () => {
  const h = render({ title: "<script>x", stats: [{ label: "DPS", before: 100, after: 150 }, { label: "Cold (%)", before: 62, after: 75 }], steps: [], allocated: [1], add: [2] }, tree);
  assert.match(h, /class="add" cx="110"/); assert.match(h, /\+50\.0%/); assert.match(h, /<td>\+13<\/td>/);
  assert.doesNotMatch(h, /<script>x|<b>B/);
});
