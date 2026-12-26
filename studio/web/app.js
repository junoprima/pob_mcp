"use strict";
const $ = (id) => document.getElementById(id), C = $("c"), g = C.getContext("2d");
const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
const GOLD = "#e0b566", ADD = "#5ee6b1", REM = "#ff7f6b", SETS = { 1: "#7db7ff", 2: "#d08cff", 3: "#ff9ecb" };
let nodes = new Map(), links = [], near = new Map(), treeId = null, quiet = null, art = null;
let S = null, plan = null, have = new Set(), add = new Set(), rem = new Set(), found = [], foundSet = new Set(), foundAt = -1;
let hover = null, path = new Set(), pathCut = false, spot = null, mine = 0, busy = false, first = true;
const born = new Map(), gone = new Map(); // node id -> time its animation starts

// ---------- small helpers
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const fmt = (v) => { v = +v || 0; const a = Math.abs(v); return a >= 1e6 ? (v / 1e6).toFixed(2) + "M" : v.toLocaleString("en-US", { maximumFractionDigits: a < 100 ? 1 : 0 }); };
const pct = (a, b) => (a ? `${b >= a ? "+" : ""}${((b - a) / Math.abs(a) * 100).toFixed(1)}%` : `+${fmt(b)}`);
const THAI = [
  [/does no damage in PoB|computes no damage/, "สกิลหลักยังไม่มีดาเมจใน PoB เลือกสกิลหลักหรือใส่อาวุธก่อน"],
  [/not a Path of Building code/, "โค้ดนี้ไม่ใช่บิลด์ PoE2 จาก Path of Building (ลิงก์เว็บใช้ไม่ได้ ต้องเป็นตัวโค้ด)"],
  [/could not load this build/, "PoB เปิดบิลด์นี้ไม่ได้"],
  [/Give points to spend/, "เลือกแต้มใหม่หรือแต้มที่จะย้ายก่อน"],
  [/no path, or it needs/, "PoB อัปโหนดนี้ไม่ได้ ไม่มีทางไปถึง หรือต้องใช้แต้ม weapon set"],
  [/There is no skill gem named/, "ไม่มีสกิลชื่อนี้ เลือกจากรายการได้"],
  [/No slot of this build/, "ไม่มีช่องที่ใส่ไอเทมนี้ได้"],
  [/engine stopped|failed inside/, "ตัวคำนวณหยุดทำงาน ปิดแล้วเปิด studio ใหม่"],
];
async function call(name, args = {}) {
  const r = await fetch("/api/" + name, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(args) });
  const v = await r.json().catch(() => ({ error: "โปรแกรมตอบกลับผิดรูปแบบ" }));
  if (!r.ok) throw Error(THAI.find(([en]) => en.test(v.error))?.[1] || v.error);
  return v;
}
let msgT;
function say(text, kind = "") { clearTimeout(msgT); $("msg").textContent = text || ""; $("msg").className = "glass " + kind; $("msg").hidden = !text; if (text && kind !== "wait") msgT = setTimeout(() => $("msg").hidden = true, kind === "bad" ? 9000 : 4000); }
async function run(text, f) {
  if (busy) return say("ยังคำนวณอยู่ รอให้เสร็จก่อนนะครับ", "wait");
  busy = true; mine++;
  const t = setTimeout(() => say(text, "wait"), 350);
  try { const done = await f(); clearTimeout(t); say(done); } catch (e) { clearTimeout(t); say(e.message, "bad"); }
  busy = false; setTimeout(() => mine--, 400);
}
function seg(id, value) {
  const all = [...$(id).children], set = (v) => { for (const b of all) { b.setAttribute("role", "radio"); b.setAttribute("aria-checked", b.dataset.v === v); } $(id).value = v; };
  all.forEach((b) => b.onclick = () => set(b.dataset.v)); set(value);
}

// ---------- artwork: atlases made by the server from PoB's own files
const atlas = new Map();
function sheet(file, mip) {
  const key = file + mip;
  if (!atlas.has(key)) { const img = new Image(); img.onload = draw; img.src = `/art/${treeId}/${file}/all/${mip}`; atlas.set(key, img); }
  const img = atlas.get(key);
  return img.complete && img.naturalWidth ? img : null;
}
async function loadArt() {
  const { files, classes } = await (await fetch("/art/" + treeId)).json();
  art = { at: new Map(), off: new Map(), classes, layers: new Map() };
  for (const [name, entries] of Object.entries(files)) {
    const file = name.replace(".dds.zst", ""), m = /^(skills|skills-disabled|group-background|jewel-sockets|ascendancy-background)_(\d+)_(\d+)_/.exec(file);
    if (!m) continue;
    const n = Math.max(...Object.values(entries).map((v) => Array.isArray(v) ? v[4] : v)); let cols = 1; while (cols * cols < n) cols++;
    for (const [k, v] of Object.entries(entries)) {
      const box = Array.isArray(v) ? v : [0, 0, +m[2], +m[3], v];
      (m[1] === "skills-disabled" ? art.off : art.at).set(k, { file, W: +m[2], H: +m[3], cols, x: box[0], y: box[1], w: box[2], h: box[3], n: box[4] - 1 });
    }
  }
  for (const [k, v] of art.at) if (v.file.startsWith("ascendancy-background")) art.layers.set(k, v);
}
const single = (name, mip) => { const a = art?.layers.get(name); return a && `/art/${treeId}/${a.file}/${a.n}/${mip}`; };
const bigs = new Map();
function big(name, mip) { const src = single(name, mip); if (!src) return null; if (!bigs.has(src)) { const i = new Image(); i.onload = draw; i.src = src; bigs.set(src, i); } const i = bigs.get(src); return i.complete && i.naturalWidth ? i : null; }
// Draws a picture centred at x, y; half = half its width in tree units
function sprite(ctx, a, x, y, half, scale) {
  if (!a) return false;
  let mip = 0; while (mip < 3 && (a.w >> (mip + 1)) >= half * 2 * scale) mip++;
  const img = sheet(a.file, mip); if (!img) return false;
  const W = Math.max(1, a.W >> mip), H = Math.max(1, a.H >> mip), f = 1 / (1 << mip), hh = half * a.h / a.w;
  ctx.drawImage(img, (a.n % a.cols) * W + a.x * f, Math.floor(a.n / a.cols) * H + a.y * f, a.w * f, a.h * f, x - half, y - hh, half * 2, hh * 2);
  return true;
}

