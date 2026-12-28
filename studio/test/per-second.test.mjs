// PoB shows some skills (Viper Strike, palms, traps) as damage per use, and makes CombinedDPS one average hit without its
// ailments: attack speed and poison were worth nothing in every ranking
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fixture, start } from "./harness.mjs";

let s; before(async () => { s = await start(); }); after(() => s.stop());
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(1, b * 0.002), `${a} is not ${b}`);
const row = (n, label) => parseFloat(n.rows.find((r) => r.label === label)?.value.replace(/,/g, ""));
const DAGGER = (...mods) => `Rarity: RARE\nTest\nGlass Shank\n--------\n${["Adds 20 to 40 Physical Damage", ...mods].join("\n")}`;
const viper = async (...mods) => {
  await s.api("new", { class: "Monk", ascendancy: "Invoker", level: 60 });
  await s.api("equip_item", { slot: "Weapon 1", text: DAGGER(...mods) });
  return s.api("gem", { add: "Viper Strike", main: true });
};

test("Viper Strike: hits per second and the poison are in its DPS", async () => {
  const st = await viper(), n = await s.tool("studio_numbers");
  const poison = row(n, "Total Damage per Poison"), hit = row(n, "Average Damage") * st.stats.HitRate;
  assert.ok(hit > 0 && poison > 0, JSON.stringify(n.rows)); assert.ok(st.stats.CombinedDPS > hit * 1.05, `${st.stats.CombinedDPS} is not more than the hits alone, ${hit}`);
});
test("attack speed and poison raise the DPS of Viper Strike, tried and worn alike", async () => {
  const was = (await viper()).stats.CombinedDPS;
  for (const mod of ["30% increased Attack Speed", "80% increased Magnitude of Poison you inflict"]) {
    const r = await s.api("try_item", { text: DAGGER(mod) }), t = r.slots.find((x) => x.slot === "Weapon 1");
    assert.ok(t.after.CombinedDPS > was * 1.02, `${mod}: ${was} -> ${t.after.CombinedDPS}`); near(r.before.CombinedDPS, was);
    near((await viper(mod)).stats.CombinedDPS, t.after.CombinedDPS); await viper();
  }
});
test("a grenade, per second in PoB already, still counts by its cooldown", async () => {
  await s.api("new", { class: "Mercenary", ascendancy: "Witchhunter", level: 60 });
  await s.api("equip_item", { slot: "Weapon 1", text: "Rarity: RARE\nTest\nMakeshift Crossbow\n--------\nAdds 20 to 40 Physical Damage" });
  const st = await s.api("gem", { add: "Explosive Grenade", main: true }), hit = row(await s.tool("studio_numbers"), "Average Damage");
  assert.ok(st.stats.HitRate < 1); assert.ok(Math.abs(st.stats.CombinedDPS - hit * st.stats.HitRate) < hit * 0.01, `${st.stats.CombinedDPS}: ${hit} x ${st.stats.HitRate}`);
});
test("a skill that PoB shows per second keeps its number", async () => {
  near((await s.api("load", { xml: fixture("affinity-lv95.xml"), name: "x" })).stats.CombinedDPS, 1122760.87);
});
