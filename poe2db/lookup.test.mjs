import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { lookup, parse, slug, text } from "./lookup.mjs";

const PAGE = `<div class="newItemPopup keystonePopup"><div class="lc">Resolute Technique</div><div class="implicitMod"><span>Accuracy</span> Rating is Doubled<br/>Never deal Critical Hits</div></div><div class="itemboximage">icon</div>
<div class="name">PassiveSkillsHash</div> <div class="value">44017</div>
<h5 class="card-header">Version history /1 </h5><table><tr><td><a>0.3.0</a></td><td><div>- Other skill changed</div><div>- Resolute Technique now doubles</div></td></tr></table>
<h5 class="card-header">Recommended Support Gems /1 </h5><table><tr><td>1</td><td><a href="x"><img/>Arcane Surge</a>, <a>Efficiency I</a></td></tr></table>`;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "poe2db-"));

test("parse keeps the text, id, own patch notes and supports", () => {
  const r = parse(PAGE, "Resolute Technique");
  assert.equal(r.text, "Resolute Technique\nAccuracy Rating is Doubled\nNever deal Critical Hits");
  assert.equal(r.passive_id, 44017);
  assert.deepEqual(r.history, [{ version: "0.3.0", changes: "- Resolute Technique now doubles" }]);
  assert.deepEqual(r.recommended_supports, ["Arcane Surge", "Efficiency I"]);
  assert.equal(parse("<html></html>", "x"), null);
});

test("slug drops apostrophes and cannot leave the site", () => {
  assert.equal(slug("Zealot's Oath"), "Zealots_Oath");
  assert.equal(slug("../../evil?x"), "..%2F..%2Fevil%3Fx");
  assert.equal(text("a&#39;b &amp; c\u200bd"), "a'b & cd");
  assert.equal(text("&lt;size:37&gt;{Spark}"), "Spark");
});

test("lookup caches pages, reports missing ones and errors apart", async () => {
  const cacheDir = tmp();
  let calls = 0;
  const get = async () => (calls++, new Response(PAGE));
  assert.equal((await lookup("Resolute Technique", { cacheDir, get })).passive_id, 44017);
  await lookup("Resolute Technique", { cacheDir, get });
  assert.equal(calls, 2); // us + th, then the cache
  assert.deepEqual(await lookup("Nope", { cacheDir, get: async () => new Response("", { status: 404 }) }), { name: "Nope", found: false });
  assert.match((await lookup("Down", { cacheDir, get: async () => new Response("", { status: 503 }) })).error, /503/);
});