// ---------- tree
const ICON = (n) => n.asc ? (n.type === "Normal" ? 37 : 54) : { Keystone: 82, Notable: 54, Socket: 0 }[n.type] ?? 37;
const FRAME = (n) => n.asc ? (n.type === "Normal" ? 80 : 100) : { Keystone: 120, Notable: 80, Socket: 76 }[n.type] ?? 54;
const isStart = (n) => n.type.includes("Start");
const shown = (n) => !n.asc || n.asc === S?.ascendancy || have.has(n.id);
async function loadTree() {
  const t = await call("tree"); treeId = S.tree;
  await loadArt();
  nodes = new Map(t.nodes.map((n) => [n.id, n])); near = new Map(t.nodes.map((n) => [n.id, []])); links = [];
  for (const [a, b, ...arc] of t.links) {
    const A = nodes.get(a), B = nodes.get(b);
    if (!A || !B || (A.asc || "") !== (B.asc || "") || (isStart(A) && isStart(B))) continue;
    const l = { a, b, A, B, p: new Path2D() };
    if (arc.length) { const [x, y, r, a1, a2] = arc; let d = a2 - a1; d = Math.atan2(Math.sin(d), Math.cos(d)); l.p.arc(x, y, r, a1, a1 + d, d < 0); } else { l.p.moveTo(A.x, A.y); l.p.lineTo(B.x, B.y); }
    links.push(l); near.get(a).push(b); near.get(b).push(a);
  }
  mini = null;
}
// Shortest way from what is taken (or from the starts) to a node; for a taken node, what falls off with it
function reach(id, from = have) {
  if (from.has(id)) return null;
  const prev = new Map([[id, 0]]); let edge = [id];
  while (edge.length) { const next = []; for (const i of edge) for (const j of near.get(i) || []) { if (prev.has(j)) continue; if (from.has(j)) { const out = []; for (let k = i; k; k = prev.get(k)) out.push(k); return out; } if (isStart(nodes.get(j))) continue; prev.set(j, i); next.push(j); } edge = next; }
  return null;
}
function order(ids, base) { // the order the animation lights them in: outwards from what is taken
  const left = new Set(ids), out = [], done = new Set(base);
  while (left.size) { const wave = [...left].filter((i) => (near.get(i) || []).some((j) => done.has(j))); const now = wave.length ? wave : [...left]; out.push(now); now.forEach((i) => { done.add(i); left.delete(i); }); }
  return out;
}

// ---------- camera
let view = { x: 0, y: 0, k: .05 }, move = null, last = 0, raf = 0;
const size = () => ({ w: C.clientWidth, h: C.clientHeight, cx: innerWidth > 820 ? (C.clientWidth - 368) / 2 : C.clientWidth / 2, cy: C.clientHeight / 2 });
const world = (px, py) => { const s = size(); return { x: (px - s.cx) / view.k + view.x, y: (py - s.cy) / view.k + view.y }; };
const screen = (n) => { const s = size(); return { x: (n.x - view.x) * view.k + s.cx, y: (n.y - view.y) * view.k + s.cy }; };
const clampK = (k) => Math.min(1.3, Math.max(.014, k));
function fly(x, y, k) { if (calm) { view = { x, y, k: clampK(k) }; move = null; } else move = { fly: 1, x, y, k: clampK(k), from: { ...view }, t: performance.now() }; draw(); }
function frame(list, pad = 900, most = .4) {
  if (!list.length) return;
  const xs = list.map((n) => n.x), ys = list.map((n) => n.y), a = Math.min(...xs) - pad, b = Math.max(...xs) + pad, c = Math.min(...ys) - pad, d = Math.max(...ys) + pad, s = size();
  fly((a + b) / 2, (c + d) / 2, Math.min(most, s.cx * 2 / (b - a), (s.h - 150) / (d - c)));
}
const fit = () => { const l = [...have].map((i) => nodes.get(i)).filter((n) => n && !n.asc); frame(l, l.length < 3 ? 2300 : 900); };
function zoom(px, py, f) { const k = clampK((move?.zoom ? move.k : view.k) * f); if (calm) { const p = world(px, py); view.k = k; pin(p, px, py); } else move = { zoom: 1, k, p: world(px, py), px, py }; draw(); }
const pin = (p, px, py) => { const s = size(); view.x = p.x - (px - s.cx) / view.k; view.y = p.y - (py - s.cy) / view.k; };
function step(now, dt) {
  if (!move) return false;
  if (move.fly) { const t = Math.min(1, (now - move.t) / 650), e = 1 - (1 - t) ** 3, f = move.from; view = { x: f.x + (move.x - f.x) * e, y: f.y + (move.y - f.y) * e, k: Math.exp(Math.log(f.k) + (Math.log(move.k) - Math.log(f.k)) * e) }; if (t === 1) move = null; }
  else { view.k = Math.exp(Math.log(view.k) + (Math.log(move.k) - Math.log(view.k)) * (1 - Math.exp(-dt / 55))); if (Math.abs(view.k / move.k - 1) < .002) { view.k = move.k; pin(move.p, move.px, move.py); move = null; } else pin(move.p, move.px, move.py); }
  return true;
}

