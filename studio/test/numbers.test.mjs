import { test } from "node:test";
import assert from "node:assert/strict";
import { GIANTS_BLOOD, SANDBLAST, XML, near, s, xml } from "./case.mjs";

// ---------- 5
test("stats: average hit, burst, area radius, duration and hit rate", async () => {
  const { stats } = await s.tool("studio_main_skill", { group: SANDBLAST });
  for (const k of ["AverageHit", "AverageBurstDamage", "AreaOfEffectRadiusMetres", "Duration", "HitRate"]) assert.ok(stats[k] > 0, k);
  near(stats.AreaOfEffectRadiusMetres, 5.6); near(stats.Duration, 18.22); near(stats.HitRate, 6.67);
});
test("stats: giving up Primal Growth shows a smaller area", async () => {
  await s.tool("studio_main_skill", { group: SANDBLAST });
  const id = (await s.tool("studio_find", { query: "Primal Growth" })).nodes.find((n) => n.taken).id;
  const r = await s.tool("studio_try", { remove: [id] });
  assert.ok(r.after.AreaOfEffectRadiusMetres < r.before.AreaOfEffectRadiusMetres);
});

// ---------- 6
test("summary: every main skill and every weapon set at once, the page left alone", async () => {
  const rev = (await s.view()).rev, sum = await s.tool("studio_summary");
  assert.equal((await s.view()).rev, rev);
  const row = (group, set) => sum.skills.find((k) => k.group === group && k.weapon_set === set);
  near(row(1, 3).stats.CombinedDPS, 589674.64, 1); near(row(2, 1).stats.CombinedDPS, 427300.79, 1);
  assert.ok(row(3, 1) && row(3, 2) && row(3, 3)); // Sand of the Dunes works with every set
  assert.deepEqual(sum.weapon_sets.map((w) => w.set), [1, 2, 3]);
  assert.deepEqual(sum.weapon_sets.map((w) => Math.round(w.stats.BlockChance || 0)), [50, 0, 50]);
  for (const w of sum.weapon_sets) { for (const k of ["TotalEHP", "Life", "FireResist", "ChaosResist", "Str", "Dex", "Int"]) assert.equal(typeof w.stats[k], "number", k); assert.ok(w.weapons.length); }
  assert.ok(sum.config.length);
});

// ---------- 7
test("config: shows what the numbers assume, and changes it as one undo step", async () => {
  const c = await s.tool("studio_config");
  assert.equal(c.config.find((o) => o.id === "enemyIsBoss").value, "Pinnacle");
  const was = (await s.tool("studio_state")).stats, undo = (await s.tool("studio_state")).undo;
  const now = await s.tool("studio_config", { set: { enemyIsBoss: "None", conditionKilledRecently: false, multiplierRage: 10 } });
  assert.equal(now.undo, undo + 1);
  assert.notEqual(now.stats.CombinedDPS, was.CombinedDPS);
  const after = await s.tool("studio_config", { query: "killed recently" });
  assert.equal(after.options.find((o) => o.id === "conditionKilledRecently").value, false);
  near((await s.tool("studio_undo")).stats.CombinedDPS, was.CombinedDPS);
});
test("config: Rage, Surrounded and Fully Broken Armour can be found and set; a wrong value is refused", async () => {
  for (const [query, id] of [["rage", "multiplierRage"], ["surrounded", "conditionSurrounded"], ["armour broken", "conditionEnemyArmourBroken"], ["boss", "enemyIsBoss"]]) assert.ok((await s.tool("studio_config", { query })).options.some((o) => o.id === id), id);
  const was = await xml();
  for (const set of [{ multiplierRage: "many" }, { enemyIsBoss: "Kitava" }, { conditionSurrounded: 3 }, { nothing: true }]) await assert.rejects(s.tool("studio_config", { set }));
  assert.equal(await xml(), was);
});
test("config: results say which assumptions they were computed with", async () => {
  for (const r of [await s.tool("studio_try", { remove: [GIANTS_BLOOD] }), await s.tool("studio_plan", { goal: "dps", points: 1, seconds: 1 }), await s.tool("studio_state")]) assert.ok(r.config.some((o) => o.id === "enemyIsBoss" && o.value === "Pinnacle"));
});

// ---------- 8
test("compare: passives by weapon set, gems, items and numbers against another code", async () => {
  await s.tool("studio_main_skill", { group: SANDBLAST });
  const other = XML, st = await s.tool("studio_state"), set1 = +Object.keys(st.weapon_sets).find((id) => st.weapon_sets[id] === 1);
  assert.deepEqual((await s.tool("studio_compare", { xml: other })).same, true);
  const cut = await s.tool("studio_change", { remove: [set1] });
  await s.tool("studio_gem", { group: 2, index: 6, remove: true });
  await s.tool("studio_remove_item", { slot: "Belt" });
  const was = await xml(), r = await s.tool("studio_compare", { xml: other, name: "target" });
  assert.equal(r.same, false);
  assert.deepEqual(r.take.map((n) => n.id).sort(), cut.removed.sort());
  assert.ok(r.take.every((n) => n.name && Number.isInteger(n.weapon_set)));
  assert.deepEqual(r.refund, []);
  assert.deepEqual(r.gems.find((g) => g.skill === "Sandblast").add, ["Stun II"]);
  assert.equal(r.items.find((i) => i.slot === "Belt").other, "Molten Tenet");
  assert.ok(r.stats.some((x) => x.stat === "CombinedDPS" && x.now !== x.other));
  assert.equal(await xml(), was);
  await assert.rejects(s.tool("studio_compare", { code: "nonsense" }), /not a Path of Building code/);
  assert.equal(await xml(), was);
});

// ---------- 10
test("security: only this computer's own page and programs reach /mcp and /api", async () => {
  const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  for (const [path, body] of [["/mcp", list], ["/api/state", {}], ["/api/undo", {}]]) {
    assert.equal((await s.post(path, body)).status === 403, false);
    assert.notEqual((await s.post(path, body, { origin: s.url })).status, 403);
    for (const origin of ["https://evil.example", "null", "http://127.0.0.1:1", `https://127.0.0.1:${s.port}`, `http://127.0.0.1:${s.port}.evil.example`]) assert.equal((await s.post(path, body, { origin })).status, 403, `${path} ${origin}`);
  }
});
