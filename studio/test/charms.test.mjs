import { test } from "node:test";
import assert from "node:assert/strict";
import { near, s } from "./case.mjs";

// The body armour of this build, Pragmatism, "Grants Wildwood Empowerment Bonuses based on your Charms"
test("charms: base charms are ranked beside the uniques, with the bonus Pragmatism gives for each", async () => {
  const r = await s.tool("studio_uniques", { slot: "Charm 1", goal: "ehp" }), row = (n) => r.results.find((x) => x.name === n);
  const amethyst = row("Amethyst Charm"), cat = row("The Black Cat");
  assert.ok(cat.unique && !amethyst.unique);
  assert.deepEqual(amethyst.grants, [{ text: "+20% to Chaos Resistance", counted: true }, { text: "5% less Chaos Damage taken", counted: true }]);
  assert.ok(cat.grants.length);
  assert.ok(amethyst.ehp > r.ehp, `${amethyst.ehp} > ${r.ehp}`);
  const before = (await s.tool("studio_state")).stats, after = (await s.tool("studio_equip_item", { slot: "Charm 1", text: amethyst.text })).stats;
  near(after.TotalEHP, amethyst.ehp, 1); assert.ok(after.ChaosResist > before.ChaosResist);
});
test("charms: the same charm a second time adds nothing, and says so", async () => {
  const text = "Rarity: NORMAL\nAmethyst Charm";
  await s.tool("studio_equip_item", { slot: "Charm 1", text });
  const r = await s.tool("studio_uniques", { slot: "Charm 2", goal: "ehp", query: "amethyst" }), again = r.results.find((x) => x.name === "Amethyst Charm");
  assert.equal(again.already, true); near(again.ehp, r.ehp, 1);
});
test("charms: the build says that its armour uses charms and how many fit", async () => {
  assert.deepEqual((await s.tool("studio_state")).charms, { limit: 6, from: "Pragmatism" });
});
test("charms: other slots list uniques only", async () => {
  const r = await s.tool("studio_uniques", { slot: "Ring 1" });
  assert.ok(r.results.length && r.results.every((x) => x.unique && !x.grants));
});