// ---------- painting
function draw() { if (!raf) raf = requestAnimationFrame(paint); }
function stroke(list, style, width, dash, offset) { g.strokeStyle = style; g.lineWidth = Math.max(width, 1 / view.k); g.lineCap = "round"; g.setLineDash(dash || []); g.lineDashOffset = offset || 0; for (const l of list) g.stroke(l.p); g.setLineDash([]); }
function paint(now) {
  raf = 0; let again = step(now, Math.min(50, now - last)); last = now;
  const d = devicePixelRatio || 1, s = size(), k = view.k;
  if (C.width !== Math.round(s.w * d) || C.height !== Math.round(s.h * d)) { C.width = Math.round(s.w * d); C.height = Math.round(s.h * d); }
  g.setTransform(1, 0, 0, 1, 0, 0);
  const bg = g.createRadialGradient(s.cx * d, s.cy * d, 0, s.cx * d, s.cy * d, Math.max(s.w, s.h) * d * .75); bg.addColorStop(0, "#141a1f"); bg.addColorStop(1, "#06080a");
  g.fillStyle = bg; g.fillRect(0, 0, C.width, C.height);
  if (!S?.open || !nodes.size) return;
  g.setTransform(d * k, 0, 0, d * k, d * (s.cx - view.x * k), d * (s.cy - view.y * k));
  const px = k * d, tl = world(-60, -60), br = world(s.w + 60, s.h + 60), inside = (x, y, r) => x + r > tl.x && x - r < br.x && y + r > tl.y && y - r < br.y;

  // Portraits: the class in the middle, its ascendancy where its passives are
  const cls = art?.classes.find((c) => c.name === S.class), asc = cls?.ascendancies.find((a) => a.name === S.ascendancy);
  const pic = (b, half, name = b.image) => { if (b && inside(b.x, b.y, half)) { let m = 0; while (m < 4 && (3000 >> (m + 1)) >= half * 2 * px) m++; const i = big(name, m); if (i) g.drawImage(i, b.x - half, b.y - half, half * 2, half * 2); } };
  if (cls) { pic({ ...cls.background, image: asc?.background.image || cls.background.image }, 1500); pic(cls.background, 2000, "BGTree"); if (asc) pic(asc.background, 1500); }

  // Links
  if (!quiet) { quiet = new Path2D(); for (const l of links) if (shown(l.A) && shown(l.B)) quiet.addPath(l.p); }
  g.strokeStyle = "#39424a"; g.lineWidth = Math.max(9, .9 / k); g.stroke(quiet);
  const alive = (id) => have.has(id) && (born.get(id) ?? 0) <= now, will = (id) => have.has(id) || add.has(id);
  const lit = links.filter((l) => alive(l.a) && alive(l.b) && shown(l.A));
  g.globalCompositeOperation = "lighter"; stroke(lit, "rgba(224,160,70,.17)", 52); stroke(lit, "rgba(224,170,80,.25)", 28); g.globalCompositeOperation = "source-over"; stroke(lit, GOLD, 13); stroke(lit, "#fff1c9", 4);
  if (add.size) { const l = links.filter((l) => will(l.a) && will(l.b) && (add.has(l.a) || add.has(l.b))); stroke(l, "rgba(94,230,177,.22)", 46); stroke(l, ADD, 15, [70, 45], calm ? 0 : -now / 9); again ||= !calm; }
  if (path.size) stroke(links.filter((l) => (path.has(l.a) || path.has(l.b)) && (path.has(l.a) || have.has(l.a)) && (path.has(l.b) || have.has(l.b))), pathCut ? REM : "#fff4d6", 15);

  // Passives
  const dim = foundSet.size > 0;
  for (const n of nodes.values()) {
    const f = FRAME(n); if (!shown(n) || !inside(n.x, n.y, f)) continue;
    const t = born.get(n.id), on = have.has(n.id) && !(t > now), next = add.has(n.id), off = rem.has(n.id);
    let grow = 1; if (t && now - t < 420 && now >= t) { const p = (now - t) / 420; grow = 1 + .55 * Math.sin(p * Math.PI) * (1 - p); again = true; } else if (t > now) again = true; else if (t) born.delete(n.id);
    if (isStart(n)) { if (n.asc) { g.beginPath(); g.arc(n.x, n.y, 34, 0, 7); g.fillStyle = GOLD; g.fill(); } continue; }
    g.globalAlpha = dim && !foundSet.has(n.id) && !on ? .3 : 1;
    const small = f * 2 * px < 11, mark = next ? ADD : off ? REM : SETS[S.weapon_sets[n.id]];
    if (on && !small) { const r = f * 1.75, h = g.createRadialGradient(n.x, n.y, f * .5, n.x, n.y, r); h.addColorStop(0, "rgba(240,180,80,.38)"); h.addColorStop(1, "rgba(240,180,80,0)"); g.fillStyle = h; g.fillRect(n.x - r, n.y - r, r * 2, r * 2); }
    if (small) { g.beginPath(); g.arc(n.x, n.y, Math.max(f * .62, 1.1 / k), 0, 7); g.fillStyle = mark || (on ? "#f3cf86" : n.type === "Normal" ? "#56616a" : "#8996a0"); g.fill(); }
    else {
      const half = ICON(n) * grow, pic = half && ((on || next || hover === n ? null : art.off.get(n.icon)) || art.at.get(n.icon));
      if (half && !sprite(g, pic, n.x, n.y, half, px)) { g.beginPath(); g.arc(n.x, n.y, half || f * .7, 0, 7); g.fillStyle = on ? "#a87f3a" : "#242b31"; g.fill(); }
      const fr = n.frame && art.at.get(n.frame[on ? 2 : next || path.has(n.id) ? 1 : 0]);
      if (!sprite(g, fr, n.x, n.y, f * grow, px)) { g.beginPath(); g.arc(n.x, n.y, f * .72 * grow, 0, 7); g.strokeStyle = on ? GOLD : "#6b757d"; g.lineWidth = 9; g.stroke(); }
      if (mark) { const beat = calm || !(next || off) ? 0 : Math.sin(now / 230) * 7; g.beginPath(); g.arc(n.x, n.y, f + 12 + beat, 0, 7); g.strokeStyle = mark; g.lineWidth = 11; g.stroke(); if (next || off) again ||= !calm; }
    }
    g.globalAlpha = 1;
    if (t && now >= t && now - t < 700 && !calm) { const p = (now - t) / 700; g.beginPath(); g.arc(n.x, n.y, f * (1 + p * 2.6), 0, 7); g.strokeStyle = `rgba(255,214,130,${(1 - p) * .8})`; g.lineWidth = 16 * (1 - p); g.stroke(); born.set(n.id, t); again = true; }
    if (foundSet.has(n.id) || hover === n || spot === n.id) { g.beginPath(); g.arc(n.x, n.y, Math.max(f * 1.22, 6 / k), 0, 7); g.strokeStyle = hover === n || spot === n.id ? "#fff" : "#8fd0ff"; g.lineWidth = Math.max(10, 1.8 / k); g.stroke(); }
  }
  for (const [id, t] of gone) { const n = nodes.get(id), p = (now - t) / 520; if (!n || p > 1 || calm) { gone.delete(id); continue; } g.beginPath(); g.arc(n.x, n.y, FRAME(n) * (1.3 - p * .8), 0, 7); g.strokeStyle = `rgba(255,127,107,${1 - p})`; g.lineWidth = 18; g.stroke(); again = true; }
  paintMini(tl, br);
  if (again) draw();
}
let mini = null; const M = $("mini"), mg = M.getContext("2d"), MS = 340 / 40000;
function paintMini(tl, br) {
  if (!M.clientWidth) return;
  if (!mini) { mini = new OffscreenCanvas(340, 340); const c = mini.getContext("2d"); c.translate(170, 170); for (const n of nodes.values()) if (!n.asc) { const on = have.has(n.id), r = on ? 2.3 : n.type === "Normal" ? .65 : 1.1; c.fillStyle = on ? GOLD : add.has(n.id) ? ADD : "#4d5860"; c.fillRect(n.x * MS - r, n.y * MS - r, r * 2, r * 2); } }
  mg.clearRect(0, 0, 340, 340); mg.drawImage(mini, 0, 0); mg.strokeStyle = "#fff1c9"; mg.lineWidth = 2; mg.strokeRect(170 + tl.x * MS, 170 + tl.y * MS, (br.x - tl.x) * MS, (br.y - tl.y) * MS);
}
M.onpointerdown = M.onpointermove = (e) => { if (!e.buttons) return; const r = M.getBoundingClientRect(); move = null; view.x = ((e.clientX - r.left) / r.width * 340 - 170) / MS; view.y = ((e.clientY - r.top) / r.height * 340 - 170) / MS; draw(); };

