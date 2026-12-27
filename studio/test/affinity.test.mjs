// Every affinity PoB knows: read, counted by equipped items with its tag, and each bonus on from the item it needs.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fixture, start } from "./harness.mjs";

const XML = fixture("affinity-lv95.xml"), JEWEL = "Jewel 2491", s = {};
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
// PoB's own file, read here apart from the engine
const lua = fs.readFileSync(path.join(import.meta.dirname, "../../pob2/Data/Affinities.lua"), "utf8");
const ALL = [...lua.matchAll(/\["([^"]+ affinity)"\] = \{([\s\S]*?)\n\t\},/g)].map(([, name, body]) => ({ name: name.replace(/\b./g, (c) => c.toUpperCase()), tag: body.match(/\["tag"\] = "([^"]+)"/)[1], lines: [...body.matchAll(/^\t\t"((?:[^"\\]|\\.)*)",/gm)].map((m) => m[1]) }));
const TAGS = [...new Set(ALL.map((a) => a.tag))], GEAR = [["Helmet", "Viper Cap"], ["Body Armour", "Maji Platemail"], ["Gloves", "Knightly Mitts"], ["Boots", "Ornate Greaves"], ["Amulet", "Amber Amulet"], ["Ring 1", "Ruby Ring"], ["Ring 2", "Ruby Ring"], ["Belt", "Plate Belt"]];
const jewel = (names) => `Rarity: UNIQUE\nPale Sovereign's Demand\nDiamond\nImplicits: 0\n${names.map((n) => `Grants ${n}`).join("\n")}`;

// PoB reads this one without a word and makes no mod of it: not red there, but not counted either
const SILENT = "Curse Skills have +1 to Limit";

test("all 97 affinities: read, counted, and bonus n on with n items and not with n - 1", async () => {
  assert.equal(ALL.length, 97);
  const threes = []; for (let i = 0; i < ALL.length; i += 3) threes.push(ALL.slice(i, i + 3));
  // n items that carry every tag, none else on
  const tagged = (n) => { let id = 500; const items = GEAR.slice(0, n).map(([, base]) => `<Item id="${++id}">Rarity: RARE\nCase\n${base}\nImplicits: 0\n{tags:${TAGS.join(",")}}+1 to Strength</Item>`).join("");
    return XML.replace(/<Slot [^>]*\/>/g, "").replace(/(<Items[^>]*>)/, `$1${items}`).replace(/(<ItemSet [^>]*>)/g, `$1${GEAR.slice(0, n).map(([slot], i) => `<Slot itemId="${501 + i}" itemPbURL="" name="${slot}"/>`).join("")}`); };
  const seen = new Map(), reds = new Set();
  for (let n = 0; n <= GEAR.length; n++) {
    await s.api("load", { xml: tagged(n), name: "n" + n });
    for (const three of threes) {
      const d = await s.tool("studio_edit_item", { slot: JEWEL, text: jewel(three.map((a) => a.name)) });
      assert.equal(d.affinities.length, three.length, three.map((a) => a.name).join());
      three.forEach((want, i) => {
        const got = d.affinities[i]; assert.equal(got.name, want.name); assert.equal(got.tag, want.tag);
        assert.deepEqual(got.counts.map((c) => c.items), [n, n, n], `${want.name} with ${n}`);
        assert.deepEqual(got.lines.map((l) => [l.needs, l.text]), want.lines.map((t, k) => [k + 1, t]).filter(([, t]) => t));
        for (const l of got.lines) {
          if (l.status !== "not_counted") { assert.equal(l.status, l.needs <= n ? "active" : "inactive", `${want.name} ${l.needs} with ${n}`); assert.deepEqual(l.active_sets, l.needs <= n ? [1, 2, 3] : []); }
          const k = want.name + l.needs; if (seen.has(k)) assert.equal(seen.get(k) === "not_counted", l.status === "not_counted"); seen.set(k, l.status);
          // PoB paints a line it does not count red
          const red = d.lines.includes(`^xF05050${l.needs}: ${l.text}^7`); if (red) reds.add(k); if (l.text !== SILENT) assert.equal(red, l.status === "not_counted", `${k} ${l.text}`);
        }
      });
    }
  }
  const dead = [...seen.values()].filter((v) => v === "not_counted").length; assert.equal(seen.size, 484); assert.equal(reds.size, 102); assert.equal(dead, 103);
});
test("a bonus moves the numbers at the item it needs, not before", async () => {
  await s.api("load", { xml: XML, name: "case" }); await s.tool("studio_main_skill", { group: 2 });
  const ring = (tag) => `Rarity: RARE\nPlain\nRuby Ring\nImplicits: 0\n${tag}+1 to Strength`;
  await s.tool("studio_config", { set: { enemyFireResist: 0 } }); const free = (await s.tool("studio_equip_item", { slot: "Ring 1", text: ring("") })).stats.AverageHit;
  await s.tool("studio_config", { set: { enemyFireResist: 50 } }); assert.equal((await s.tool("studio_state")).stats.AverageHit, free, "5 fire items ignore resistance");
  const four = await s.tool("studio_equip_item", { slot: "Ring 2", text: ring("") }); assert.ok(four.stats.AverageHit < free * .8, "4 do not");
  assert.ok(four.affinity_lost.some((l) => l.text === "Hits Ignore enemy Fire Resistance" && l.set === 1 && l.items === 4 && l.needs === 5), JSON.stringify(four.affinity_lost));
  const back = await s.tool("studio_equip_item", { slot: "Ring 2", text: ring("{tags:fire}") }); assert.deepEqual(back.affinity_lost, []);
});
test("the state counts items for every weapon set and trying an item says what it would cost", async () => {
  await s.api("load", { xml: XML, name: "case" });
  const st = await s.tool("studio_state"), fire = st.affinities.find((a) => a.tag === "fire"); assert.deepEqual(fire.counts.map((c) => c.items), [6, 5, 7]); assert.equal(st.affinities.length, 3);
  await s.tool("studio_equip_item", { slot: "Ring 1", text: "Rarity: NORMAL\nIron Ring" }); const was = (await s.api("export")).xml;
  const t = await s.tool("studio_try_item", { slot: "Ring 2", text: "Rarity: NORMAL\nIron Ring" }); assert.ok(t.slots[0].affinity_lost.some((l) => l.text === "Hits Ignore enemy Fire Resistance" && l.set === 1)); assert.equal((await s.api("export")).xml, was);
});
