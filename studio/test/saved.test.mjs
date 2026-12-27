// Saved builds shown as cards, and the page in English
import assert from "node:assert/strict";
import vm from "node:vm";
import { after, before, test } from "node:test";
import { fixture, start } from "./harness.mjs";

let s; before(async () => { s = await start(); }); after(() => s.stop());
const THAI = /[\u0e00-\u0e7f]/;

test("a saved build says who it is without being opened", async () => {
  const open = await s.api("load", { xml: fixture("master-at-arms.xml"), name: "x" });
  await s.api("save", { name: "One & two" });
  await s.api("new", { class: "Witch" });
  const [card, ...rest] = await s.api("build_cards"), worn = (slot) => open.items.find((i) => i.slot === slot);
  assert.equal(rest.length, 0);
  assert.deepEqual([card.name, card.class, card.ascendancy, card.level, card.tree], ["One & two", open.class, open.ascendancy, open.level, open.tree]);
  assert.ok(Math.abs(card.stats.CombinedDPS - open.stats.CombinedDPS) < 1 && Math.abs(card.stats.TotalEHP - open.stats.TotalEHP) < 1, "the numbers of the save");
  assert.deepEqual([card.armour.name, card.armour.base, card.armour.rarity], [worn("Body Armour").name, worn("Body Armour").base, worn("Body Armour").rarity]);
  assert.equal(card.weapon?.name, worn("Weapon 1")?.name);
  assert.ok(open.skills[open.main_skill - 1].startsWith(card.skill), `${card.skill} is the main skill`);
  assert.ok(card.at > 1.7e9);
  assert.deepEqual(await s.api("builds"), ["One & two"], "the names alone, as before");
});

test("the page comes in English when asked, and Thai otherwise", async () => {
  const get = async (p, lang) => (await fetch(s.url + p, { headers: lang ? { cookie: `x=1; studio_lang=${lang}` } : {} })).text();
  const [th, en, thJs, enJs] = await Promise.all([get("/"), get("/", "en"), get("/app.js"), get("/app.js", "en")]);
  assert.match(th, /<html lang="th">/); assert.match(th, THAI); assert.match(en, /<html lang="en">/);
  const left = [en, enJs].flatMap((t) => t.split("\n").filter((l) => THAI.test(l)).map((l) => l.match(/.{0,30}[\u0e00-\u0e7f]+.{0,30}/)[0]));
  assert.deepEqual(left, [], "Thai left in the English page");
  new vm.Script(enJs); // the page's own code still parses
  const holes = (t) => t.split("${").length; assert.equal(holes(enJs), holes(thJs));
  assert.equal(await get("/app.js", "xx"), thJs);
});