// ---------- numbers
const RES = [["Fire", "FireResist"], ["Cold", "ColdResist"], ["Lightning", "LightningResist"], ["Chaos", "ChaosResist"]];
const MORE = { Life: "Life", EnergyShield: "Energy Shield", Mana: "Mana", SpiritUnreserved: "Spirit ว่าง", Evasion: "Evasion", Armour: "Armour", CritChance: "Crit %", Speed: "ครั้ง/วินาที", Str: "Str", Dex: "Dex", Int: "Int", BlockChance: "Block %" };
const NAMES = { CombinedDPS: "DPS", TotalEHP: "EHP", ...MORE, FireResist: "Fire Res", ColdResist: "Cold Res", LightningResist: "Lightning Res", ChaosResist: "Chaos Res" };
const counted = new Map();
function count(e, key, to) {
  const from = counted.get(key) ?? to; counted.set(key, to); if (calm || from === to) { e.textContent = fmt(to); return; }
  const t0 = performance.now(), my = e.run = {}; const tick = (t) => { if (e.run !== my) return; const p = Math.min(1, Math.max(0, (t - t0) / 600)); e.textContent = fmt(from + (to - from) * (1 - (1 - p) ** 3)); if (p < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
}
function deltas(a, b) {
  const t = el("table"); for (const k in NAMES) { const x = a[k] || 0, y = b[k] || 0; if (Math.abs(x - y) < .005) continue; const points = k.endsWith("Resist") || NAMES[k].includes("%"); t.append(el("tr", {}, el("th", { textContent: NAMES[k] }), el("td", { textContent: `${fmt(x)} → ${fmt(y)}` }), el("td", { className: y > x ? "up" : "down", textContent: points ? `${y > x ? "+" : ""}${fmt(y - x)}` : pct(x, y) }))); }
  return t.rows.length ? t : el("small", { textContent: "ตัวเลขไม่เปลี่ยนใน PoB" });
}
for (const [k, label] of [["CombinedDPS", "ดาเมจต่อวินาที"], ["TotalEHP", "ความอึด (EHP)"]]) $("hero").append(el("div", {}, el("span", { textContent: label }), el("b", { id: "h" + k }), el("br"), el("i", { id: "d" + k, className: "chip" })));
for (const [name, k] of RES) { const row = el("div", { className: "gauge", id: "r" + k }, el("span", { textContent: name }), el("div", {}, el("i")), el("b")); row.style.setProperty("--k", `var(--${name.toLowerCase()})`); $("res").append(row); }
for (const k in MORE) $("more").append(el("div", {}, el("dt", { textContent: MORE[k] }), el("dd", { id: "m" + k })));

function showStats(old) {
  const s = S.stats;
  for (const k of ["CombinedDPS", "TotalEHP"]) { count($("h" + k), k, s[k] || 0); const c = $("d" + k), a = old?.[k]; if (a != null && Math.abs(a - (s[k] || 0)) > .005) { c.textContent = pct(a, s[k] || 0); c.className = "chip " + (s[k] > a ? "up" : "down"); $("h" + k).classList.remove("flash"); void $("h" + k).offsetWidth; $("h" + k).classList.add("flash"); } else c.textContent = ""; }
  for (const [, k] of RES) { const v = s[k] || 0, r = $("r" + k); r.classList.toggle("neg", v < 0); r.querySelector("i").style.width = Math.max(0, Math.min(100, v / 75 * 100)) + "%"; r.querySelector("b").textContent = Math.round(v) + "%"; }
  for (const k in MORE) count($("m" + k), k, s[k] || 0);
}
function showPlan() {
  const P = $("plan"); P.hidden = !plan; P.replaceChildren(); if (!plan) return;
  const close = el("button", { textContent: "ปิดแผน", onclick: () => run("", async () => { await call("clear_plan"); }) });
  if (plan.note) { P.append(el("p", { textContent: "ไม่เจอแผนที่ดีกว่าบิลด์ตอนนี้ ลองเพิ่มแต้มหรือเปลี่ยนเป้าหมาย" }), close); return; }
  P.append(el("h2", { textContent: `แผน: เพิ่ม ${add.size} ถอด ${rem.size} โหนด` }), deltas(plan.before, plan.after));
  if (plan.worse.length) P.append(el("p", { className: "down", textContent: "รักษาไว้ไม่ได้: " + plan.worse.join(", ") }));
  const list = el("ol", { id: "steps" });
  for (const s of plan.steps) {
    const n = nodes.get(s.id), icon = el("canvas", { width: 72, height: 72 }), ctx = icon.getContext("2d"), a = n && art.at.get(n.icon);
    const put = () => sprite(ctx, a, 36, 36, 34, 1); if (a && !put()) { let tries = 0; const again = () => { if (!put() && tries++ < 40) setTimeout(again, 100); }; again(); }
    list.append(el("li", {}, el("button", { onclick: () => n && fly(n.x, n.y, .3), onpointerenter: () => { spot = s.id; draw(); }, onpointerleave: () => { spot = null; draw(); } }, icon, el("span", {}, s.name, el("small", { textContent: s.stats })), el("em", { textContent: s.points + " แต้ม" }))));
  }
  P.append(list, el("div", { className: "pair" }, el("button", { className: "main", textContent: "ใช้แผนนี้", onclick: () => run("กำลังปรับ…", async () => { await call("apply_plan"); }) }), close));
}

// ---------- following the build
function agentDid(old) { // changes that do not show on the tree
  const now = (k) => JSON.stringify(S[k]) !== JSON.stringify(old[k]);
  return [now("groups") && "ปรับเจม", now("items") && "เปลี่ยนของ", S.level !== old.level && "ตั้งเลเวล " + S.level, S.main_skill !== old.main_skill && "เปลี่ยนสกิลหลัก"].filter(Boolean).join(" และ");
}
function show(old) {
  const before = have, was = old?.stats, now = performance.now(); have = new Set(S.nodes); add = new Set(plan?.add || []); rem = new Set(plan?.remove || []); quiet = mini = null; path = new Set();
  const same = old?.open && old.tree === S.tree && old.class === S.class, fresh = same ? [...have].filter((i) => !before.has(i)) : [], lost = same ? [...before].filter((i) => !have.has(i)) : [];
  if (!calm) { let t = now; const waves = order(fresh, before), gap = Math.min(110, 1600 / Math.max(1, waves.length)); for (const w of waves) { for (const i of w) born.set(i, t); t += gap; } for (const i of lost) gone.set(i, now); }
  $("title").textContent = S.name; const p = S.points, asc = S.ascendancy && S.ascendancy !== "None" ? S.ascendancy : "";
  $("sub").textContent = `${asc || S.class} เลเวล ${S.level} · ${p.used}/${p.at_level} แต้ม · asc ${p.ascendancy}/8${p.used > p.at_level ? " · แต้มเกินเลเวล" : ""}`; $("sub").classList.toggle("down", p.used > p.at_level); $("pts").setAttribute("aria-label", `ใช้ ${p.used} จากราว ${p.at_level} แต้ม`); $("pts").firstChild.style.width = Math.min(100, p.used / p.at_level * 100) + "%";
  const c = art.classes.find((c) => c.name === S.class), face = c && single(c.ascendancies.find((a) => a.name === asc)?.background.image || c.background.image, 3); if (face && $("face").getAttribute("src") !== face) $("face").src = face;
  $("asc").disabled = !asc; $("undo").disabled = !S.undo; $("skillbox").hidden = !S.skills.length;
  $("skill").replaceChildren(...S.skills.map((s, i) => el("option", { value: i + 1, textContent: s || "กลุ่ม " + (i + 1) }))); $("skill").value = S.main_skill;
  const planned = $("plan").hidden && plan; showStats(was); showPlan(); if (planned) { $("tab").children[0].click(); } showGems(); showItems(); showTab(); if (planned) $("plan").scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  if (!mine && same && (fresh.length || lost.length)) { say(`agent ${fresh.length ? "อัป " + fresh.length + " โหนด" : ""}${fresh.length && lost.length ? " และ" : ""}${lost.length ? "ถอด " + lost.length + " โหนด" : ""} · DPS ${fmt(was.CombinedDPS)} → ${fmt(S.stats.CombinedDPS)}`, "agent"); frame([...fresh, ...lost].map((i) => nodes.get(i)).filter(Boolean), 1100, .22); }
  else if (!mine && same) { const what = agentDid(old); if (what) say(`agent ${what} · DPS ${fmt(was.CombinedDPS)} → ${fmt(S.stats.CombinedDPS)}`, "agent"); }
  if (plan?.add?.length) frame([...add, ...rem].map((i) => nodes.get(i)).filter(Boolean), 1000, .24);
  if (first || !same) { first = false; const s = size(); view = { x: 0, y: 0, k: Math.min(s.cx * 2, s.h) / 30000 }; fit(); }
  draw();
}
async function follow() {
  let rev = "";
  for (;;) try {
    const r = await fetch("/api/view?since=" + rev); if (!r.ok) throw 0; const v = await r.json(); if (v.rev === rev) continue;
    const old = S, start = rev === ""; rev = v.rev; S = v.state; plan = v.plan; if (S.tree !== treeId) await loadTree(); show(old);
    if (start && !old && !S.points.used) openBuild();
  } catch { say("ติดต่อโปรแกรมไม่ได้ กำลังลองใหม่…", "bad"); rev = ""; await new Promise((r) => setTimeout(r, 2000)); }
}

// ---------- pointing
const hit = (e) => { const r = C.getBoundingClientRect(), p = world(e.clientX - r.left, e.clientY - r.top); let best = null, bd = 1 / 0; for (const n of nodes.values()) { if (!shown(n) || isStart(n)) continue; const d = Math.hypot(n.x - p.x, n.y - p.y); if (d < Math.max(FRAME(n), 9 / view.k) && d < bd) { bd = d; best = n; } } return best; };
let tipT, tipN = 0;
function tip(n, e) {
  clearTimeout(tipT); const my = ++tipN, T = $("tip"); hover = n; C.classList.toggle("node", !!n); path = new Set(); draw(); if (!n) { T.hidden = true; return; }
  const on = have.has(n.id), way = on ? [n.id] : reach(n.id); pathCut = on; path = new Set(way || []);
  const foot = el("footer", {}, el("small", { textContent: "กำลังคำนวณ…" })), set = S.weapon_sets[n.id];
  T.replaceChildren(el("header", {}, el("b", { textContent: S.attributes[n.id] || n.name }), el("small", { textContent: (n.asc || { Normal: "โหนดเล็ก", Socket: "ช่อง Jewel" }[n.type] || n.type) + (on ? " · มีอยู่แล้ว" : way ? ` · ใช้ ${way.length} แต้ม` : "") + (set ? ` · weapon set ${set}` : "") })), ...n.stats.map((s) => el("p", { textContent: s })), foot);
  T.hidden = false;
  const place = () => { const w = T.offsetWidth, h = T.offsetHeight, right = innerWidth > 820 ? innerWidth - 376 : innerWidth; T.style.left = Math.max(8, e.clientX + 22 + w > right ? e.clientX - w - 22 : e.clientX + 22) + "px"; T.style.top = Math.max(8, Math.min(e.clientY - 20, innerHeight - h - 8)) + "px"; }; place();
  tipT = setTimeout(async () => {
    if (busy) return;
    try { const v = await call("try", { [on ? "remove" : "add"]: [n.id], attribute: $("attr").value }); if (my !== tipN) return; const ids = on ? v.removed : v.added; path = new Set(ids); foot.replaceChildren(el("small", { textContent: `คลิกเพื่อ${on ? "ถอด" : "อัป"} ${ids.length} โหนด` }), deltas(v.before, v.after)); }
    catch (x) { if (my !== tipN) return; foot.replaceChildren(el("small", { textContent: x.message })); }
    place(); draw();
  }, 170);
}
const fingers = new Map(); let drag = null, moved = false, pinch = 0;
C.onpointerdown = (e) => { fingers.set(e.pointerId, e); C.setPointerCapture(e.pointerId); if (fingers.size === 1) { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; moved = false; } else { moved = true; const [a, b] = [...fingers.values()]; pinch = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); } };
C.onpointermove = (e) => {
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e);
  if (fingers.size > 1) { const [a, b] = [...fingers.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), r = C.getBoundingClientRect(), x = (a.clientX + b.clientX) / 2 - r.left, y = (a.clientY + b.clientY) / 2 - r.top, p = world(x, y); view.k = clampK(view.k * d / (pinch || d)); pinch = d; pin(p, x, y); move = drag = null; draw(); return; }
  if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!moved && Math.hypot(dx, dy) > 4) { moved = true; move = null; drag.vx = view.x; drag.vy = view.y; if (hover) tip(null); C.classList.add("drag"); } if (moved) { view.x = drag.vx - dx / view.k; view.y = drag.vy - dy / view.k; draw(); } return; }
  const n = hit(e); if (n !== hover) tip(n, e);
};
const lift = (e) => { fingers.delete(e.pointerId); C.classList.remove("drag"); const was = drag; drag = null; return was && !moved; };
C.onpointerup = (e) => {
  if (!lift(e)) return; const n = hit(e); if (!n) return; tip(null); const on = have.has(n.id);
  run("กำลังคำนวณ…", async () => { const r = await call("change", { [on ? "remove" : "add"]: [n.id], attribute: $("attr").value }); return `${on ? "ถอด " + r.removed.length : "อัป " + r.added.length} โหนด · DPS ${fmt(r.before.CombinedDPS)} → ${fmt(r.stats.CombinedDPS)}`; });
};
C.onpointercancel = lift; C.onpointerleave = () => { if (!drag) tip(null); };
C.addEventListener("wheel", (e) => { e.preventDefault(); if (hover) tip(null); const r = C.getBoundingClientRect(); zoom(e.clientX - r.left, e.clientY - r.top, Math.exp(-Math.sign(e.deltaY) * Math.min(120, Math.abs(e.deltaY) * (e.deltaMode ? 33 : 1)) * .0022)); }, { passive: false });
new ResizeObserver(draw).observe(C);

