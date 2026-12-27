// Whether the build can keep going: what its skill costs and gets back, what it lacks to wear its gear, and PoB's own panel
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fixture, start } from "./harness.mjs";

let s; before(async () => { s = await start(); await s.api("load", { xml: fixture("affinity-lv95.xml"), name: "x" }); }); after(() => s.stop());
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= .02 * Math.max(1, Math.abs(b)), `${what}: ${a} is not ${b}`);
// What PoB itself writes in the build
const pob = async () => Object.fromEntries([...(await s.api("export")).xml.matchAll(/<PlayerStat ([^>]*)\/>/g)].map((m) => [m[1].match(/stat="([^"]*)"/)[1], +m[1].match(/value="([^"]*)"/)[1]]));
const skill = async (name) => { const st = await s.api("state"), v = await s.api("main_skill", { group: st.skills.indexOf(name) + 1 }); return [v.upkeep, await pob(), v]; };
const row = (u, pool) => u.pools.find((p) => p.pool === pool);

test("a skill that costs more mana than comes back says how long and how often it can be used", async () => {
  const [u, p, st] = await skill("Engage"), m = row(u, "Mana");
  near(m.size, p.ManaUnreserved, "size"); near(m.cost, p.ManaPerSecondCost, "cost"); near(m.regen, p.ManaRegenRecovery, "regen");
  near(m.net, p.ManaRegenRecovery + (p.ManaLeechGainRate || 0) - p.ManaPerSecondCost, "net"); near(m.lasts, p.ManaUnreserved / -m.net, "lasts");
  assert.equal(m.uses, Math.floor(p.ManaUnreserved / p.ManaCost)); assert.equal(st.stats.ManaLasts, m.lasts);
});
test("a skill that can go on for ever has no time", async () => {
  const [u, p, st] = await skill("Sandblast"), m = row(u, "Mana");
  assert.ok(p.ManaPerSecondCost > 0 && m.net > 0); assert.equal(m.lasts, undefined); assert.equal(st.stats.ManaLasts, undefined);
});
test("Life that only leech keeps up says how long it lasts without hitting", async () => {
  const [u, p] = await skill("Infernal Step"), l = row(u, "Life");
  assert.ok(p.LifeRegenRecovery < 0); assert.equal(l.lasts, undefined); near(l.leech, p.LifeLeechGainRate, "leech"); near(l.net, p.LifeRegenRecovery + p.LifeLeechGainRate, "net");
  near(l.idle, p.LifeUnreserved / -p.LifeRegenRecovery, "idle");
});
test("the weakest hit is the smallest of PoB's maximum hits", async () => {
  const [u, p] = await skill("Infernal Step"), all = ["Physical", "Fire", "Cold", "Lightning", "Chaos"].map((t) => p[t + "MaximumHitTaken"]);
  near(u.weakest_hit.amount, Math.min(...all), "hit"); near(p[u.weakest_hit.type + "MaximumHitTaken"], u.weakest_hit.amount, "its type");
});
test("a change after which mana runs out sooner says so, one that helps does not", async () => {
  await skill("Engage"); const group = (await s.api("state")).main_skill, gem = (level) => s.tool("studio_try_gem", { group, index: 1, level });
  const up = await gem(30); assert.ok(up.after.ManaLasts < up.before.ManaLasts); assert.deepEqual(up.runs_out, [{ pool: "Mana", before: up.before.ManaLasts, after: up.after.ManaLasts }]);
  assert.equal((await gem(1)).runs_out, undefined);
});
test("every number and warning of PoB's own panel can be read", async () => {
  await skill("Infernal Step"); const { rows } = await s.tool("studio_numbers"), get = (label) => rows.find((r) => r.label === label)?.value, p = await pob();
  near(+get("Total Life").replace(/,/g, ""), p.Life, "Life"); near(+(get("Life Recovery") ?? get("Life Regen")).replace(/,/g, ""), p.LifeRegenRecovery, "Life Recovery"); assert.ok(get("Phys Max Hit") && get("Movement Speed Modifier"));
  assert.ok(rows.every((r) => !/\^/.test(r.label + (r.value ?? "")))); assert.ok(rows.length > 30, rows.length);
});
test("gear the character cannot wear is named with what it lacks", async () => {
  await s.api("new", { class: "Witch", level: 90 }); assert.deepEqual((await s.api("state")).upkeep.lacks, []);
  const st = await s.api("equip_item", { slot: "Weapon 2", unique: "Chernobog's Pillar" }), [l] = st.upkeep.lacks, p = await pob();
  assert.deepEqual([l.attribute, l.have, l.need], ["Str", p.Str, p.ReqStr]); assert.match(l.by, /Chernobog's Pillar/);
  assert.ok(st.upkeep.warnings.some((w) => /Strength requirement/.test(w)), st.upkeep.warnings.join());
});
