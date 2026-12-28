// Several builds open at once: every tab has its own engine, and every chat works in its own tab
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fixture, start } from "./harness.mjs";

let s; before(async () => { s = await start(); }); after(() => s.stop());
const XML = fixture("affinity-lv95.xml");
const at = (tab) => async (name, args = {}) => { const r = await s.post(`/api/${name}?tab=${tab}`, args), v = await r.json(); if (v.error) throw new Error(v.error); return v; };
const see = async (q = "") => (await fetch(`${s.url}/api/view${q}`)).json();
// A chat of its own, as Claude or Codex opens one
const chat = async (name) => {
  const hi = await s.post("/mcp", { jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name } } }), id = hi.headers.get("mcp-session-id");
  const f = async (tool, args = {}) => { const { result: r } = await (await s.post("/mcp", { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "studio_" + tool, arguments: args } }, { "mcp-session-id": id })).json(); if (r.isError) throw new Error(r.content[0].text); return JSON.parse(r.content[0].text); };
  return Object.assign(f, { id });
};
beforeEach(async () => { const { tabs } = await see(); for (const t of tabs.slice(1)) await s.api("close_tab", { id: t.id }); await see(); });

test("a second tab holds another build, with its own undo; the first stays as it was", async () => {
  const one = await s.api("load", { xml: XML, name: "one" }), { id } = await s.api("open_tab"), two = at(id);
  assert.equal((await two("state")).points.used, 0);
  await two("new", { class: "Monk", level: 40 }); await two("level", { level: 50 });
  const now = await s.api("state"); assert.equal(now.name, "one"); assert.equal(now.undo, one.undo); assert.equal(now.stats.CombinedDPS, one.stats.CombinedDPS);
  assert.equal((await two("undo")).level, 40);
  assert.deepEqual((await see()).tabs.map((t) => t.id), [(await see()).tab, id]);
});
test("a tab can start as a copy of the open build", async () => {
  const one = await s.api("load", { xml: XML, name: "one" }), { id } = await s.api("open_tab", { copy: true }), two = await at(id)("state");
  assert.equal(two.stats.CombinedDPS, one.stats.CombinedDPS); assert.deepEqual(two.nodes, one.nodes);
});
test("two tabs compute at the same time", async () => {
  await s.api("load", { xml: XML, name: "one" }); const { id } = await s.api("open_tab", { copy: true }); await at(id)("state");
  let done = false; const plan = s.api("plan", { goal: "dps", points: 5, seconds: 6 }).then((p) => { done = true; return p; });
  await at(id)("numbers"); assert.equal(done, false); assert.ok((await plan).after.CombinedDPS > 0);
});
test("a chat keeps the tab it began in, whatever the page shows then, and can choose another", async () => {
  await s.api("load", { xml: XML, name: "one" }); const first = (await see()).tab, a = await chat("claude"), b = await chat("claude");
  assert.equal((await a("state")).tab.id, first);
  const { id } = await s.api("open_tab"); await see(`?tab=${id}`);
  assert.equal((await a("state")).tab.id, first); assert.equal((await b("state")).tab.id, id);
  await b("new", { class: "Witch" }); assert.equal((await a("state")).name, "one");
  const l = await a("tabs", { use: id }); assert.equal(l.yours, id); assert.equal((await a("state")).class, "Witch");
  await assert.rejects(a("tabs", { use: 999 }), /tab/);
  assert.deepEqual((await see()).tabs.map((t) => t.chats.length), [0, 2]);
});
test("a chat opens a tab for itself and the page's build stays", async () => {
  await s.api("load", { xml: XML, name: "one" }); const a = await chat("codex"); await see();
  const l = await a("tabs", { open: true }); assert.equal(l.tabs.length, 2); await a("load", { xml: XML, name: "theirs" });
  assert.equal((await s.api("state")).name, "one"); assert.equal((await a("state")).name, "theirs");
});
test("a chat whose tab was closed is told, and changes no other build", async () => {
  const a = await chat("claude"), { id } = await s.api("open_tab"); await a("tabs", { use: id }); await s.api("close_tab", { id });
  await assert.rejects(a("level", { level: 3 }), /closed/); const { tab } = await see(); assert.equal((await a("tabs", { use: tab })).yours, tab); await a("state");
});
test("the player can move a chat to another tab", async () => {
  await see(); const a = await chat("claude"); await a("state"); const { id } = await s.api("open_tab");
  assert.ok((await s.api("agents")).clients.some((c) => c.session === a.id && c.tab !== id));
  await s.api("move_chat", { session: a.id, tab: id }); assert.equal((await a("state")).tab.id, id);
});
test("four tabs at most, the last one stays, and a closed one comes back", async () => {
  const ids = []; for (let i = 0; i < 3; i++) ids.push((await s.api("open_tab")).id);
  await assert.rejects(s.api("open_tab"), /4 tabs/);
  await at(ids[0])("load", { xml: XML, name: "mine" }); await s.api("close_tab", { id: ids[0] });
  const v = await see(); assert.equal(v.closed, "mine"); assert.equal((await see(`?tab=${ids[0]}`)).gone, true);
  const back = await s.api("open_tab", { closed: true }); assert.equal((await at(back.id)("state")).name, "mine"); assert.equal((await see()).closed, null);
  for (const t of (await see()).tabs.slice(1)) await s.api("close_tab", { id: t.id });
  await assert.rejects(s.api("close_tab", { id: (await see()).tab }), /last/);
});
test("with changes by agents turned off a chat can look at a tab but open none", async () => {
  const a = await chat("claude"); await s.api("allow_agents", { edits: false });
  try { assert.ok((await a("tabs")).tabs.length); await assert.rejects(a("tabs", { open: true }), /turned off/); } finally { await s.api("allow_agents", { edits: true }); }
});
test("the page hears of a new tab at once", async () => {
  const v = await see(), wait = see(`?tab=${v.tab}&since=${v.rev}&pulse=${v.pulse}`), t = Date.now(); await s.api("open_tab");
  const w = await wait; assert.ok(Date.now() - t < 5000); assert.equal(w.tabs.length, 2); assert.equal(w.rev, v.rev); assert.equal(w.state, undefined);
});
test("tabs and the chats in them are kept over a restart, asleep until used", async () => {
  await s.api("load", { xml: XML, name: "one" }); const a = await chat("claude"), { id } = await s.api("open_tab"); await at(id)("load", { xml: XML, name: "two" }); await a("tabs", { use: id });
  await s.restart(); const v = await see();
  assert.deepEqual(v.tabs.map((t) => [t.name, t.awake]), [["one", true], ["two", false]]);
  assert.equal((await a("state")).name, "two"); assert.equal((await see()).tabs[1].awake, true);
});