// ---------- controls
$("q").oninput = () => { const q = $("q").value.trim().toLowerCase(); found = q.length > 1 ? [...nodes.values()].filter((n) => shown(n) && !isStart(n) && (n.name + "\n" + n.stats.join("\n")).toLowerCase().includes(q)) : []; foundSet = new Set(found.map((n) => n.id)); foundAt = -1; $("count").textContent = q.length > 1 ? found.length : ""; draw(); };
$("find").onsubmit = (e) => { e.preventDefault(); if (!found.length) return; if (foundAt < 0) { const p = { ...view }; found.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)); } foundAt = (foundAt + 1) % found.length; const n = found[foundAt]; spot = n.id; $("count").textContent = `${foundAt + 1}/${found.length}`; fly(n.x, n.y, Math.max(view.k, .25)); };
$("fit").onclick = fit; $("asc").onclick = () => frame([...nodes.values()].filter((n) => n.asc === S.ascendancy), 350);
const undo = () => S?.undo && run("กำลังย้อน…", async () => { await call("undo"); }); $("undo").onclick = undo;
$("skill").onchange = () => run("กำลังคำนวณ…", async () => { await call("main_skill", { group: +$("skill").value }); });
$("copy").onclick = () => run("", async () => { const { code } = await call("export"); await navigator.clipboard.writeText(code); return "คัดลอกแล้ว นำไป Import ใน PoB ได้เลย"; });
seg("goal", "dps"); seg("attr", "dex"); for (const [i, o] of [["points", "pv"], ["respec", "rv"]]) ($(i).oninput = () => $(o).textContent = $(i).value)();
$("go").onclick = () => { if (busy) return; $("go").classList.add("busy"); $("go").textContent = "กำลังลองทีละโหนด…"; run("PoB กำลังลองโหนดให้ อาจใช้เวลาสักครู่", async () => { await call("plan", { goal: $("goal").value, points: +$("points").value, respec: +$("respec").value, attribute: $("attr").value }); }).finally(() => { $("go").classList.remove("busy"); $("go").textContent = "หาแผน"; }); };
const make = (cls, ascendancy) => { $("open").close(); first = true; run("กำลังสร้าง…", async () => { await call("new", { class: cls, level: Math.min(100, Math.max(1, Math.round(+$("level").value) || 1)), ...(ascendancy ? { ascendancy } : {}) }); }); };
function card(name, image, onclick) { return el("button", { onclick }, el("img", { src: single(image, 3) || "", alt: "" }), name); }
function pickClass() { $("classTitle").textContent = "หรือเริ่มจากบิลด์เปล่า"; $("classes").replaceChildren(...art.classes.filter((c) => c.ascendancies?.length).map((c) => card(c.name, c.background.image, () => pickAsc(c)))); }
function pickAsc(c) { $("classTitle").textContent = `${c.name}: เลือก ascendancy`; $("classes").replaceChildren(...c.ascendancies.map((a) => card(a.name, a.background.image, () => make(c.name, a.name))), card("ยังไม่เลือก", c.background.image, () => make(c.name)), el("button", { textContent: "← กลับ", onclick: pickClass })); }
function openBuild() {
  if (art) pickClass(); if (!$("open").open) $("open").showModal();
  call("builds").then((l) => { $("savedBox").hidden = !l.length; $("saved").replaceChildren(...l.map((name) => el("button", { textContent: name, onclick: () => { $("open").close(); first = true; run("กำลังเปิดบิลด์…", async () => { await call("open_saved", { name }); }); } }))); }).catch(() => {});
}
$("openBtn").onclick = openBuild;

