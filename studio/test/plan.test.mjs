import { test } from "node:test";
import assert from "node:assert/strict";
import { GIANTS_BLOOD, SANDBLAST, near, s } from "./case.mjs";

// ---------- 2
test("plan: a new point is spent, also with a respec beside it", async () => {
  for (const respec of [0, 8]) {
    const p = await s.tool("studio_plan", { goal: "balanced", points: 1, respec, seconds: 4 });
    assert.ok(p.add.length > 0, p.note);
    assert.equal(p.add.length - p.remove.length, 1);
    assert.equal(p.points_left, 0);
    assert.ok(!p.remove.includes(GIANTS_BLOOD));
    const done = await s.tool("studio_apply_plan");
    assert.equal(done.points.used, 122);
    near(done.stats.CombinedDPS, p.after.CombinedDPS, 1); near(done.stats.TotalEHP, p.after.TotalEHP, 1);
    await s.tool("studio_undo");
  }
});
test("plan: points go to the weapon set asked for", async () => {
  await s.tool("studio_main_skill", { group: SANDBLAST });
  const p = await s.tool("studio_plan", { goal: "dps", points: 2, respec: 2, weapon_set: 1, seconds: 4 });
  assert.ok(p.add.length > 0, p.note);
  assert.equal(p.weapon_set, 1);
  const was = await s.tool("studio_state"), done = await s.tool("studio_apply_plan");
  for (const id of p.add) assert.equal(done.weapon_sets[id], 1);
  for (const id of p.remove) assert.equal(was.weapon_sets[id], 1);
  assert.deepEqual(done.points.weapon_sets, [20, 18, 18]);
  assert.equal(done.points.main, 102);
  assert.equal(done.points.used, 123);
  assert.ok(done.stats.CombinedDPS > was.stats.CombinedDPS);
});
test("plan: a set the main skill does not use is refused, with the reason", async () => {
  await s.tool("studio_main_skill", { group: SANDBLAST });
  await assert.rejects(s.tool("studio_plan", { goal: "dps", points: 1, weapon_set: 3 }), /weapon set 1/);
  await assert.rejects(s.tool("studio_plan", { goal: "dps", points: 1, weapon_set: 4 }), /weapon_set/);
});
test("change and try take passives for one weapon set", async () => {
  const st = await s.tool("studio_state"), sets = st.weapon_sets, leaf = Object.keys(sets).filter((id) => sets[id] === 2).map(Number);
  let r; for (const id of leaf) { r = await s.tool("studio_try", { remove: [id] }); if (r.removed.length === 1) { r = id; break; } }
  await s.tool("studio_change", { remove: [r] });
  const back = await s.tool("studio_change", { add: [r], weapon_set: 2 });
  assert.equal(back.weapon_sets[r], 2); assert.deepEqual(back.points.weapon_sets, [18, 18, 18]);
});
