// Every skill of the build, asked one by one: slow, so on two studios at once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

test("no skill is offered a Lineage support that another has", async () => {
  const two = []; for (let i = 0; i < 2; i++) two.push(await start()); let asked = 0;
  try {
    await Promise.all(two.map(async (s, half) => {
      await s.api("load", { xml: fixture("affinity-lv95.xml"), name: "case" });
      const st = await s.tool("studio_state"), used = new Set(st.groups.flatMap((g) => g.gems).filter((g) => g.lineage).map((g) => g.name)); assert.ok(used.has("Zerphi's Infamy") && used.has("Medved's Felling"));
      for (let group = 1 + half; group <= st.groups.length; group += 2) {
        const r = await s.tool("studio_suggest_gems", { group }).catch((e) => { assert.match(e.message, /no skill to support|no damage/); }); if (!r) continue; asked++;
        for (const x of [...r.results, ...r.not_counted, ...r.used_up]) assert.ok(!used.has(x.name), `${x.name} for ${r.skill}`);
      }
    }));
    assert.ok(asked >= 6, String(asked));
  } finally { for (const s of two) await s.stop(); }
});