// ---------- gems
let skillNames = false;
const stone = (c) => el("i", { className: "stone g" + (c || 0) });
function showGems() {
  $("groups").replaceChildren(...S.groups.map((g, i) => {
    const n = i + 1, main = n === S.main_skill, box = el("div", { className: "group" + (main ? " main" : "") }), sup = g.gems.filter((x) => x.support).length;
    g.gems.forEach((x, k) => {
      const num = (key, max) => { const e = el("input", { type: "number", min: key === "level" ? 1 : 0, max, value: x[key] ?? 0, title: key === "level" ? "เลเวลเจม" : "Quality" }); e.setAttribute("aria-label", `${key === "level" ? "เลเวล" : "Quality"} ${x.name}`); e.onchange = () => e.value !== "" && run("กำลังคำนวณ…", async () => { await call("gem", { group: n, index: k + 1, [key]: Math.round(+e.value) }); }); return e; };
      const acts = el("span", { className: "acts" });
      if (x.support) acts.append(el("button", { className: "icon", textContent: "เปลี่ยน", onclick: () => suggest(n, k + 1, x.name) }));
      if (!g.source) acts.append(el("button", { className: "icon", textContent: "✕", ariaLabel: "ถอด " + x.name, onclick: () => run("กำลังคำนวณ…", async () => { await call("gem", { group: n, index: k + 1, remove: true }); }) }));
      box.append(el("div", { className: `gem ${x.support ? "sup" : "skill"}${x.enabled ? "" : " off"}`, title: x.text || "" }, stone(x.color), el("b", { textContent: x.name }), x.support || g.source ? el("span") : el("span", {}, num("level", 40), " ", num("quality", 100)), acts));
    });
    const foot = el("div", { className: "line" }, el("small", { textContent: g.source ? "มาจากไอเทมหรืออาวุธ" : `ซัพพอร์ต ${sup}/5` }));
    const right = el("span", { className: "acts" }); if (!main) right.append(el("button", { className: "icon", textContent: "ตั้งเป็นสกิลหลัก", onclick: () => run("กำลังคำนวณ…", async () => { await call("main_skill", { group: n }); }) }));
    if (!g.source && sup < 5) right.append(el("button", { textContent: "หาซัพพอร์ต", onclick: () => suggest(n) })); foot.append(right); box.append(foot); return box;
  }));
  if (!S.groups.length) $("groups").append(el("p", { textContent: "ยังไม่มีสกิล เพิ่มสกิลแรกด้านล่าง" }));
}
function suggest(group, replace, name) {
  run("PoB กำลังลองซัพพอร์ตทุกตัว…", async () => {
    const r = await call("suggest_gems", { group, ...(replace ? { replace } : {}) });
    $("suggestTitle").textContent = replace ? `แทน ${name} ด้วยอะไรดี` : "ซัพพอร์ตที่เพิ่มดาเมจได้";
    $("suggestSub").textContent = `ลองแล้ว ${r.tested} ตัว ตอนนี้ DPS ${fmt(r.dps)}${r.note ? " (สกิลนี้ไม่มีดาเมจเอง วัดจากสกิลหลัก)" : ""} อ่านเงื่อนไขก่อนเลือก บางตัวต้องฆ่ามอนหรือมีบัฟก่อนจึงได้ผลตามนี้`;
    $("suggestList").replaceChildren(...r.results.map((x) => el("button", { onclick: () => { $("suggest").close(); run("กำลังใส่…", async () => { const s = await call("gem", { group, add: x.name, ...(replace ? { index: replace } : {}) }); return `ใส่ ${x.name} แล้ว · DPS ${fmt(s.stats.CombinedDPS)}`; }); } }, stone(x.color), el("span", {}, el("b", { textContent: x.name }), x.lineage ? el("small", { className: "down", textContent: "Lineage: หายาก ใส่ได้จำกัด" }) : "", el("small", { textContent: x.text || "" }), x.worse.length ? el("small", { className: "down", textContent: "ทำให้ขาด: " + x.worse.join(", ") }) : ""), el("span", { className: "side" }, el("b", { className: "up", textContent: pct(r.dps, x.dps) }), el("small", { textContent: x.mana ? `มานา ${x.mana > 0 ? "+" : ""}${fmt(x.mana)}` : "" })))));
    if (!r.results.length) $("suggestList").append(el("p", { textContent: "ไม่มีตัวไหนเพิ่มดาเมจได้มากกว่านี้" }));
    $("suggest").showModal();
  });
}
$("newSkill").onsubmit = (e) => { e.preventDefault(); const add = $("skillName").value.trim(); if (add) run("กำลังเพิ่ม…", async () => { await call("gem", { add, main: !S.stats.CombinedDPS }); $("skillName").value = ""; }); };

