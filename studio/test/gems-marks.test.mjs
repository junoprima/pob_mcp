import { test } from "node:test";
import assert from "node:assert/strict";
import { INFERNAL_STEP, SANDBLAST, near, s } from "./case.mjs";

// ---------- 9
const suggest = (group, more = {}) => s.tool("studio_suggest_gems", { group, ...more });
test("gems 9.4: farming ranks area above plain damage", async () => {
  const [boss, farm] = [await suggest(4, { replace: 3 }), await suggest(4, { replace: 3, mode: "farm" })]; // Eviscerate: an area skill without an area support
  assert.equal(boss.mode, "boss");
  const place = (r, name) => r.results.findIndex((x) => x.name === name);
  assert.equal(place(boss, "Magnified Area II"), -1); assert.ok(place(farm, "Magnified Area II") >= 0, farm.results.map((x) => x.name).join());
  assert.equal(typeof farm.results[0].stats.Targets, "number");
  await assert.rejects(suggest(SANDBLAST, { mode: "party" }), /mode/);
});
test("gems 9.5: what PoB gives no number for is marked, not shown as worth 0", async () => {
  const at = async (group, name) => (await suggest(group)).current.find((c) => c.name === name);
  for (const [group, name] of [[SANDBLAST, "Stun II"], [INFERNAL_STEP, "Ancestral Call II"], [3, "Eroding Sands"]]) {
    const c = await at(group, name); assert.equal(c.counted, false, name); assert.ok(c.warnings.some((w) => w.kind === "not_counted" && w.text.length > 20), name);
  }
  assert.ok((await at(SANDBLAST, "Stun II")).warnings.some((w) => /Heavy Stun/.test(w.text) && /Sand of the Dunes/.test(w.text)));
  assert.equal((await at(SANDBLAST, "Rageforged II")).counted, true);
});