// ---------- items
function showItems() {
  const have = S.items.filter((i) => i.name), none = S.items.filter((i) => !i.name);
  $("slots").replaceChildren(...have.map((i) => el("div", { className: "slot" }, el("details", {}, el("summary", {}, el("b", { className: i.rarity, textContent: i.name }), el("br"), el("small", { textContent: `${i.label}${i.base && i.base !== i.name ? " · " + i.base : ""}` })), ...i.lines.map((l) => el("p", { textContent: l }))), el("button", { className: "icon", textContent: "✕", ariaLabel: "ถอด " + i.name, onclick: () => run("กำลังถอด…", async () => { await call("remove_item", { slot: i.slot }); }) }))), ...(none.length ? [el("p", { className: "slot empty", textContent: "ช่องว่าง: " + none.map((i) => i.label).join(", ") })] : []));
}
let itemT, itemN = 0;
$("itemText").oninput = () => {
  clearTimeout(itemT); const text = $("itemText").value.trim(), my = ++itemN, R = $("itemResult"); R.replaceChildren(); if (!text) return;
  itemT = setTimeout(async () => {
    try {
      const r = await call("try_item", { text }); if (my !== itemN) return;
      R.append(el("b", { className: r.rarity, textContent: r.name }));
      for (const s of r.slots.slice(0, 3)) R.append(el("small", { textContent: `${s.label}${s.replaces ? " แทน " + s.replaces : " (ช่องว่าง)"}` }), deltas(r.before, s.after), ...(s.worse.length ? [el("small", { className: "down", textContent: "ทำให้ขาด: " + s.worse.join(", ") })] : []), el("button", { textContent: "ใส่ช่อง " + s.label, onclick: () => run("กำลังใส่…", async () => { await call("equip_item", { text, slot: s.slot }); $("itemText").value = ""; R.replaceChildren(); return "ใส่ " + r.name + " แล้ว"; }) }));
    } catch (e) { if (my === itemN) R.append(el("p", { className: "down", textContent: /cannot read/.test(e.message) ? "PoB อ่านไอเทมนี้ไม่ได้ ต้องคัดลอกจากเกมภาษาอังกฤษ" : e.message })); }
  }, 250);
};

// ---------- tabs and saving
seg("tab", "tree");
function showTab() { const v = $("tab").value; for (const s of document.querySelectorAll("[data-tab]")) s.hidden = s.dataset.tab !== v || (s.id === "plan" && !plan); for (const b of $("tab").children) { b.setAttribute("role", "tab"); b.setAttribute("aria-selected", b.dataset.v === v); } if (v === "gems" && !skillNames) { skillNames = true; call("gem_names").then((l) => $("skills").append(...l.map((n) => el("option", { value: n })))).catch(() => skillNames = false); } }
for (const b of $("tab").children) b.addEventListener("click", showTab);
$("save").onclick = () => { $("saveName").value = S.name; $("saveBox").showModal(); $("saveName").select(); };
$("saveForm").onsubmit = (e) => { e.preventDefault(); $("saveBox").close(); run("กำลังเซฟ…", async () => `เซฟเป็น ${(await call("save", { name: $("saveName").value })).saved} แล้ว`); };
$("load").onclick = () => { const t = $("code").value.trim(); if (!t) return $("code").focus(); $("open").close(); first = true; run("กำลังเปิดบิลด์…", async () => { await call("load", t.startsWith("<") ? { xml: t } : { code: t }); $("code").value = ""; }); };
addEventListener("keydown", (e) => { const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== "range"; if (e.key === "Escape" && e.target === $("q")) { $("q").value = ""; $("q").oninput(); spot = null; $("q").blur(); } if (typing || document.querySelector("dialog[open]")) return; if (e.key === "/") { e.preventDefault(); $("q").focus(); } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") { e.preventDefault(); undo(); } else if (e.code === "KeyF" && !e.ctrlKey && !e.metaKey) fit(); });
follow();
