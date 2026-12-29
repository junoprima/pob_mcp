"use strict";
const $ = (id) => document.getElementById(id), C = $("c"), g = C.getContext("2d");
const ENGLISH = document.documentElement.lang === "en", LOCALE = ENGLISH ? "en-GB" : "th-TH";
const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
const GOLD = "#e0b566", ADD = "#3fe0ff", REM = "#ffa13d", SETS = { 1: "#ff5548", 2: "#45d95c", 3: "#8f8bff" }; // the game's own: red, green, blue-violet
let nodes = new Map(), links = [], near = new Map(), treeId = null, quiet = null, art = null;
let S = null, plan = null, have = new Set(), add = new Set(), rem = new Set(), found = [], foundSet = new Set(), foundAt = -1;
const CORE = { 1: "#ffa79f", 2: "#a5f5b1", 3: "#c9c6ff" }; // the bright middle of a line
let look = "all"; // whose passives stand out: all, 0 (main tree), 1, 2 or 3; new points go to a set looked at
const target = () => +look > 0 ? { weapon_set: +look } : {};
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
  [/main skill uses weapon set (\d)/, "สกิลหลักไม่ได้ใช้อาวุธเซ็ตที่เลือก แต้มเซ็ตนี้จึงไม่มีผลกับตัวเลข เลือกสกิลหลักของเซ็ตนั้นก่อน หรือกด \"ทั้งหมด\""],
  [/no path, or it needs/, "PoB อัปโหนดนี้ไม่ได้ ไม่มีทางไปถึง หรือต้องใช้แต้ม weapon set"],
  [/There is no skill gem named/, "ไม่มีสกิลชื่อนี้ เลือกจากรายการได้"],
  [/Prospero's Coins need the passive/, "เหรียญ Prospero's Coin ใส่ได้เมื่ออัป Prospero's Blade ในผัง Assassin แล้ว"],
  [/No slot of this build/, "ไม่มีช่องที่ใส่ไอเทมนี้ได้"],
  [/gives every bonus it has/, "ได้โบนัสครบทุกข้อแล้ว"],
  [/not a Time-Lost jewel/, "ข้อความนี้ไม่ใช่ Time-Lost (Ruby, Emerald, Sapphire หรือ Diamond)"],
  [/PoB cannot read this item/, "PoB อ่านไอเทมนี้ไม่ได้ คัดลอกจากในเกมด้วย Ctrl+C แบบภาษาอังกฤษ"],
  [/^Up to 4 tabs/, "เปิดได้สูงสุด 4 แท็บ ปิดแท็บที่ไม่ใช้ก่อน"],
  [/tab was closed/, "แท็บนี้ถูกปิดไปแล้ว"],
  [/engine stopped|failed inside/, "ตัวคำนวณหยุดทำงาน ปิดแล้วเปิด studio ใหม่"],
];
// Which of the open builds this page shows: in the address, so a tab can be reloaded, bookmarked or put in its own window
let TAB = new URLSearchParams(location.search).get("tab");
async function call(name, args = {}) {
  const r = await fetch(`/api/${name}${TAB ? "?tab=" + TAB : ""}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(args) });
  const v = await r.json().catch(() => ({ error: "โปรแกรมตอบกลับผิดรูปแบบ" }));
  if (!r.ok) throw Error(THAI.find(([en]) => en.test(v.error))?.[1] || v.error);
  return v;
}
let msgT;
function say(text, kind = "") { clearTimeout(msgT); $("msg").textContent = text || ""; $("msg").className = "glass " + kind; $("msg").hidden = !text; if (text && kind !== "wait") msgT = setTimeout(() => $("msg").hidden = true, kind === "bad" ? 9000 : 4000); }
async function run(text, f, wait = 350) {
  if (busy) return say("ยังคำนวณอยู่ รอให้เสร็จก่อนนะครับ", "wait");
  busy = true; mine++;
  const t = setTimeout(() => say(text, "wait"), wait);
  try { const done = await f(); clearTimeout(t); say(done); } catch (e) { clearTimeout(t); say(e.message, "bad"); }
  busy = false; setTimeout(() => mine--, 400);
}
// One choice of several: tabs in a tablist, radio buttons elsewhere. Arrow keys move the choice
function seg(id, value) {
  const box = $(id), all = [...box.children], [role, on] = box.getAttribute("role") === "tablist" ? ["tab", "aria-selected"] : ["radio", "aria-checked"];
  const set = (v) => { for (const b of all) { b.setAttribute("role", role); b.setAttribute(on, b.dataset.v === v); b.tabIndex = b.dataset.v === v ? 0 : -1; } box.value = v; };
  all.forEach((b, i) => { b.onclick = () => set(b.dataset.v); b.onkeydown = (e) => { const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!by) return; e.preventDefault(); const to = all[(i + by + all.length) % all.length]; to.focus(); to.click(); }; }); set(value);
}
// Call before rebuilding what is in a box, and call the result after: the keyboard stays on the same control, or on what took its place
function holdFocus(box) {
  const a = document.activeElement; if (a === box || !box.contains(a)) return () => {};
  const seen = (e) => e.isConnected && e.offsetParent && !e.disabled && e.tabIndex >= 0, all = () => [...box.querySelectorAll("a[href],button,input,select,textarea,summary")].filter(seen), name = (e) => e.getAttribute("aria-label") || e.textContent;
  const at = Math.max(0, all().indexOf(a)), was = name(a);
  return () => {
    if (seen(a)) return a.focus({ preventScroll: true });
    const now = all(), same = now.map((e, i) => [e, Math.abs(i - at)]).filter(([e]) => name(e) === was).sort((x, y) => x[1] - y[1])[0]; (same?.[0] || now[Math.min(at, now.length - 1)])?.focus({ preventScroll: true });
  };
}
const keep = (box, rebuild) => { const back = holdFocus(box); rebuild(); back(); };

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
const clampK = (k) => Math.min(1.3, Math.max(.014, k));
function fly(x, y, k) { if (calm) { view = { x, y, k: clampK(k) }; move = null; } else move = { fly: 1, x, y, k: clampK(k), from: { ...view }, t: performance.now() }; draw(); }
function frame(list, pad = 900, most = .4) { if (held) unpin();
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
const RINGS = ["#6db8ff", "#5ee6b1", "#ffd95a"], SIZE_NAMES = ["Small", "Medium", "Large"];
let ring = null; // the socket whose circles stay on the tree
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
  const setOf = (id) => S.weapon_sets[id] || 0, faded = (set) => look !== "all" && set !== +look;
  for (const set of [0, 1, 2, 3]) {
    const l = lit.filter((l) => (setOf(l.a) || setOf(l.b)) === set); if (!l.length) continue;
    const c = set ? SETS[set] : GOLD, away = faded(set), strong = !away && look !== "all";
    if (!away) { g.globalCompositeOperation = "lighter"; g.globalAlpha = strong ? .3 : .19; stroke(l, c, strong ? 70 : 52); g.globalAlpha = strong ? .4 : .27; stroke(l, c, 28); g.globalCompositeOperation = "source-over"; }
    g.globalAlpha = away ? .3 : 1; stroke(l, c, strong ? 17 : 13); if (!away) stroke(l, set ? CORE[set] : "#fff1c9", 4); g.globalAlpha = 1;
  }
  if (add.size) { const l = links.filter((l) => will(l.a) && will(l.b) && (add.has(l.a) || add.has(l.b))); stroke(l, "rgba(63,224,255,.22)", 46); stroke(l, ADD, 15, [70, 45], calm ? 0 : -now / 9); again ||= !calm; }
  if (path.size) stroke(links.filter((l) => (path.has(l.a) || path.has(l.b)) && (path.has(l.a) || have.has(l.a)) && (path.has(l.b) || have.has(l.b))), pathCut ? REM : "#fff4d6", 15);

  // Passives
  const dim = foundSet.size > 0;
  for (const n of nodes.values()) {
    const f = FRAME(n); if (!shown(n) || !inside(n.x, n.y, f)) continue;
    const t = born.get(n.id), on = have.has(n.id) && !(t > now), next = add.has(n.id), off = rem.has(n.id);
    let grow = 1; if (t && now - t < 420 && now >= t) { const p = (now - t) / 420; grow = 1 + .55 * Math.sin(p * Math.PI) * (1 - p); again = true; } else if (t > now) again = true; else if (t) born.delete(n.id);
    if (isStart(n)) { if (n.asc) { g.beginPath(); g.arc(n.x, n.y, 34, 0, 7); g.fillStyle = GOLD; g.fill(); } continue; }
    const own = setOf(n.id), away = on && !n.asc && faded(own);
    g.globalAlpha = dim && !foundSet.has(n.id) && !on ? .3 : away ? .35 : 1;
    const small = f * 2 * px < 11, mark = next ? ADD : off ? REM : SETS[own];
    if (on && !small && !away) { const r = f * (own ? 2.3 : 1.75), h = g.createRadialGradient(n.x, n.y, f * .5, n.x, n.y, r), c = own ? SETS[own] : "#f0b450"; h.addColorStop(0, c + (own ? "90" : "60")); h.addColorStop(1, c + "00"); g.fillStyle = h; g.fillRect(n.x - r, n.y - r, r * 2, r * 2); }
    if (small) { g.beginPath(); g.arc(n.x, n.y, Math.max(f * .62, 1.1 / k), 0, 7); g.fillStyle = mark || (on ? "#f3cf86" : n.type === "Normal" ? "#56616a" : "#8996a0"); g.fill(); }
    else {
      const half = ICON(n) * grow, pic = half && ((on || next || hover === n ? null : art.off.get(n.icon)) || art.at.get(n.icon));
      if (half && !sprite(g, pic, n.x, n.y, half, px)) { g.beginPath(); g.arc(n.x, n.y, half || f * .7, 0, 7); g.fillStyle = on ? "#a87f3a" : "#242b31"; g.fill(); }
      const fr = n.frame && art.at.get(n.frame[on ? 2 : next || path.has(n.id) ? 1 : 0]);
      if (!sprite(g, fr, n.x, n.y, f * grow, px)) { g.beginPath(); g.arc(n.x, n.y, f * .72 * grow, 0, 7); g.strokeStyle = on ? GOLD : "#6b757d"; g.lineWidth = 9; g.stroke(); }
      if (mark) { const beat = calm || !(next || off) ? 0 : Math.sin(now / 230) * 7; g.beginPath(); g.arc(n.x, n.y, f + 12 + beat, 0, 7); g.strokeStyle = mark; g.lineWidth = 11; g.stroke(); if (next || off) again ||= !calm; }
    }
    if (on && !small && f * 2 * px > 20 && S.attributes[n.id]) { // which attribute this passive gives
      const say = { Strength: "S", Dexterity: "D", Intelligence: "I", Attribute: "?" }[S.attributes[n.id]]; if (say) { g.font = `700 ${f * .95}px "Palatino Linotype",Georgia,serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.lineWidth = 12; g.strokeStyle = "#06080a"; g.strokeText(say, n.x, n.y + 2); g.fillStyle = say === "?" ? "#ffd95a" : "#fff"; g.fillText(say, n.x, n.y + 2); }
    }
    g.globalAlpha = 1;
    if (t && now >= t && now - t < 700 && !calm) { const p = (now - t) / 700; g.beginPath(); g.arc(n.x, n.y, f * (1 + p * 2.6), 0, 7); g.strokeStyle = `rgba(255,214,130,${(1 - p) * .8})`; g.lineWidth = 16 * (1 - p); g.stroke(); born.set(n.id, t); again = true; }
    if (foundSet.has(n.id) || hover === n || spot === n.id) { g.beginPath(); g.arc(n.x, n.y, Math.max(f * 1.22, 6 / k), 0, 7); g.strokeStyle = hover === n || spot === n.id ? "#fff" : "#8fd0ff"; g.lineWidth = Math.max(10, 1.8 / k); g.stroke(); }
  }
  // The jewels worn, in their sockets: large enough to find even with the whole tree in view
  for (const i of S.items) {
    const n = /^Jewel \d+$/.test(i.slot) && i.name && nodes.get(+i.slot.slice(6)); if (!n || !shown(n) || !have.has(n.id)) continue;
    const r = Math.max(FRAME(n) * .74, 8 / k); if (!inside(n.x, n.y, r)) continue;
    const img = jewelArt(i); g.globalAlpha = faded(setOf(n.id)) ? .35 : 1;
    g.beginPath(); g.arc(n.x, n.y, r, 0, 7); g.fillStyle = "#0b0f12"; g.fill(); g.strokeStyle = { UNIQUE: "#e08a45", RELIC: "#5ee6b1", RARE: "#ffe37a", MAGIC: "#8f9bff" }[i.rarity] || "#cfd5d8"; g.lineWidth = Math.max(6, 1.3 / k); g.stroke();
    if (img) { const m = Math.max(img.naturalWidth, img.naturalHeight), w = img.naturalWidth / m * r * .92, h = img.naturalHeight / m * r * .92; g.drawImage(img, n.x - w, n.y - h, w * 2, h * 2); }
    else { g.beginPath(); g.moveTo(n.x, n.y - r * .6); g.lineTo(n.x + r * .5, n.y); g.lineTo(n.x, n.y + r * .6); g.lineTo(n.x - r * .5, n.y); g.closePath(); g.fillStyle = g.strokeStyle; g.fill(); }
    g.globalAlpha = 1;
  }
  // The three circles a Time-Lost jewel can have, around the socket pointed at or asked for
  const mid = ring || (hover?.type === "Socket" && !hover.asc ? hover : null);
  if (mid) (S.jewel_radii || []).forEach((r, i) => { g.beginPath(); g.arc(mid.x, mid.y, r, 0, 7); g.strokeStyle = RINGS[i]; g.lineWidth = Math.max(7, 1.8 / k); g.setLineDash(i ? [40, 26] : []); g.stroke(); g.setLineDash([]); g.font = `600 ${13 / k}px "Leelawadee UI",sans-serif`; g.textAlign = "center"; g.textBaseline = "bottom"; g.lineWidth = 4 / k; g.strokeStyle = "#06080a"; const y = mid.y + (i === 1 ? 1 : -1) * r - (i === 1 ? -17 : 3) / k; g.strokeText(SIZE_NAMES[i], mid.x, y); g.fillStyle = RINGS[i]; g.fillText(SIZE_NAMES[i], mid.x, y); });
  for (const [id, t] of gone) { const n = nodes.get(id), p = (now - t) / 520; if (!n || p > 1 || calm) { gone.delete(id); continue; } g.beginPath(); g.arc(n.x, n.y, FRAME(n) * (1.3 - p * .8), 0, 7); g.strokeStyle = `rgba(255,127,107,${1 - p})`; g.lineWidth = 18; g.stroke(); again = true; }
  paintMini(tl, br);
  if (again) draw();
}
let mini = null; const M = $("mini"), mg = M.getContext("2d"), MS = 340 / 40000;
function paintMini(tl, br) {
  if (!M.clientWidth) return;
  if (!mini) { mini = new OffscreenCanvas(340, 340); const c = mini.getContext("2d"); c.translate(170, 170); for (const n of nodes.values()) if (!n.asc) { const on = have.has(n.id), r = on ? 2.3 : n.type === "Normal" ? .65 : 1.1; c.fillStyle = on ? SETS[S.weapon_sets[n.id]] || GOLD : add.has(n.id) ? ADD : "#4d5860"; c.fillRect(n.x * MS - r, n.y * MS - r, r * 2, r * 2); } }
  mg.clearRect(0, 0, 340, 340); mg.drawImage(mini, 0, 0); mg.strokeStyle = "#fff1c9"; mg.lineWidth = 2; mg.strokeRect(170 + tl.x * MS, 170 + tl.y * MS, (br.x - tl.x) * MS, (br.y - tl.y) * MS);
}
M.onpointerdown = M.onpointermove = (e) => { if (!e.buttons) return; if (hover) tip(null); const r = M.getBoundingClientRect(); move = null; view.x = ((e.clientX - r.left) / r.width * 340 - 170) / MS; view.y = ((e.clientY - r.top) / r.height * 340 - 170) / MS; draw(); };

// ---------- numbers
const RES = [["Fire", "FireResist"], ["Cold", "ColdResist"], ["Lightning", "LightningResist"], ["Chaos", "ChaosResist"]];
const MORE = { AverageHit: "ดาเมจต่อฮิต", AverageBurstDamage: "Burst", AreaOfEffectRadiusMetres: "รัศมี AoE (ม.)", Duration: "อยู่นาน (วิ)", HitRate: "ฮิต/วินาที", ManaCost: "มานาที่ใช้", Life: "Life", EnergyShield: "Energy Shield", Mana: "Mana", SpiritUnreserved: "Spirit ว่าง", Evasion: "Evasion", Armour: "Armour", CritChance: "Crit %", Speed: "ครั้ง/วินาที", Str: "Str", Dex: "Dex", Int: "Int", BlockChance: "Block %" };
const NAMES = { CombinedDPS: "DPS", TotalEHP: "EHP", ...MORE, FireResist: "Fire Res", ColdResist: "Cold Res", LightningResist: "Lightning Res", ChaosResist: "Chaos Res" };
const counted = new Map();
function count(e, key, to) {
  const from = counted.get(key) ?? to; counted.set(key, to); if (calm || from === to) { e.textContent = fmt(to); return; }
  const t0 = performance.now(), my = e.run = {}; const tick = (t) => { if (e.run !== my) return; const p = Math.min(1, Math.max(0, (t - t0) / 600)); e.textContent = fmt(from + (to - from) * (1 - (1 - p) ** 3)); if (p < 1) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
}
// Whether the build can keep going. The same rule as runs_out of the engine: empty within a minute, and sooner than before
const POOL = { Mana: "มานา", Life: "เลือด", EnergyShield: "Energy Shield" };
const runsOut = (a, b) => Object.keys(POOL).map((pool) => ({ pool, before: a[pool + "Lasts"], after: b[pool + "Lasts"] })).filter((x) => x.after != null && x.after < 60 && (x.before == null || x.after < x.before * .95));
const drySay = (list) => (list || []).map((x) => `${POOL[x.pool]}จะหมดใน ${fmt(x.after)} วินาที ${x.before == null ? "(เดิมไม่หมด)" : `(เดิม ${fmt(x.before)})`}`).join(" · ");
const dryRow = (list) => list?.length ? el("small", { className: "down dry", textContent: "ถ้าใช้ไม่หยุด " + drySay(list) }) : "";
function deltas(a, b) {
  const all = document.createDocumentFragment(); all.append(numbers(a, b), dryRow(runsOut(a, b))); return all;
}
function numbers(a, b) {
  const t = el("table"); for (const k in NAMES) { const x = a[k] || 0, y = b[k] || 0; if (Math.abs(x - y) < .005) continue; const points = k.endsWith("Resist") || NAMES[k].includes("%"); t.append(el("tr", {}, el("th", { textContent: NAMES[k] }), el("td", { textContent: `${fmt(x)} → ${fmt(y)}` }), el("td", { className: y > x ? "up" : "down", textContent: points ? `${y > x ? "+" : ""}${fmt(y - x)}` : pct(x, y) }))); }
  return t.rows.length ? t : el("small", { textContent: "ตัวเลขไม่เปลี่ยนใน PoB" });
}
for (const [k, label] of [["CombinedDPS", "ดาเมจต่อวินาที"], ["TotalEHP", "ความอึด (EHP)"]]) $("hero").append(el("div", {}, el("span", { textContent: label }), el("b", { id: "h" + k }), el("br"), el("i", { id: "d" + k, className: "chip" })));
for (const [name, k] of RES) { const row = el("div", { className: "gauge", id: "r" + k }, el("span", { textContent: name }), el("div", {}, el("i")), el("b")); row.style.setProperty("--k", `var(--${name.toLowerCase()})`); $("res").append(row); }
for (const k in MORE) $("more").append(el("div", {}, el("dt", { textContent: MORE[k] }), el("dd", { id: "m" + k })));

// PoB's own warnings. Attributes and gem limits have their own place on the page
const ALERTS = [
  [/^You have (\d+) Weapon set (\d) passives available/, (n, set) => `เซ็ต ${set} ยังมีแต้มให้ลงอีก ${n} แต้ม`],
  [/^You do not have enough (.+?) to use: (.+)/, (pool, what) => `${pool} ไม่พอให้กด ${what} แม้แต่ครั้งเดียว`],
  [/^Your unreserved (\w+) is/, (pool) => `${pool} ถูกจองจนไม่เหลือ`],
  [/^Enabled charms exceed .*\((\d+) enabled, (\d+)/, (n, most) => `เปิด Charm ไว้ ${n} อัน แต่มีช่อง ${most} ช่อง`],
  [/^You are exceeding jewel limit with the jewel (.+)/, (what) => `ใส่ Jewel ${what} เกินจำนวนที่เกมให้`],
];
const warnThai = (line) => { for (const [re, f] of ALERTS) { const m = line.match(re); if (m) return f(...m.slice(1)); } return line; };
const ESTIMATE = "เป็นค่าประมาณ: PoB ยังไม่มีตัวเลขของ Squire จึงคิดด้วยระบบมินเนี่ยนของ PoB กับค่าพื้นฐานจาก poe2db และนับดาเมจอาวุธเต็ม ใช้เทียบของกับเจมได้ดีกว่าเทียบกับตัวเลขในเกม";
function showMinion() {
  const m = S.minion, B = $("minionBox"), his = S.squire && S.main_skill === S.squire.group; B.hidden = !m; $("hCombinedDPS").parentNode.firstChild.textContent = m && !m.unknown ? his ? "ดาเมจของ Squire" : "ดาเมจมินเนี่ยน (ต่อตัว)" : "ดาเมจต่อวินาที"; if (!m) return;
  const row = (name, value, note) => el("div", { className: "keep" }, el("span", { textContent: name }), el("b", {}, value), note ? el("small", { textContent: note }) : "");
  if (m.unknown) return B.replaceChildren(el("h3", { textContent: "มินเนี่ยน" }), el("small", { className: "warn", textContent: `PoB ไม่มีตัวเลขของ ${m.name} ดาเมจและเลือดของตัวนี้จึงไม่อยู่ในหน้านี้ ไม่ได้แปลว่าเป็น 0` }));
  const many = (count) => run("กำลังคำนวณ…", async () => { await call("gem", { group: S.main_skill, count }); }), step = (text, name, count) => { const b = el("button", { textContent: text, disabled: count < 1 || count > 50, onclick: () => many(count) }); b.setAttribute("aria-label", name); return b; };
  const pickSkill = el("select", { onchange: () => run("กำลังคำนวณ…", async () => { await call("main_skill", { group: S.main_skill, minion_skill: +pickSkill.value }); }) }, ...m.skills.map((n, i) => el("option", { value: i + 1, textContent: n }))); pickSkill.value = m.skill; pickSkill.setAttribute("aria-label", "ท่าของมินเนี่ยน");
  B.replaceChildren(el("div", { className: "line" }, el("h3", { textContent: "มินเนี่ยน" }), el("b", { textContent: m.name })),
    ...(his ? [] : [m.limit ? row("จำนวนสูงสุด", fmt(m.limit)) : row("จำนวน", el("span", { className: "many" }, step("−", "ลดจำนวนมินเนี่ยน", m.count - 1), fmt(m.count), step("+", "เพิ่มจำนวนมินเนี่ยน", m.count + 1)), "แต่ละตัวจอง Spirit"),
    row("ดาเมจรวมทุกตัว", fmt(m.total), "ถ้าทุกตัวตีเป้าเดียวกันตลอด")]),
    ...(his ? squireDamage() : m.skills.length > 1 ? [row("ท่าที่ใช้คิด", pickSkill)] : []),
    ...(his ? [row("More Damage จากใช้หลายสกิล", `+${S.squire.more}%`, "คิดว่าใช้ครบทุกสกิลใน 8 วินาที"), row("EHP", fmt(m.ehp))] : []),
    row(his ? "เลือด" : "เลือดต่อตัว", fmt(m.life) + (m.energy_shield ? ` + ES ${fmt(m.energy_shield)}` : "")), row("Fire / Cold / Lightning / Chaos", `${fmt(m.fire)} / ${fmt(m.cold)} / ${fmt(m.lightning)} / ${fmt(m.chaos)}%`),
    ...(m.revive ? [row("ตายแล้วกลับมาใน", `${fmt(m.revive)} วินาที`)] : []), ...(his ? [el("small", { className: "warn", textContent: ESTIMATE })] : []));
}
function showKeep(old) {
  const u = S.upkeep, rows = [], per = (v) => `${fmt(Math.abs(v))}/วิ`; let bad = 0;
  const row = (kind, name, verdict, detail) => { if (kind === "down") bad++; rows.push(el("div", { className: "keep" }, el("span", { textContent: name }), el("b", { className: kind, textContent: verdict }), detail ? el("small", { textContent: detail }) : "")); };
  for (const p of u.pools) {
    const flow = [p.cost ? `สกิลใช้ ${per(p.cost)}` : "", p.regen > 0 ? `ฟื้น ${per(p.regen)}` : p.regen < 0 ? `ไหลออก ${per(p.regen)}` : "", p.leech ? `ดูด ${per(p.leech)}` : ""].filter(Boolean).join(" · ");
    if (p.lasts != null) row("down", POOL[p.pool], `หมดใน ${fmt(p.lasts)} วินาที`, flow + (p.uses ? ` · จากเต็มกดได้ ${fmt(p.uses)} ครั้ง` : ""));
    else if (p.idle != null) row("warn", POOL[p.pool], "พอ ถ้าตีโดน", `${flow} · หยุดตี หมดใน ${fmt(p.idle)} วินาที`);
    else row(p.cost ? "up" : "", POOL[p.pool], p.cost ? "พอ" : `+${per(p.net)}`, p.cost || p.leech ? flow : "");
  }
  for (const l of u.lacks) row("down", l.attribute, `ขาด ${fmt(l.need - l.have)}`, `มี ${fmt(l.have)} ต้องใช้ ${fmt(l.need)}${l.by ? ` (${l.by})` : ""}`);
  if (u.weakest_hit) row("", "ฮิตเดียวที่รับไหว", fmt(u.weakest_hit.amount), `น้อยสุดคือ ${u.weakest_hit.type} ตอนเลือดเต็ม แรงกว่านี้ตายทันที`);
  for (const w of u.warnings) if (!/requirement of|(?:passive|ascendancy) points allocated|lineage support|gem groups|too many gems/i.test(w)) rows.push(el("small", { className: "warn", textContent: warnThai(w) }));
  const worse = old ? runsOut(old, S.stats) : [];
  $("keepBox").title = "คิดจากการใช้สกิลหลักไม่หยุด ไม่รวมขวด การฆ่า และ Energy Shield ที่ชาร์จเอง";
  $("keepBox").replaceChildren(el("div", { className: "line" }, el("h3", { textContent: "ใช้ไหวไหม" }), el("b", { className: bad ? "down" : "up", textContent: bad ? `ขาด ${bad} อย่าง` : "ไหว" })), ...(worse.length ? [el("small", { className: "down dry", textContent: "ที่เพิ่งเปลี่ยนไป ทำให้" + drySay(worse) })] : []), ...rows);
}
// PoB's whole panel, read only while it is open
let allN = 0;
async function showAll() {
  if (!$("allBox").open) return; const my = ++allN, r = await call("numbers").catch(() => null); if (!r || my !== allN) return;
  $("all").replaceChildren(...r.rows.map((x) => x.value == null ? el("h3", { textContent: x.label }) : el("div", {}, el("dt", { textContent: x.label }), el("dd", { textContent: x.value }))));
}
$("allBox").ontoggle = showAll;

function showStats(old, sameSkill) {
  const s = S.stats; showMinion(); showKeep(sameSkill && old); showAll();
  for (const k of ["CombinedDPS", "TotalEHP"]) { count($("h" + k), k, s[k] || 0); const c = $("d" + k), a = old?.[k]; if (a != null && Math.abs(a - (s[k] || 0)) > .005) { c.textContent = pct(a, s[k] || 0); c.className = "chip " + (s[k] > a ? "up" : "down"); $("h" + k).classList.remove("flash"); void $("h" + k).offsetWidth; $("h" + k).classList.add("flash"); } else c.textContent = ""; }
  for (const [, k] of RES) { const v = s[k] || 0, r = $("r" + k); r.classList.toggle("neg", v < 0); r.querySelector("i").style.width = Math.max(0, Math.min(100, v / 75 * 100)) + "%"; r.querySelector("b").textContent = Math.round(v) + "%"; }
  for (const k in MORE) { count($("m" + k), k, s[k] || 0); $("m" + k).parentNode.hidden = s[k] == null; }
  const KEY = ["enemyIsBoss", "multiplierRage", "conditionEnemyArmourBroken"], weight = (o) => (KEY.indexOf(o.id) + 1) || 9;
  const C = $("assume"), short = (o) => o.value === true ? o.label.replace(/\?$/, "") : `${o.label}: ${o.value}`; $("assumeSum").textContent = "คิดที่ " + [...S.config].sort((a, b) => weight(a) - weight(b)).slice(0, 3).map(short).join(" · ") + (S.config.length > 3 ? ` และอีก ${S.config.length - 3} ข้อ` : "");
  C.replaceChildren(...S.config.map((o) => optionRow(o)));
}
// ---------- what the numbers assume (PoB's Config)
const setOption = (o, value) => run("กำลังคำนวณ…", async () => { const v = await call("config", { set: { [o.id]: value } }); return `${o.label} · DPS ${fmt(v.stats.CombinedDPS)}`; });
function optionRow(o) {
  const label = el("span", { textContent: o.label }); let input;
  if (typeof o.value === "boolean") { input = el("input", { type: "checkbox", checked: o.value }); input.onchange = () => setOption(o, input.checked); }
  else if (o.choices) { input = el("select", {}, ...o.choices.map((c) => el("option", { value: String(c.value), textContent: c.label }))); input.value = String(o.value); input.onchange = () => setOption(o, o.choices.find((c) => String(c.value) === input.value).value); }
  else if (typeof o.value === "number" || o.type === "number") { input = el("input", { type: "number", value: o.value ?? "" }); input.onchange = () => input.value !== "" && setOption(o, +input.value); }
  else input = el("button", { textContent: String(o.value ?? "เลือก"), ariaLabel: `เปลี่ยน ${o.label}`, onclick: () => openConfig(o.label) });
  return el("label", { className: "line opt" }, label, input);
}
let cfgN = 0, cfgT;
async function showConfig() {
  const my = ++cfgN, query = $("cfgQ").value.trim(), r = await call("config", query ? { query } : {}).catch((e) => ({ error: e.message })); if (my !== cfgN) return;
  $("cfgList").replaceChildren(...(r.error ? [el("p", { className: "down", textContent: r.error })] : r.options.length ? r.options.map((o) => { const row = optionRow(o); if (!o.used) { row.classList.add("off"); row.title = "ตอนนี้ไม่มีอะไรในบิลด์ใช้เงื่อนไขนี้"; } return row; }) : [el("p", { textContent: "ไม่มีเงื่อนไขที่ตรง" })]));
}
const openConfig = (query) => { $("cfgQ").value = query; if (!$("cfg").open) $("cfg").showModal(); showConfig(); };
$("cfgBtn").onclick = () => openConfig(""); $("cfgQ").oninput = () => { clearTimeout(cfgT); cfgT = setTimeout(showConfig, 200); };

// ---------- weapon sets and attribute passives on the tree
// Holds a weapon set: from the bar over the tree, the gear and the row of weapons alike
const hold = (set) => +set > 0 && S.weapon_set !== +set && run("กำลังสลับอาวุธ…", async () => { const v = await call("weapon_set", { set: +set }); return `ถืออาวุธเซ็ต ${set}: ` + (v.weapons.filter((w) => w.weapon_set === +set).map((w) => w.name).join(" + ") || "ว่าง"); });
// Looking at one set, and then holding another: look at that one
const holdAndLook = (set) => { if (+look > 0) { look = String(set); showSets(); showAttrs(); draw(); } hold(set); };
function showSets() {
  const p = S.points, counts = { 0: p.main }; p.weapon_sets.forEach((n, i) => counts[i + 1] = n);
  if (+look > p.weapon_sets.length) look = "all";
  const box = $("sets"), one = (v, text, n) => { const b = el("button", { onclick: () => { look = String(v); showSets(); showAttrs(); draw(); hold(v); } }, el("i"), text, n == null ? "" : el("small", { textContent: n })); b.setAttribute("aria-pressed", String(v) === look); b.style.setProperty("--k", v === "all" ? "#ece6d8" : v ? SETS[v] : GOLD); b.title = v === "all" ? "แสดงทุกแต้ม" : v ? `ถืออาวุธเซ็ต ${v} และเน้นแต้มของเซ็ตนี้ แต้มใหม่จะลงเซ็ตนี้` : "เน้นแต้มผังหลัก"; return b; };
  keep(box, () => box.replaceChildren(one("all", "ทั้งหมด"), one(0, "หลัก", counts[0]), ...p.weapon_sets.map((n, i) => one(i + 1, `เซ็ต ${i + 1}`, n))));
  $("setsNote").textContent = +look > 0 ? `แต้มใหม่จะลงเซ็ต ${look} (ใช้ได้ ${p.weapon_set_max} แต้ม)` : ""; $("setsNote").hidden = !(+look > 0);
}
const ATTRS = [["str", "Str", "Strength"], ["dex", "Dex", "Dexterity"], ["int", "Int", "Intelligence"]];
const giveAttribute = (ids, a, name) => run("กำลังคำนวณ…", async () => { const v = await call("attribute", { nodes: ids, attribute: a }); return `ตั้ง ${ids.length} โหนดเป็น ${name} แล้ว · DPS ${fmt(v.stats.CombinedDPS)}`; });
function showAttrs() {
  const c = S.attribute_choice, ids = (name) => Object.keys(S.attributes).filter((i) => S.attributes[i] === name).map(Number), box = $("attrs"); box.hidden = !Object.keys(S.attributes).length; if (box.hidden) return;
  const see = (list) => () => { found = list.map((i) => nodes.get(i)).filter(Boolean); foundSet = new Set(list); foundAt = -1; frame(found, 900, .3); };
  keep(box, () => box.replaceChildren(el("div", { className: "line" }, el("span", { textContent: "โหนด Attribute ที่เลือกไว้" })), el("div", { className: "chips" }, ...ATTRS.map(([k, short, name]) => el("button", { title: `ดูโหนดที่เลือก ${name}`, onclick: see(ids(name)) }, short + " ", el("b", { textContent: c[k] }))), ...(c.unset.length ? [el("button", { className: "unset", title: "ดูโหนดที่ยังไม่ได้เลือก", onclick: see(c.unset) }, "ยังไม่ระบุ ", el("b", { textContent: c.unset.length }))] : [])),
    ...(c.unset.length ? [el("small", { textContent: `${c.unset.length} โหนดนี้ในโค้ดไม่ได้บอกว่าเลือกอะไร PoB จึงไม่นับ ถ้ารู้ว่าในเกมเลือกอะไรไว้ ตั้งที่นี่ได้ หรือคลิกขวาที่โหนดทีละจุด` }), el("div", { className: "chips" }, ...ATTRS.map(([k, short, name]) => el("button", { textContent: "ตั้งทั้งหมดเป็น " + short, onclick: () => giveAttribute(c.unset, k, name) })))] : [])));
}
// What a passive waits for: met by the build (way names what does it), met only because the config says so, or not met
const condThai = (t) => inThai(t).replace(/consumed an? (\w+) Charge/, "เพิ่งใช้ $1 Charge").replace(/^(ศัตรู|ตัวเรา) not /, "$1 ไม่ ");
const condRows = (list) => list.map((c) => el("small", { className: "cond" + (!c.on ? " off" : c.sure ? "" : " shaky"), textContent: `เงื่อนไข: ${condThai(c.text)} · ` + (!c.on ? `ตอนนี้ไม่นับ${c.way ? ` แต่บิลด์ทำได้จาก ${c.way}` : ""}` : c.sure ? c.way ? `ทำได้จาก ${c.way}` : "ได้จากของที่ใส่อยู่" : "นับตามที่ตั้งไว้ แต่ไม่เจออะไรในบิลด์ที่ทำให้เกิดแน่ๆ") }));
// Options of the config that make the numbers wrong: with a button to put them right
const HINT = {
  armour_broken: (h) => [`บิลด์นี้ทำเกราะศัตรูแตกได้ (${h.ways.join(", ")}) แต่ Config ไม่ได้ติ๊ก Armour Broken ตัวเลขจึงอาจต่ำกว่าจริง`, "ติ๊กเมื่อในเกมเกราะบอสแตกหมดเกือบตลอด" + (h.used_up_by.length ? ` ระวัง: ${h.used_up_by.join(", ")} ใช้เกราะแตกทิ้ง ตัวเลขหลังติ๊กจะสูงกว่าจริงถ้าไม่ได้ทำให้แตกใหม่` : ""), "ติ๊กให้แล้วคิดใหม่", true],
  rage_below_max: (h) => [`Config ตั้ง Rage ไว้ ${h.value} ${h.value < h.max ? `แต่บิลด์นี้มีได้ถึง ${h.max} ตัวเลขจึงต่ำกว่าตอน Rage เต็ม` : "เท่าเพดานพอดี"} และ "+1 to Maximum Rage" จะดูเหมือนไม่ช่วยอะไร`, `ตั้งเป็นเต็มเมื่อในเกม Rage เต็มเกือบตลอด (ได้จาก ${h.ways.slice(0, 4).join(", ")}) PoB จะตัดให้ไม่เกินเพดานเอง`, "ตั้ง Rage เต็ม", h.suggest],
  leeching: (h) => [`บิลด์นี้ดูดเลือดหรือมานาได้${h.ways.length ? ` (${h.ways.slice(0, 4).join(", ")})` : ""} แต่ Config ไม่ได้ติ๊ก ${h.label.replace(/^Are you |\?$/g, "")} โบนัสอย่าง "Damage while Leeching" จึงไม่ถูกคิด`, "ติ๊กเมื่อตอนตีบอสดูดอยู่เกือบตลอด", "ติ๊กให้แล้วคิดใหม่", true],
};
const hintBox = (h, then) => { const [text, more, button, value] = HINT[h.kind](h); return el("div", {}, el("span", {}, text, el("small", { textContent: more })), el("button", { className: "main", textContent: button, onclick: () => run("กำลังคำนวณ…", async () => { const was = S.stats.CombinedDPS, v = await call("config", { set: { [h.id]: value } }); then?.(); return `แก้ Config แล้ว · DPS ${pct(was, v.stats.CombinedDPS)}`; }) })); };
function showHints() { $("cfgHints").replaceChildren(...S.config_hints.map((h) => hintBox(h))); }
// The permanent rewards of quests: which are done only the player knows, so the ones their level can have are ticked for them to check, and nothing is taken before the button
let questsOf;
function showQuests() {
  const q = S.quest_rewards, box = $("questBox"); box.hidden = !q; if (!q) return; const bare = !q.taken && q.missing > 0; box.classList.toggle("bare", bare);
  box.children[0].textContent = bare ? "ยังไม่ได้นับรางวัลเควสต์ถาวร Life, Spirit และ Resistance จึงอาจต่ำกว่าตัวละครจริง" : `รางวัลเควสต์ถาวร · ติ๊กไว้ ${q.taken}`;
  if (box.open) listQuests();
}
async function listQuests() {
  const my = questsOf = {}, r = await call("quests").catch((e) => ({ error: e.message })); if (my !== questsOf) return; if (r.error) return $("quests").replaceChildren(el("p", { className: "down", textContent: r.error }));
  const none = !r.rewards.some((x) => x.taken), rows = r.rewards.map((x) => {
    const where = x.act ? `${x.act} · ${x.area}` : "ช่วงท้ายเกม", was = x.options ? x.effect || false : x.taken;
    const input = x.options ? el("select", { ariaLabel: `${x.name} (${where})` }, el("option", { value: "", textContent: "ยังไม่ได้เลือก" }), ...x.options.map((o) => el("option", { value: o.effect, textContent: o.text, selected: o.effect === x.effect }))) : el("input", { type: "checkbox", checked: x.taken || none && x.level <= r.level });
    return { id: x.id, was, now: () => x.options ? +input.value || false : input.checked, row: x.options ? el("div", { className: "quest pick" }, input, el("small", { textContent: `${x.name} · ${where}` })) : el("label", { className: "quest" }, input, el("span", {}, x.text, el("small", { textContent: where }))) };
  });
  $("quests").replaceChildren(el("p", { textContent: none ? "ติ๊กไว้ให้ตามเลเวลแล้ว เอาออกถ้ายังไม่ได้ทำเควสต์นั้น ส่วนข้อที่มีให้เลือก ให้เลือกตามที่เลือกไว้ในเกม" : "ติ๊กเฉพาะเควสต์ที่ทำแล้วในเกม ไม่เสียแต้ม passive" }), ...rows.map((x) => x.row), el("button", { className: "main", textContent: "ใช้รางวัลที่ติ๊กไว้", onclick: () => {
    const set = Object.fromEntries(rows.filter((x) => x.now() !== x.was).map((x) => [x.id, x.now()])); if (!Object.keys(set).length) return say("รางวัลเควสต์ยังเหมือนเดิม");
    return run("กำลังคำนวณ…", async () => { const was = S.stats, v = await call("quests", { set }); return `ปรับรางวัลเควสต์แล้ว · Life ${fmt(was.Life)} → ${fmt(v.stats.Life)} · Spirit ${fmt(was.Spirit || 0)} → ${fmt(v.stats.Spirit || 0)}`; });
  } }));
}
$("questBox").ontoggle = () => { if ($("questBox").open) listQuests(); };
const optionName = (o) => o.label.replace(/^(Do you (have|use)|Are you on) /, "").replace(/\?$/, "");
const needRows = (list, dps) => (list || []).map((n) => el("small", { className: "warn needs" }, el("i", { textContent: n.on ? "นับอยู่แล้ว" : "ยังไม่นับ" }), n.on ? ` ${optionName(n)}: Config ติ๊กไว้แล้ว ตัวเลขจึงเท่ากันไม่ว่าจะใส่ชิ้นนี้หรือไม่` : ` ${optionName(n)}: ต้องติ๊กใน Config ถึงจะเห็นผล ถ้าติ๊ก DPS ${pct(dps, n.after.CombinedDPS)} (คิดเหมือนติดตลอดเวลา)`));
const needSay = (s) => { const n = (s.needs_config || []).filter((x) => !x.on); return n.length ? ` · ต้องติ๊ก ${n.map(optionName).join(", ")} ใน "เงื่อนไขทั้งหมด" ถึงจะเห็นผล` : ""; };
function showPlan() {
  const P = $("plan"); P.hidden = !plan; P.replaceChildren(); if (!plan) return;
  const close = el("button", { textContent: "ปิดแผน", onclick: () => run("", async () => { await call("clear_plan"); }) });
  if (plan.note) { P.append(el("p", { textContent: "ไม่เจอแผนที่ดีกว่าบิลด์ตอนนี้ ลองเพิ่มแต้มหรือเปลี่ยนเป้าหมาย" + (plan.only_sure ? " หรือปิดตัวเลือกไม่นับโหนดที่เงื่อนไขไม่แน่นอน" : "") }), close); return; }
  P.append(el("h2", { textContent: `แผน: เพิ่ม ${add.size} ถอด ${rem.size} โหนด` }), deltas(plan.before, plan.after));
  if (plan.worse.length) P.append(el("p", { className: "down", textContent: "รักษาไว้ไม่ได้: " + plan.worse.join(", ") }));
  if (plan.uncertain.length) P.append(el("p", { className: "down", textContent: `${plan.uncertain.length} โหนดในแผนนี้ได้ผลเพราะ Config ตั้งไว้ ไม่เจอว่าบิลด์ทำเองได้ ถ้าไม่แน่ใจ ติ๊ก "ไม่นับโหนดที่เงื่อนไขไม่แน่นอน" แล้วหาแผนใหม่` }));
  const list = el("ol", { id: "steps" });
  for (const s of plan.steps) {
    const n = nodes.get(s.id), icon = el("canvas", { width: 72, height: 72 }), ctx = icon.getContext("2d"), a = n && art.at.get(n.icon);
    const put = () => sprite(ctx, a, 36, 36, 34, 1); if (a && !put()) { let tries = 0; const again = () => { if (!put() && tries++ < 40) setTimeout(again, 100); }; again(); }
    list.append(el("li", {}, el("button", { onclick: () => n && fly(n.x, n.y, .3), onpointerenter: () => { spot = s.id; draw(); }, onpointerleave: () => { spot = null; draw(); } }, icon, el("span", {}, s.name, el("small", { textContent: s.stats }), ...condRows(s.conditions)), el("em", { textContent: s.points + " แต้ม" }))));
  }
  P.append(list, ...(plan.only_sure && plan.left_out.length ? [el("small", { id: "leftOut", textContent: "ข้ามเพราะเงื่อนไขไม่แน่นอน เช่น " + [...new Set(plan.left_out.map((n) => n.name))].slice(0, 6).join(", ") })] : []), el("div", { className: "pair" }, el("button", { className: "main", textContent: "ใช้แผนนี้", onclick: () => run("กำลังปรับ…", async () => { await call("apply_plan"); }) }), close));
}

// ---------- following the build
function agentDid(old) { // changes that do not show on the tree
  const now = (k) => JSON.stringify(S[k]) !== JSON.stringify(old[k]);
  const sets = (s) => s.item_sets.find((x) => x.active).id;
  if (sets(S) !== sets(old)) return "สลับเซ็ตของ";
  if (S.weapon_set !== old.weapon_set) return "สลับอาวุธเป็นชุด " + ROMAN[S.weapon_set];
  return [now("groups") && "ปรับเจม", now("items") && "เปลี่ยนของ", S.level !== old.level && "ตั้งเลเวล " + S.level, S.main_skill !== old.main_skill && "เปลี่ยนสกิลหลัก"].filter(Boolean).join(" และ");
}
// Passives clicked and not computed yet: they show at once, and the numbers follow
const pending = [];
function light(ids, animate = true) {
  const before = have, now = performance.now(); have = new Set(ids); for (const p of pending) for (const i of p.ids) if (p.on) have.delete(i); else { have.add(i); if (p.set && !nodes.get(i)?.asc) S.weapon_sets[i] ||= p.set; }
  const fresh = [...have].filter((i) => !before.has(i)), lost = [...before].filter((i) => !have.has(i)); quiet = mini = null; if (calm || !animate) return;
  let t = now; const waves = order(fresh, before), gap = Math.min(110, 1600 / Math.max(1, waves.length)); for (const w of waves) { for (const i of w) born.set(i, t); t += gap; } for (const i of lost) gone.set(i, now);
}
function show(old) {
  const was = old?.stats, before = new Set(old?.nodes); add = new Set(plan?.add || []); rem = new Set(plan?.remove || []); path = new Set();
  const same = old?.open && old.tree === S.tree && old.class === S.class, now = new Set(S.nodes), fresh = same ? S.nodes.filter((i) => !before.has(i)) : [], lost = same ? old.nodes.filter((i) => !now.has(i)) : []; light(S.nodes, same);
  $("title").textContent = $("title").title = S.name; const p = S.points, asc = S.ascendancy && S.ascendancy !== "None" ? S.ascendancy : "";
  $("sub").textContent = `${asc || S.class} เลเวล ${S.level} · ${p.used}/${p.at_level} แต้ม · asc ${p.ascendancy}/8${p.used > p.at_level ? " · แต้มเกินเลเวล" : ""}`; $("sub").title = `ใช้ไป: ผังหลัก ${p.main} + เซ็ตที่ลงมากสุด ${Math.max(...p.weapon_sets)}${p.from.free_mastery ? " + Weapon Mastery ฟรี 1" : ""}\nมีให้ใช้: เลเวล ${p.from.level} + เควสต์ ${p.from.quests}${p.from.ascendancy ? ` + Ascendancy ${p.from.ascendancy}` : ""}${p.from.free_mastery ? " + Mastery ฟรี 1" : ""}${p.from.league ? " + แต้มโบนัสของลีก (Martyr) 1" : ""}`; $("sub").classList.toggle("down", p.used > p.at_level);
  const dot = (v) => v.replace("_", "."), aged = S.tree !== S.latest_tree; $("data").textContent = `Tree ${dot(S.tree)} · PoB ${S.pob}`; $("data").hidden = aged; $("oldTree").hidden = !aged; $("oldTree").textContent = `Tree เก่า ${dot(S.tree)} · แปลงเป็น ${dot(S.latest_tree)}`;
  $("pts").setAttribute("aria-label", `ใช้ ${p.used} จากราว ${p.at_level} แต้ม`); $("pts").firstChild.style.width = Math.min(100, p.used / p.at_level * 100) + "%";
  const c = art.classes.find((c) => c.name === S.class), face = c && single(c.ascendancies.find((a) => a.name === asc)?.background.image || c.background.image, 3); if (face && $("face").getAttribute("src") !== face) $("face").src = face;
  $("asc").disabled = !asc; $("undo").disabled = !S.undo; $("skillbox").hidden = !S.skills.length;
  if (held) keep(HOME, () => tip(nodes.get(held.id), pinAt, true)); else if (hover) tip(nodes.get(hover.id) || null, pinAt);
  $("skill").replaceChildren(...S.skills.map((s, i) => el("option", { value: i + 1, textContent: s || "กลุ่ม " + (i + 1) }))); $("skill").value = S.main_skill;
  const planned = $("plan").hidden && plan; keep($("side"), () => { showStats(was, same && old.main_skill === S.main_skill); showHints(); showQuests(); showSets(); showAttrs(); showPlan(); if (planned) { $("tab").children[0].click(); } showGems(); showItems(old); showTab(); }); if (planned) $("plan").scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  if (!mine && same && (fresh.length || lost.length)) { say(`agent ${fresh.length ? "อัป " + fresh.length + " โหนด" : ""}${fresh.length && lost.length ? " และ" : ""}${lost.length ? "ถอด " + lost.length + " โหนด" : ""} · DPS ${fmt(was.CombinedDPS)} → ${fmt(S.stats.CombinedDPS)}`, "agent"); frame([...fresh, ...lost].map((i) => nodes.get(i)).filter(Boolean), 1100, .22); }
  else if (!mine && same) { const what = agentDid(old); if (what) say(`agent ${what} · DPS ${fmt(was.CombinedDPS)} → ${fmt(S.stats.CombinedDPS)}`, "agent"); }
  if (plan?.add?.length) frame([...add, ...rem].map((i) => nodes.get(i)).filter(Boolean), 1000, .24);
  if (first || !same) { first = false; const s = size(); view = { x: 0, y: 0, k: Math.min(s.cx * 2, s.h) / 30000 }; fit(); }
  draw();
}
// ---------- the builds open at once, each with an engine of its own
let openTabs = [];
const goTab = (id) => location.assign("/?tab=" + id);
const newTab = (args) => run("กำลังเปิดแท็บ…", async () => { goTab((await call("open_tab", args)).id); });
function showTabs({ tabs, closed }) {
  openTabs = tabs; document.title = (tabs.find((t) => String(t.id) === TAB)?.name || "") + " · PoE2 Studio";
  keep($("tabs"), () => $("tabs").replaceChildren(...tabs.map((t) => {
    const now = String(t.id) === TAB, name = t.name || "แท็บใหม่", a = el("a", { href: "/?tab=" + t.id, title: name + (t.chats.length ? "\nแชทที่ทำงานในแท็บนี้: " + t.chats.join(", ") : "") + (t.awake ? "" : "\nหลับอยู่ ไม่ใช้แรมจนกว่าจะเปิด") }, t.chats.length ? el("i", { className: "dot on" }) : "", name);
    if (now) a.setAttribute("aria-current", "page");
    return el("span", { className: "tab" }, a, tabs.length > 1 ? el("button", { textContent: "✕", ariaLabel: "ปิดแท็บ " + name, onclick: () => run("กำลังปิดแท็บ…", async () => { await call("close_tab", { id: t.id }); if (now) return goTab(tabs.find((x) => x !== t).id); return `ปิด "${name}" แล้ว`; }) }) : "");
  }), ...(tabs.length < 4 ? [el("button", { textContent: "+ แท็บ", title: "เปิดอีกบิลด์พร้อมกัน", onclick: () => newTab({}) }), el("button", { textContent: "คัดลอกเป็นแท็บใหม่", title: "ลองแก้ในสำเนา บิลด์นี้ไม่เปลี่ยน", onclick: () => newTab({ copy: true }) }),
    closed ? el("button", { textContent: "↶ " + closed, title: "เปิดแท็บที่เพิ่งปิดกลับมา", onclick: () => newTab({ closed: true }) }) : ""] : [])));
}
async function follow() {
  let rev = "", pulse = "";
  for (;;) try {
    const r = await fetch("/api/view?" + new URLSearchParams({ ...(TAB && { tab: TAB }), since: rev, pulse })); if (!r.ok) throw 0; const v = await r.json(); if (v.error) throw 0;
    if (v.gone) return location.replace("/"); TAB ||= String(v.tab); pulse = v.pulse; showTabs(v); if (v.rev === rev) continue;
    const old = S, start = rev === ""; rev = v.rev; S = v.state; plan = v.plan; if (S.tree !== treeId) await loadTree(); show(old); document.body.classList.remove("loading");
    if (start && !old && !S.points.used) openBuild();
  } catch { say("ติดต่อโปรแกรมไม่ได้ กำลังลองใหม่…", "bad"); rev = ""; await new Promise((r) => setTimeout(r, 2000)); }
}

// ---------- pointing
const hit = (e) => { const r = C.getBoundingClientRect(), p = world(e.clientX - r.left, e.clientY - r.top); let best = null, bd = 1 / 0; for (const n of nodes.values()) { if (!shown(n) || isStart(n)) continue; const d = Math.hypot(n.x - p.x, n.y - p.y); if (d < Math.max(FRAME(n), 9 / view.k) && d < bd) { bd = d; best = n; } } return best; };
let tipT, tipN = 0, held = null, pinAt = null, pinBack = C; // held: the node whose info stays open, with a button, for fingers and keys
const HOME = document.querySelector("main");
function tip(n, e, stay = false) {
  clearTimeout(tipT); const my = ++tipN, T = $("tip"); hover = n; held = n && stay ? n : null; pinAt = e; C.classList.toggle("node", !!n); path = new Set(); draw(); if (!n) { T.hidden = true; return; }
  const on = have.has(n.id), way = on ? [n.id] : reach(n.id); pathCut = on; path = new Set(way || []);
  const info = el("div", {}, el("small", { textContent: "กำลังคำนวณ…" })), set = S.weapon_sets[n.id], gives = on && S.attributes[n.id], gem = on && n.type === "Socket" && S.items.find((i) => i.slot === "Jewel " + n.id && i.name), name = gem ? gem.name : gives === "Attribute" ? "Attribute (ยังไม่ระบุ)" : gives || n.name, lines = gem ? gem.lines || [] : gives === "Attribute" ? ["ไม่ได้บอกว่าเลือก Str, Dex หรือ Int จึงไม่ถูกนับใน PoB"] : gives && ATTRS.some((a) => a[2] === gives) ? n.stats.map((s) => s.replace("any Attribute", gives)) : n.stats, what = (n.asc || { Normal: "โหนดเล็ก", Socket: "ช่อง Jewel" }[n.type] || n.type) + (gem && gem.base && gem.base !== gem.name ? ` · ${gem.base}` : "") + (on ? " · มีอยู่แล้ว" : way ? ` · ใช้ ${way.length} แต้ม` : "") + (set ? ` · อาวุธเซ็ต ${set}` : !on && way && +look > 0 && !n.asc && !/Keystone|Socket/.test(n.type) ? ` · จะลงเซ็ต ${look}` : "");
  const does = (k) => `${on ? "ถอด" : "อัป"} ${k} โหนด`, go = stay && way && (on || !n.set_only) && el("button", { className: "main", textContent: on ? "ถอดโหนดนี้" : does(way.length), onclick: (x) => { unpin(x.detail ? C : pinBack); take(n); } });
  if (T.parentNode !== HOME) HOME.append(T); T.className = "glass" + (stay ? " stay" : ""); delete T.dataset.rarity;
  T.replaceChildren(el("div", { className: "head" }, el("b", { textContent: name }), el("small", { textContent: what })), ...lines.map((s) => el("p", { textContent: s })), el("footer", {}, info, ...(stay && gives ? [el("div", { className: "chips" }, ...ATTRS.map(([k, short, full]) => { const b = el("button", { textContent: short, onclick: (x) => { unpin(x.detail ? C : pinBack); giveAttribute([n.id], k, full); } }); b.setAttribute("aria-pressed", gives === full); b.setAttribute("aria-label", "ให้โหนดนี้เป็น " + full); return b; }))] : []), ...(stay && n.type === "Socket" && on ? [el("button", { textContent: gem ? "ดูหรือเปลี่ยนเม็ดนี้" : "ใส่เม็ดในช่องนี้", onclick: (x) => { unpin(x.detail ? C : pinBack); openSlot(gem || S.items.find((i) => i.slot === "Jewel " + n.id) || { slot: "Jewel " + n.id, label: "Jewel" }); } })] : []), ...(stay ? [el("div", { className: "pair" }, go || el("span"), el("button", { textContent: "ปิด", onclick: (x) => unpin(x.detail ? C : pinBack) }))] : [])));
  T.hidden = false; if (stay) $("heard").textContent = [name, what, ...lines].join(" · ");
  const place = () => {
    const w = T.offsetWidth, h = T.offsetHeight, W = document.documentElement.clientWidth, right = innerWidth > 820 ? W - 376 : W; let x = e.clientX + 22 + w > right ? e.clientX - w - 22 : e.clientX + 22, y = e.clientY - 20;
    if (stay && innerWidth <= 820) { x = Math.min(e.clientX - w / 2, W - w - 8); y = e.clientY + 30 + h < innerHeight - 8 ? e.clientY + 30 : e.clientY - 30 - h; }
    T.style.left = Math.max(8, x) + "px"; T.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + "px";
  }; place();
  // A Weapon Mastery goes to one weapon set, chosen here as in the game; it takes the place of the one that set has
  const pick = stay && way && n.set_only && el("div", { className: "sets" }, el("small", { textContent: "เลือกเซ็ตอาวุธ" }), ...S.points.weapon_sets.map((_, i) => {
    const k = i + 1, mine = set === k, there = [...nodes.values()].find((m) => m.set_only && m !== n && S.weapon_sets[m.id] === k), says = el("small", { textContent: mine ? "อยู่เซ็ตนี้" : there ? `แทน ${there.name.replace("Weapon Mastery: ", "")}` : "ว่าง" });
    const b = el("button", { disabled: mine, onclick: (x) => { unpin(x.detail ? C : pinBack); run("กำลังคำนวณ…", async () => { const r = await call("change", { ...(on ? { remove: [n.id] } : {}), add: [n.id], weapon_set: k }); return `${n.name} อยู่เซ็ต ${ROMAN[k]} แล้ว · DPS ${fmt(r.before.CombinedDPS)} → ${fmt(r.stats.CombinedDPS)}`; }); } }, el("b", { textContent: "เซ็ต " + ROMAN[k] }), says, el("span"));
    b.style.setProperty("--k", SETS[k]); b.setAttribute("aria-pressed", mine); b.dataset.set = k; return b;
  })); if (pick) info.after(pick);
  if (n.set_only && !(on && !stay)) info.replaceChildren(...(stay ? [] : [el("small", { textContent: way ? "คลิกเพื่อเลือกเซ็ตอาวุธ" : "อัป Manifold Master ก่อน" })])); else if (n.set_only) info.replaceChildren(el("small", { textContent: "คลิกเพื่อย้ายเซ็ตหรือถอด" }));
  const count = async () => {
    if (n.set_only) {
      for (const b of pick ? pick.querySelectorAll("button:not(:disabled)") : []) { if (my !== tipN || busy) return; const v = await call("try", { ...(on ? { remove: [n.id] } : {}), add: [n.id], weapon_set: +b.dataset.set }).catch(() => null); if (v) { const a = v.before.CombinedDPS || 0, z = v.after.CombinedDPS || 0, d = b.lastChild; d.textContent = Math.abs(a - z) < .5 ? "DPS เท่าเดิม" : "DPS " + pct(a, z); d.className = Math.abs(a - z) < .5 ? "" : z > a ? "up" : "down"; } }
      return;
    }
    if (busy) { tipT = setTimeout(count, 170); return; }
    try { const v = await call("try", { [on ? "remove" : "add"]: [n.id], attribute: $("attr").value, ...target() }); if (my !== tipN) return; const ids = on ? v.removed : v.added; path = new Set(ids); if (go) go.textContent = does(ids.length); info.replaceChildren(...(stay ? [] : [el("small", { textContent: "คลิกเพื่อ" + does(ids.length) })]), deltas(v.before, v.after), ...(v.unequipped.length ? [el("small", { className: "down", textContent: "จะถืออาวุธคู่นี้ไม่ได้ ของที่หลุด: " + v.unequipped.map((u) => u.name).join(", ") })] : [])); }
    catch (x) { if (my !== tipN) return; info.replaceChildren(el("small", { textContent: x.message })); }
    place(); draw();
  }; tipT = setTimeout(count, 170);
}
function unpin(to = pinBack) { if ($("tip").contains(document.activeElement)) to.focus({ preventScroll: true }); tip(null); }
let turn = Promise.resolve();
function take(n) {
  if (busy && !pending.length) return run(); // something else is being computed: says so
  const on = have.has(n.id), p = { on, ids: on ? [n.id] : reach(n.id) || [], set: target().weapon_set }, args = { [on ? "remove" : "add"]: [n.id], attribute: $("attr").value, ...target() };
  const done = (ids) => { pending.splice(pending.indexOf(p), 1); light(ids); draw(); };
  pending.push(p); light(S.nodes); draw();
  turn = turn.then(() => run("กำลังคำนวณ…", async () => {
    const r = await call("change", args).catch((e) => { for (const i of p.ids) if (!S.nodes.includes(i)) delete S.weapon_sets[i]; done(S.nodes); throw e; }), got = {}; done(r.nodes);
    for (const i of r.added) if (r.attributes[i]) got[r.attributes[i]] = (got[r.attributes[i]] || 0) + 1; const chose = Object.entries(got).map(([k, v]) => `${k} ${v}`).join(", "); return `${on ? "ถอด " + r.removed.length : "อัป " + r.added.length} โหนด${chose ? ` (${chose})` : ""}${r.unequipped.length ? ` · หลุด: ${r.unequipped.map((u) => u.name).join(", ")}` : ""} · DPS ${fmt(r.before.CombinedDPS)} → ${fmt(r.stats.CombinedDPS)}`;
  }, 1500));
}
// Goes to a node and opens its info, for search and the arrow keys
function visit(n, back) { const r = C.getBoundingClientRect(), s = size(); spot = n.id; pinBack = back; fly(n.x, n.y, Math.max(view.k, .25)); tip(n, { clientX: r.left + s.cx, clientY: r.top + s.cy }, true); }
C.onkeydown = (e) => {
  const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key], from = nodes.get(spot);
  if (e.key === "Enter" && held?.set_only) return; if (e.key === "Enter" && held) { const n = held; tip(null); return take(n); } if (!d) return; e.preventDefault();
  let best = null, bd = 1 / 0; for (const n of nodes.values()) { if (!shown(n) || isStart(n) || n === from) continue; const x = n.x - (from || view).x, y = n.y - (from || view).y, along = x * d[0] + y * d[1], score = from ? along + 2 * Math.abs(x * d[1] + y * d[0]) : Math.hypot(x, y); if ((!from || along > 1) && score < bd) { bd = score; best = n; } }
  if (best) visit(best, C);
};
const fingers = new Map(); let drag = null, moved = false, pinch = 0;
C.onpointerdown = (e) => { fingers.set(e.pointerId, e); C.setPointerCapture(e.pointerId); if (fingers.size === 1) { drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; moved = false; } else { moved = true; if (hover) tip(null); const [a, b] = [...fingers.values()]; pinch = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); } };
C.onpointermove = (e) => {
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e);
  if (fingers.size > 1) { const [a, b] = [...fingers.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), r = C.getBoundingClientRect(), x = (a.clientX + b.clientX) / 2 - r.left, y = (a.clientY + b.clientY) / 2 - r.top, p = world(x, y); view.k = clampK(view.k * d / (pinch || d)); pinch = d; pin(p, x, y); move = drag = null; draw(); return; }
  if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!moved && Math.hypot(dx, dy) > 4) { moved = true; move = null; drag.vx = view.x; drag.vy = view.y; if (hover) tip(null); C.classList.add("drag"); } if (moved) { view.x = drag.vx - dx / view.k; view.y = drag.vy - dy / view.k; draw(); } return; }
  const n = hit(e); if (n !== hover && (n || !held)) tip(n, e);
};
const lift = (e) => { fingers.delete(e.pointerId); C.classList.remove("drag"); const was = drag; drag = null; return was && !moved; };
C.onpointerup = (e) => {
  if (!lift(e)) return; const n = hit(e), mouse = e.pointerType === "mouse"; if (!n || mouse) tip(null); if (!n) return;
  if (mouse && e.button) return; if (mouse && !n.set_only) take(n); else { pinBack = C; tip(n, { clientX: e.clientX, clientY: e.clientY }, true); } // a finger cannot hover: read first, then the button
};
C.oncontextmenu = (e) => { e.preventDefault(); const n = hit(e); if (n) { pinBack = C; tip(n, { clientX: e.clientX, clientY: e.clientY }, true); } };
C.onpointercancel = lift; C.onpointerleave = () => { if (!drag && !held) tip(null); };
C.addEventListener("wheel", (e) => { e.preventDefault(); if (hover) tip(null); const r = C.getBoundingClientRect(); zoom(e.clientX - r.left, e.clientY - r.top, Math.exp(-Math.sign(e.deltaY) * Math.min(120, Math.abs(e.deltaY) * (e.deltaMode ? 33 : 1)) * .0022)); }, { passive: false });
new ResizeObserver(draw).observe(C);

// ---------- controls
$("q").oninput = () => { const q = $("q").value.trim().toLowerCase(); found = q.length > 1 ? [...nodes.values()].filter((n) => shown(n) && !isStart(n) && (String(n.id) === q || (n.name + "\n" + n.stats.join("\n")).toLowerCase().includes(q))) : []; foundSet = new Set(found.map((n) => n.id)); foundAt = -1; $("count").textContent = q.length > 1 ? found.length : ""; draw(); };
$("find").onsubmit = (e) => { e.preventDefault(); if (!found.length) return; if (foundAt < 0) { const p = { ...view }; found.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y)); } foundAt = (foundAt + 1) % found.length; const n = found[foundAt]; $("count").textContent = `${foundAt + 1}/${found.length}`; visit(n, $("q")); };
$("fit").onclick = fit; $("asc").onclick = () => frame([...nodes.values()].filter((n) => n.asc === S.ascendancy), 350);
const undo = () => S?.undo && run("กำลังย้อน…", async () => { await call("undo"); }); $("undo").onclick = undo;
$("skill").onchange = () => run("กำลังคำนวณ…", async () => { await call("main_skill", { group: +$("skill").value }); });
$("copy").onclick = () => run("", async () => { const { code } = await call("export"); await navigator.clipboard.writeText(code); return "คัดลอกแล้ว นำไป Import ใน PoB ได้เลย"; });
seg("goal", "dps"); seg("attr", "dex"); for (const [i, o] of [["points", "pv"], ["respec", "rv"]]) ($(i).oninput = () => $(o).textContent = $(i).value)();
$("go").onclick = () => { if (busy) return; $("go").classList.add("busy"); $("go").textContent = "กำลังลองทีละโหนด…"; run("PoB กำลังลองโหนดให้ อาจใช้เวลาสักครู่", async () => { await call("plan", { goal: $("goal").value, points: +$("points").value, respec: +$("respec").value, attribute: $("attr").value, only_sure: $("onlySure").checked, ...target() }); }).finally(() => { $("go").classList.remove("busy"); $("go").textContent = "หาแผน"; }); };
const make = (cls, ascendancy) => { $("open").close(); first = true; run("กำลังสร้าง…", async () => { await call("new", { class: cls, level: Math.min(100, Math.max(1, Math.round(+$("level").value) || 1)), ...(ascendancy ? { ascendancy } : {}) }); }); };
function card(name, image, onclick) { return el("button", { onclick }, el("img", { src: single(image, 3) || "", alt: "" }), name); }
function pickClass() { $("classTitle").textContent = "เลือกอาชีพ"; $("classes").replaceChildren(...art.classes.filter((c) => c.ascendancies?.length).map((c) => card(c.name, c.background.image, () => pickAsc(c)))); }
function pickAsc(c) { $("classTitle").textContent = `${c.name}: เลือก ascendancy`; $("classes").replaceChildren(...c.ascendancies.map((a) => card(a.name, a.background.image, () => make(c.name, a.name))), card("ยังไม่เลือก", c.background.image, () => make(c.name)), el("button", { textContent: "← กลับ", onclick: pickClass })); }
function openBuild() {
  if (art) pickClass(); $("savedQ").value = ""; if (!$("open").open) $("open").showModal(); if ($("openTab").value === "pob") showPob();
  call("build_cards").then((l) => { cards = l; showSaved(); if (!l.length && $("openTab").value === "saved") $("tabCode").click(); }).catch((e) => { $("savedNote").textContent = e.message; });
}
$("openBtn").onclick = openBuild;
// A saved build as a card: who it is, what it wears and the numbers it was saved with
let cards = [];
function buildCard(b, props = {}) {
  const c = art?.classes.find((c) => c.name === b.class), face = c && single(c.ascendancies?.find((a) => a.name === b.ascendancy)?.background.image || c.background.image, 3), s = b.stats || {}, gear = [[b.armour, "Body Armour"], [b.weapon, "Weapon"]].filter(([i]) => i);
  return el(props.onclick ? "button" : "div", { className: "build", ...props },
    el("span", { className: "who" }, face ? el("img", { src: face, alt: "" }) : el("i", { textContent: (b.class || "?")[0] }), b.level ? el("em", { textContent: b.level }) : ""),
    el("span", { className: "about" }, el("b", { textContent: b.name }), el("small", { textContent: [`${b.ascendancy || b.class || "?"} เลเวล ${b.level || "?"}`, b.skill].filter(Boolean).join(" · ") }),
      el("span", { className: "nums" }, ...[["DPS", s.CombinedDPS], ["EHP", s.TotalEHP], ["Life", s.Life]].filter(([, v]) => v != null).map(([k, v]) => el("span", {}, k + " ", el("b", { textContent: fmt(v) })))),
      b.at || b.tree !== S?.latest_tree ? el("small", { textContent: [b.at && new Date(b.at * 1000).toLocaleString(LOCALE, { dateStyle: "medium", timeStyle: "short" }), b.tree && S && b.tree !== S.latest_tree && `Tree เก่า ${b.tree.replace("_", ".")}`].filter(Boolean).join(" · ") }) : ""),
    el("span", { className: "gear" }, ...gear.map(([i, type]) => { const p = picture({ ...i, type }); p.classList.add(i.rarity); p.title = i.name; return p; })));
}
function showSaved() {
  const words = $("savedQ").value.trim().toLowerCase().split(/\s+/).filter(Boolean), text = (b) => [b.name, b.class, b.ascendancy, b.level, b.skill, b.armour?.name, b.armour?.base, b.weapon?.name, b.weapon?.base].join(" ").toLowerCase(), l = cards.filter((b) => words.every((w) => text(b).includes(w)));
  $("savedQ").hidden = cards.length < 5; $("savedNote").textContent = !cards.length ? "ยังไม่มีบิลด์ที่เซฟไว้ กด \"เซฟ\" ด้านล่างของผังเพื่อเก็บบิลด์ที่เปิดอยู่" : l.length ? "" : "ไม่มีบิลด์ที่ตรงกับคำค้น";
  $("savedNote").hidden = !$("savedNote").textContent;
  $("saved").replaceChildren(...l.map((b) => { const now = b.name === S?.name, e = buildCard(b, { onclick: () => { $("open").close(); first = true; run("กำลังเปิดบิลด์…", async () => { await call("open_saved", { name: b.name }); }); } }); if (now) { e.classList.add("on"); e.setAttribute("aria-current", "true"); e.querySelector(".about").prepend(el("u", { textContent: "เปิดอยู่" })); }
    const row = el("div", { className: "entry" }, e), icon = (textContent, label, onclick) => { const x = el("button", { className: "icon", textContent, title: label, onclick }); x.setAttribute("aria-label", `${label}: ${b.name}`); return x; };
    row.append(el("span", { className: "tools" }, icon("✎", "เปลี่ยนชื่อ", () => renameSaved(row, b)), icon("−", "ลบ", () => removeSaved(b)))); return row; }));
}
const freshSaved = async (note, undo) => { cards = await call("build_cards"); showSaved(); const N = $("savedNote"); if (note) { N.replaceChildren(note + " ", ...(undo ? [el("button", { textContent: "เลิกทำ", onclick: undo })] : [])); N.hidden = false; N.querySelector("button")?.focus(); } };
const savedFailed = (e) => { $("savedNote").textContent = e.message; $("savedNote").hidden = false; };
const removeSaved = (b) => call("remove_build", { name: b.name }).then(({ removed }) => freshSaved(`ลบ "${b.name}" แล้ว`, () => call("restore_build", { removed }).then(({ name }) => freshSaved(`"${name}" กลับมาแล้ว`)).catch(savedFailed))).catch(savedFailed);
function renameSaved(row, b) {
  const name = el("input", { value: b.name, maxLength: 80 }), f = el("form", { className: "pair rename" }, name, el("button", { textContent: "เปลี่ยนชื่อ" }), el("button", { type: "button", textContent: "ยกเลิก", onclick: showSaved })); name.setAttribute("aria-label", "ชื่อใหม่");
  f.onsubmit = (e) => { e.preventDefault(); call("rename_build", { name: b.name, to: name.value }).then(() => freshSaved()).catch(savedFailed); };
  f.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); showSaved(); } }; row.replaceChildren(f); name.select();
}
$("addNew").onclick = () => { $("tabNew").click(); $("tabNew").focus(); }; $("addOpen").onclick = () => { $("open").close(); $("save").click(); };
// The builds the player's own PoB has saved: where characters from a GGG account arrive
async function showPob() {
  const N = $("pobNote"); N.hidden = false; N.textContent = "กำลังโหลด…";
  try {
    const { folder, builds } = await call("pob_builds"); N.textContent = !folder ? "หาโฟลเดอร์บิลด์ของ PoB ในเครื่องนี้ไม่เจอ" : builds.length ? "" : "PoB ยังไม่มีบิลด์ที่เซฟไว้"; N.hidden = !N.textContent; $("gggHow").open = !builds.length;
    $("pobSaved").replaceChildren(...builds.map((b) => buildCard(b, { onclick: () => { $("open").close(); first = true; run("กำลังเปิดบิลด์…", async () => { await call("open_pob_build", { name: b.name }); }); } })));
  } catch (e) { N.textContent = e.message; }
}
$("tabPob").addEventListener("click", showPob);
$("savedQ").oninput = showSaved;
seg("openTab", "saved");
const showOpen = () => { for (const [id, v] of [["openSaved", "saved"], ["openPob", "pob"], ["openCode", "code"], ["openNew", "new"]]) $(id).hidden = $("openTab").value !== v; };
for (const b of $("openTab").children) b.addEventListener("click", showOpen); showOpen();
$("lang").textContent = ENGLISH ? "\u0e44\u0e17\u0e22" : "EN"; $("lang").lang = ENGLISH ? "th" : "en"; $("lang").setAttribute("aria-label", ENGLISH ? "\u0e40\u0e1b\u0e25\u0e35\u0e48\u0e22\u0e19\u0e40\u0e1b\u0e47\u0e19\u0e20\u0e32\u0e29\u0e32\u0e44\u0e17\u0e22" : "Switch to English"); $("lang").title = $("lang").getAttribute("aria-label");
$("lang").onclick = () => { document.cookie = `studio_lang=${ENGLISH ? "th" : "en"}; path=/; max-age=31536000; samesite=lax`; location.reload(); };

// ---------- a build on an old tree
const dotted = (v) => v.replace("_", ".");
$("oldTree").onclick = async () => {
  const B = $("convBody"), was = S.tree; $("convTitle").textContent = `แปลง Tree ${dotted(S.tree)} เป็น ${dotted(S.latest_tree)}`; B.replaceChildren(el("p", { textContent: "PoB กำลังลองแปลงให้ดูก่อน…" })); $("convGo").disabled = true; $("convert").showModal();
  try {
    const r = await call("try_convert_tree"); if (S.tree !== was) return $("convert").close();
    const small = r.lost_small ? `โหนดเล็ก ${r.lost_small} โหนด` : "", names = r.lost.map((n) => n.name + (n.ascendancy ? ` (${n.ascendancy})` : "")), freed = [r.points_freed && `passive ${r.points_freed} แต้ม`, r.ascendancy_points_freed && `ascendancy ${r.ascendancy_points_freed} แต้ม`].filter(Boolean).join(" และ ");
    B.replaceChildren(el("p", {}, el("b", { textContent: `เก็บไว้ได้ ${r.kept} โหนด` }), names.length || small ? "" : " ไม่มีโหนดที่หายไป"),
      ...(names.length || small ? [el("h3", { textContent: "โหนดที่หายไป" }), el("p", { textContent: [names.join(", "), small].filter(Boolean).join(" และ") }), freed ? el("p", { className: "up", textContent: `ได้แต้มคืน ${freed} ใช้ "หาแผน" ช่วยลงแต้มใหม่ได้` }) : ""] : []),
      el("h3", { textContent: "ตัวเลขหลังแปลง" }), deltas(r.before, r.after),
      ...(r.changed.length ? [el("details", {}, el("summary", { textContent: `โหนดใหญ่ที่ข้อความเปลี่ยน ${r.changed.length} โหนด` }), ...r.changed.map((n) => el("div", { className: "was" }, el("b", { textContent: n.name }), el("small", { textContent: "เดิม: " + n.was }), el("small", { textContent: "ใหม่: " + n.now }))))] : []),
      el("small", { textContent: "ผังเก่ายังอยู่ในบิลด์ เปิดดูได้ใน PoB และกดย้อนกลับได้" }));
    $("convGo").disabled = false;
  } catch (e) { B.replaceChildren(el("p", { className: "down", textContent: e.message })); }
};
$("convGo").onclick = () => { $("convert").close(); run("กำลังแปลง…", async () => { const { converted: r } = await call("convert_tree"); if (r.points_freed) { $("points").value = Math.min(40, r.points_freed); $("points").oninput(); } return `แปลงเป็น Tree ${dotted(r.to)} แล้ว${r.points_freed ? ` · มีแต้มว่างเพิ่ม ${r.points_freed} แต้ม` : ""}`; }); };

// ---------- several builds side by side
const VS_MOST = 8, VS_COLS = [["DPS สกิลหลัก", (b) => b.stats.CombinedDPS || 0], ["DPS แรงสุด", (b) => b.best?.dps || 0], ["EHP", (b) => b.stats.TotalEHP || 0], ["Life", (b) => b.stats.Life || 0], ["ES", (b) => b.stats.EnergyShield || 0], ["Fire", (b) => b.stats.FireResist || 0, "%"], ["Cold", (b) => b.stats.ColdResist || 0, "%"], ["Lightning", (b) => b.stats.LightningResist || 0, "%"], ["Chaos", (b) => b.stats.ChaosResist || 0, "%"]];
let vsFrom = [], vsOn = new Map();
const vsKey = (b) => JSON.stringify(b.from);
function showVersus() {
  const words = $("vsQ").value.trim().toLowerCase().split(/\s+/).filter(Boolean), l = vsFrom.filter((b) => vsOn.has(vsKey(b)) || words.every((w) => `${b.name} ${b.note}`.toLowerCase().includes(w)));
  $("vsPick").replaceChildren(...l.map((b) => { const k = vsKey(b), input = el("input", { type: "checkbox", checked: vsOn.has(k), disabled: !vsOn.has(k) && vsOn.size >= VS_MOST, onchange: () => { input.checked ? vsOn.set(k, b) : vsOn.delete(k); vsCount(); } }); input.dataset.k = k; return el("label", { className: "quest" }, input, el("span", {}, b.name, el("small", { textContent: b.note }))); }));
  if (!l.length) $("vsPick").append(el("p", { textContent: vsFrom.length ? "ไม่มีบิลด์ที่ตรงกับคำค้น" : "ยังไม่มีบิลด์ให้เลือก วางโค้ด PoB ด้านล่างได้" })); vsCount();
}
function vsCount() { for (const i of $("vsPick").querySelectorAll("input")) i.disabled = !i.checked && vsOn.size >= VS_MOST; $("vsGo").disabled = !vsOn.size; $("vsGo").textContent = vsOn.size ? `เทียบ ${vsOn.size} บิลด์กับที่เปิดอยู่` : "เลือกบิลด์ที่จะเทียบก่อน"; }
$("versusBtn").onclick = async () => {
  $("versus").showModal(); const pasted = vsFrom.filter((b) => b.from.code);
  try {
    const saved = await call("build_cards"), who = (b) => [`${b.ascendancy || b.class || "?"} เลเวล ${b.level || "?"}`, b.skill].filter(Boolean).join(" · ");
    vsFrom = [...pasted, ...openTabs.filter((t) => String(t.id) !== TAB && t.name).map((t) => ({ from: { tab: t.id }, name: t.name, note: "เปิดอยู่ในอีกแท็บ" })), ...saved.map((b) => ({ from: { saved: b.name }, name: b.name, note: who(b) }))];
    const now = new Map(vsFrom.map((b) => [vsKey(b), b])); vsOn = new Map([...vsOn.keys()].filter((k) => now.has(k)).map((k) => [k, now.get(k)])); showVersus();
  } catch (e) { vsSay(e.message, true); }
};
const vsSay = (text, bad) => { $("vsNote").textContent = text || ""; $("vsNote").hidden = !text; $("vsNote").className = bad ? "down" : ""; };
$("vsQ").oninput = showVersus; seg("vsConfig", "same");
$("vsAdd").onclick = () => {
  const code = $("vsCode").value.trim(); if (!code) return $("vsCode").focus(); if (/^https?:\/\//i.test(code)) return vsSay("นี่เป็นลิงก์ ให้เปิดลิงก์แล้วคัดลอกโค้ด PoB มาวางแทน", true); if (vsOn.size >= VS_MOST) return vsSay(`เทียบได้ครั้งละ ${VS_MOST} บิลด์ เอาบางบิลด์ออกก่อน`, true);
  const b = { from: { code, name: $("vsName").value.trim() || `โค้ดที่วาง ${vsFrom.filter((x) => x.from.code).length + 1}` }, note: "โค้ดที่วาง" }; b.name = b.from.name;
  vsFrom.unshift(b); vsOn.set(vsKey(b), b); $("vsCode").value = $("vsName").value = ""; vsSay(""); showVersus();
};
$("vsGo").onclick = async () => {
  const chosen = [...vsOn.values()], T = $("vsTable"); $("vsGo").disabled = true; vsSay(`กำลังคำนวณ ${chosen.length} บิลด์ บิลด์ละราว 3 วินาที…`);
  try { const r = await call("line_up", { builds: chosen.map((b) => b.from), config: $("vsConfig").value }); vsSay(""); T.replaceChildren(vsTable(r, chosen)); T.scrollIntoView({ block: "nearest" }); } catch (e) { vsSay(e.message, true); }
  vsCount();
};
function vsTable(r, chosen) {
  const good = r.builds.filter((b) => !b.error), mine = r.builds[0], top = VS_COLS.map(([, f]) => Math.max(...good.map(f)));
  const rows = r.builds.map((b, i) => {
    const quests = b.quest_rewards && !b.quest_rewards.taken && b.quest_rewards.missing, open = i ? el("button", { className: "small", textContent: "เปิดในแท็บใหม่", onclick: () => vsOpen(chosen[i - 1].from) }) : "";
    const who = el("th", { scope: "row" }, el("b", { textContent: b.name }), b.error ? el("small", { className: "down", textContent: THAI.find(([en]) => en.test(b.error))?.[1] || b.error }) : el("small", { textContent: `${b.ascendancy || b.class} เลเวล ${b.level} · ${b.main_skill || "?"}` }),
      ...(b.error ? [] : [quests ? el("small", { className: "warn", textContent: "ยังไม่ได้นับรางวัลเควสต์" }) : "", b.points.over ? el("small", { className: "warn", textContent: `แต้มเกินเลเวล ${b.points.over}` }) : "", b.config_changed.length ? el("small", { textContent: `ปรับ Config ${b.config_changed.length}`, title: b.config_changed.map((c) => c.label).join("\n") }) : ""]), b.error || chosen[i - 1]?.from.tab ? "" : open);
    if (b.error) return el("tr", {}, who, el("td", { colSpan: VS_COLS.length }));
    return el("tr", { className: i ? "" : "now" }, who, ...VS_COLS.map(([name, f, unit], c) => { const v = f(b), was = f(mine); return el("td", { className: good.length > 1 && v === top[c] && v > 0 ? "best" : "" }, fmt(v) + (unit || ""), i && !unit && was > 0 && Math.abs(v / was - 1) >= .001 ? el("small", { className: v > was ? "up" : "down", textContent: pct(was, v) }) : "", c === 1 && b.best && b.best.skill !== b.main_skill ? el("small", { textContent: b.best.skill }) : ""); }));
  });
  return el("div", {}, el("div", { className: "scroll", tabIndex: 0, role: "region", ariaLabel: "ตารางเทียบบิลด์" }, el("table", {}, el("thead", {}, el("tr", {}, el("th", { scope: "col", textContent: "บิลด์" }), ...VS_COLS.map(([n]) => el("th", { scope: "col", textContent: n })))), el("tbody", {}, ...rows))),
    el("small", { textContent: { same: "ทุกบิลด์คิดด้วย Config ของบิลด์ที่เปิดอยู่ ถ้าติ๊ก Rage หรือ Charge ไว้ บิลด์อื่นจะได้นับด้วย ทั้งที่อาจทำไม่ได้จริง", enemy: "ศัตรูเหมือนกันทุกบิลด์ ส่วนบัฟและเงื่อนไขของตัวละครใช้ของแต่ละบิลด์", own: "แต่ละบิลด์ใช้ Config ของตัวเอง ตัวเลขจึงอาจเทียบกันตรงๆ ไม่ได้" }[r.config] + " สีทองคือค่าสูงสุดของช่องนั้น" }));
}
const vsOpen = (from) => { $("versus").close(); run("กำลังเปิดแท็บ…", async () => {
  const { id } = await call("open_tab"), [name, args] = from.saved ? ["open_saved", { name: from.saved }] : ["load", from], r = await fetch(`/api/${name}?tab=${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(args) }); if (!r.ok) throw Error((await r.json()).error); goTab(id);
}); };

// ---------- reports the agents wrote
$("reportsBtn").onclick = async () => {
  const L = $("reportList"); L.replaceChildren(); $("reports").showModal();
  try {
    const all = await call("reports");
    L.replaceChildren(...all.map((r) => { const s = Array.isArray(r.stats) ? r.stats.filter((x) => typeof x?.before === "number" && typeof x?.after === "number").slice(0, 2) : [];
      return el("a", { href: "/report/" + encodeURIComponent(r.name), target: "_blank", rel: "noopener" }, el("span", {}, el("b", { textContent: r.title || r.name }), el("small", { textContent: [r.subtitle, new Date(r.at * 1000).toLocaleString(LOCALE, { dateStyle: "medium", timeStyle: "short" })].filter(Boolean).join(" · ") }), r.verdict ? el("span", { className: "verdict", textContent: r.verdict }) : ""),
        el("span", { className: "side" }, ...s.map((x) => el("span", { className: x.after > x.before ? "up" : x.after < x.before ? "down" : "", textContent: `${x.label} ${x.after === x.before ? "เท่าเดิม" : pct(x.before, x.after)}` })))); }));
    if (!all.length) L.append(el("p", { textContent: "ยังไม่มีรายงาน เปิด Claude ในโฟลเดอร์ของ studio แล้วพิมพ์ /audit ตามด้วยโค้ด PoB และเป้าหมาย รายงานที่ได้จะมาอยู่ตรงนี้" }));
  } catch (e) { L.replaceChildren(el("p", { className: "down", textContent: e.message })); }
};

// ---------- gems
let skillNames = false;
const stone = (c) => el("i", { className: "stone g" + (c || 0) });
// A picture made anew blinks: in a place that still shows the same one, the old one is put back
const arts = new Map();
function still(place, make, ...shows) { const key = JSON.stringify(shows), had = arts.get(place); if (had?.key === key) return had.box; const box = make(); arts.set(place, { key, box }); return box; }
// The gem's picture from poe2db; its colour alone until it arrives, or when there is none (skills that come from gear)
function gemArt(x) {
  const box = el("span", { className: "pic gemart g" + (x.color || 0) + (x.lineage ? " lineage" : "") }, stone(x.color)); if (!x.name || noPicture.has(x.name)) return box;
  const img = el("img", { alt: "", loading: "lazy", draggable: false }); img.onload = () => box.classList.add("ready"); img.onerror = () => { noPicture.add(x.name); img.remove(); }; img.src = "/gem/" + encodeURIComponent(x.name); box.append(img); return box;
}
const gemNamed = (name) => S.groups.flatMap((g) => g.gems).find((x) => x.name === name) || { name };
const conflictText = (c) => c.kind === "lineage_over" ? `${c.name} เป็นเจม Lineage ใช้ได้ ${c.allowed} สกิล แต่บิลด์นี้ใส่ไว้ ${c.used_in.length}: ${c.used_in.map((u) => u.skill).join(", ")} ในเกมทำไม่ได้` : `${c.used_in[0].skill}: ${c.name} กับ ${c.with} เป็นซัพพอร์ตหมวดเดียวกัน ใส่ในสกิลเดียวกันไม่ได้`;
let squireNames = null;
function squireSkills(group) {
  const e = el("input", { id: "squireSkill", placeholder: "สกิลให้ Squire เช่น Boneshatter", autocomplete: "off" }), f = el("form", { className: "pair" }, e, el("button", { textContent: "ใส่สกิล" })); e.setAttribute("list", "squireSkills"); e.setAttribute("aria-label", "สกิลของ Squire: ท่าโจมตีระยะประชิด Warcry หรือ Mark");
  f.onsubmit = (v) => { v.preventDefault(); const add = e.value.trim(); if (add) run("กำลังคำนวณ…", async () => { await call("gem", { group, add }); }); };
  squireNames ??= call("gem_names", { squire: true }).then((l) => $("squireSkills").replaceChildren(...l.map((value) => el("option", { value })))).catch(() => { squireNames = null; });
  return f;
}
function showGems() {
  $("gemConflicts").replaceChildren(...S.gem_conflicts.map((c) => el("p", { className: "warn conflict bad", textContent: conflictText(c) })));
  $("groups").replaceChildren(...S.groups.map((g, i) => {
    const n = i + 1, his = S.squire?.group === n, main = n === S.main_skill, box = el("div", { className: "group" + (main ? " main" : "") }), sup = g.gems.filter((x) => x.support).length;
    g.gems.forEach((x, k) => {
      const num = (key, max) => { const e = el("input", { type: "number", min: key === "level" ? 1 : 0, max, value: x[key] ?? 0, title: key === "level" ? "เลเวลเจม" : "Quality" }); e.setAttribute("aria-label", `${key === "level" ? "เลเวล" : "Quality"} ${x.name}`); e.onchange = () => e.value !== "" && run("กำลังคำนวณ…", async () => { await call("gem", { group: n, index: k + 1, [key]: Math.round(+e.value) }); }); return e; };
      const acts = el("span", { className: "acts" });
      const fixed = g.source && !(his && k); // what an item or a passive gives
      if (x.support) acts.append(el("button", { className: "icon", textContent: "เปลี่ยน", ariaLabel: "เปลี่ยน " + x.name, onclick: () => suggest(n, k + 1, x.name) }));
      if (!fixed || x.support) acts.append(el("button", { className: "icon", textContent: "✕", ariaLabel: "ถอด " + x.name, onclick: () => run("กำลังคำนวณ…", async () => { await call("gem", { group: n, index: k + 1, remove: true }); }) }));
      box.append(el("div", { className: `gem ${x.support ? "sup" : "skill"}${x.enabled ? "" : " off"}`, title: x.text || "" }, still(`gem ${n} ${k}`, () => gemArt(x), x.name, x.color, x.lineage), el("b", {}, x.name, x.lineage ? el("small", { className: "tagged", textContent: "Lineage" }) : ""), x.support || fixed ? el("span") : el("span", {}, num("level", 40), " ", num("quality", 100)), acts));
    });
    const foot = el("div", { className: "line" }, el("small", { textContent: his ? `สกิลและซัพพอร์ตของ Squire ${S.squire.sockets.used}/${S.squire.sockets.max} ช่อง` : `ซัพพอร์ต ${sup}/5${g.source ? " · สกิลมาจากไอเทมหรือ passive" : ""}` }));
    if (!g.source) { const w = el("select", { title: "ใช้กับอาวุธชุดไหน", onchange: () => run("กำลังคำนวณ…", async () => { try { await call("gem", { group: n, weapon_set: +w.value }); } catch (e) { keep($("groups"), showGems); throw e; } }) }, el("option", { value: 0, textContent: "ทุกชุด" }), ...Array.from({ length: S.weapon_set_count }, (_, k) => el("option", { value: k + 1, textContent: "ชุด " + ROMAN[k + 1] }))); w.setAttribute("aria-label", "ชุดอาวุธของสกิลนี้"); w.value = g.sets.length === 1 ? g.sets[0] : 0; foot.append(w); }
    const right = el("span", { className: "acts" }); if (!main) right.append(el("button", { className: "icon", textContent: "ตั้งเป็นสกิลหลัก", onclick: () => run("กำลังคำนวณ…", async () => { await call("main_skill", { group: n }); }) }));
    if (g.enabled) right.append(el("button", { textContent: "คุ้มไหม", title: "ดูว่าแต่ละเจมให้เท่าไร และอัปตัวไหนคุ้ม", ariaLabel: `ดูว่าเจมของ ${S.skills[i]} คุ้มไหม`, onclick: () => inspect(n) }));
    if (g.gems[0]?.name && (his ? S.squire.sockets.used < S.squire.sockets.max : sup < 5)) right.append(el("button", { textContent: "หาซัพพอร์ต", onclick: () => suggest(n) })); foot.append(right); box.append(foot); if (his) box.append(squireSkills(n)); return box;
  }));
  if (!S.groups.length) $("groups").append(el("p", { textContent: "ยังไม่มีสกิล เพิ่มสกิลแรกด้านล่าง" }));
}
// "the enemy: Fully Broken Armour" as PoB has it, and what else its DPS does not tell
const WARN = { needs: "ต้องมี", consumes: "ใช้แล้วหมด", conflict: "ขัดกัน", not_counted: "PoB ไม่นับ", lineage_used: "ใช้อยู่แล้ว", usage_condition: "ใช้ได้เมื่อ" };
const inThai = (t) => t.replace(/^the enemy: /, "ศัตรู ").replace(/^you: /, "ตัวเรา ").replace("distance to the enemy", "ระยะห่างจากศัตรูที่พอดี")
  .replace(/^Heavy Stun sets off (.+), which PoB does not count in DPS$/, "Heavy Stun เรียก $1 ซึ่งไม่ได้รวมใน DPS")
  .replace(/^PoB changes no number for it: /, "ไม่มีตัวเลขใน PoB ผลของเจม: ")
  .replace(/^It uses up (.+): only the first of (\d+) hits of one use has it$/, "ใช้ $1 ทิ้งตั้งแต่ฮิตแรก จาก $2 ฮิตต่อการใช้ 1 ครั้ง ฮิตที่เหลือไม่ได้โบนัส")
  .replace(/^It uses up Fully Broken Armour.*$/, "ใช้ Fully Broken Armour ทิ้ง แต่ Config นับว่าเกราะศัตรูแตกตลอด DPS นี้จึงสูงเกินจริง ถ้าไม่ได้ทำให้เกราะแตกใหม่ก่อนทุกฮิต")
  .replace(/^The skill can no longer break Armour itself, which (.+) is there for$/, "สกิลนี้จะทำเกราะแตกเองไม่ได้อีก ซึ่งเป็นหน้าที่ของ $1")
  .replace(/^The skill can only be used after you have moved a certain distance:.*$/, "ต้องเคลื่อนที่ระยะหนึ่งก่อนถึงจะใช้สกิลได้ แต่ PoB คิดเหมือนใช้ได้ตลอด")
  .replace(/^The skill (.+): PoB counts it as used without a pause$/, "$1 แต่ PoB คิดเหมือนใช้ได้ตลอด")
  .replace(/^(.+) is a Lineage support already used in (.+)$/, "$1 เป็นเจม Lineage ที่ใช้อยู่ใน $2 แล้ว")
  .replace(/^(.+) is of the same category as (.+), which is in this skill.*$/, "$1 เป็นหมวดเดียวกับ $2 ที่อยู่ในสกิลนี้ ใส่คู่กันไม่ได้");
const warnRows = (list) => list.map((w) => el("small", { className: "warn " + w.kind + (w.on === false ? " bad" : "") }, el("i", { textContent: WARN[w.kind] || w.kind }), " " + inThai(w.text) + (w.on === true ? " (ตอนนี้ตั้งว่ามี)" : w.on === false ? " (ตอนนี้ตั้งว่าไม่มี)" : "")));
const lacks = (sets) => sets.filter((w) => w.missing.length).map((w) => el("small", { className: "down", textContent: `อาวุธเซ็ต ${w.set} จะขาด ${w.missing.map((m) => `${m.what} ${fmt(m.short)}`).join(", ")}` }));
const SIDE = [["CombinedDPS", "DPS"], ["AverageHit", "ดาเมจต่อฮิต"], ["AverageBurstDamage", "Burst"], ["AreaOfEffectRadiusMetres", "รัศมี AoE (ม.)"], ["Targets", "จำนวนเป้า"], ["HitRate", "ฮิต/วินาที"], ["Duration", "อยู่นาน (วิ)"], ["ManaCost", "มานา"], ["TotalEHP", "EHP"]];
function sideBySide(a, b, was, now) {
  const t = el("table", { className: "versus" }, el("tr", {}, el("th"), el("th", { textContent: was }), el("th", { textContent: now }), el("th")));
  for (const [k, label] of SIDE) { if (a[k] == null && b[k] == null) continue; const x = a[k] || 0, y = b[k] || 0, same = Math.abs(x - y) < .005, good = k === "ManaCost" ? y < x : y > x; t.append(el("tr", {}, el("th", { textContent: label }), el("td", { textContent: fmt(x) }), el("td", { textContent: fmt(y) }), el("td", { className: same ? "" : good ? "up" : "down", textContent: same ? "เท่าเดิม" : pct(x, y) }))); }
  return t;
}
let asked = null;
function suggest(group, replace, name) { asked = { group, replace, name }; run("PoB กำลังลองซัพพอร์ตทุกตัว…", findSupports); }
async function findSupports() {
  const { group, replace, name } = asked, mode = $("gemMode").value, r = await call("suggest_gems", { group, mode, ...(replace ? { replace } : {}) });
  $("suggestTitle").textContent = `${r.skill}: ` + (replace ? `แทน ${name} ด้วยอะไรดี` : "ซัพพอร์ตที่ช่วยได้");
  $("suggestSub").textContent = `ลองแล้ว ${r.tested} ตัว ตอนนี้ DPS ของสกิลนี้ ${fmt(r.dps)}${r.note?.startsWith("This skill") ? " (สกิลนี้ไม่มีดาเมจเอง วัดจากสกิลหลัก)" : ""} ${mode === "farm" ? "เรียงแบบฟาร์ม: ดาเมจ × พื้นที่ × จำนวนเป้า" : "เรียงแบบบอส: ดาเมจตัวเดียว"} กดชื่อเพื่อเทียบก่อนใส่`;
  const put = (x) => { $("suggest").close(); run("กำลังใส่…", async () => { const s = await call("gem", { group, add: x.name, ...(replace ? { index: replace } : {}) }); return `ใส่ ${x.name} แล้ว · DPS ${fmt(s.stats.CombinedDPS)}`; }); };
  // A support that uses up what it needs is judged over all the hits, not by the first one
  // An average is held against the average now, also when it is the present gem that uses it up
  const over = (x) => x.expected < x.dps * .999 || r.expected < r.dps * .999 ? [[`เฉลี่ย ${x.hits || r.hits} ฮิต`, x.expected, r.expected]] : [];
  $("suggestList").replaceChildren(...r.results.map((x) => {
    const two = el("span", { className: "two" }, ...[...over(x), ["ครบเงื่อนไข", x.met, r.dps], ["ไม่มีเงื่อนไข", x.unmet, r.dps]].map(([t, v, now]) => el("span", {}, el("small", { textContent: t }), el("b", { className: v > now + .5 ? "up" : v < now - .5 ? "down" : "", textContent: Math.abs(v - now) < .5 ? "เท่าเดิม" : pct(now, v) }))));
    const box = el("details", { className: "sup" }, el("summary", {}, gemArt(x), el("span", {}, el("b", { textContent: x.name }), x.lineage ? el("small", { className: "tagged", textContent: "Lineage" }) : "", ...warnRows(x.warnings), ...lacks(x.weapon_sets), x.worse.length ? el("small", { className: "down", textContent: "ทำให้ขาด: " + x.worse.join(", ") }) : "", dryRow(x.runs_out)), two));
    box.append(el("p", { textContent: x.text || "" }), sideBySide(r.stats, x.stats, replace ? name : "ตอนนี้", x.name), el("button", { className: "main", textContent: replace ? `ใส่แทน ${name}` : `ใส่ ${x.name}`, onclick: () => put(x) })); return box;
  }));
  if (!r.results.length) $("suggestList").append(el("p", { textContent: `ลองครบ ${r.tested} ตัวแล้ว ไม่มีตัวไหนทำให้ตัวเลขของสกิลนี้ดีขึ้น` }));
  if (r.used_up.length) $("suggestList").append(el("details", { className: "sup" }, el("summary", {}, el("span", {}, el("b", { textContent: `PoB ว่าดี แต่ได้โบนัสแค่ฮิตแรก ${r.used_up.length} ตัว` }))), ...r.used_up.map((x) => el("div", { className: "slot" }, el("b", { className: "withart" }, gemArt(x), x.name), el("button", { textContent: "ใส่", ariaLabel: "ใส่ " + x.name, onclick: () => put(x) }), el("small", { textContent: `PoB บอก DPS ${pct(r.dps, x.dps)} แต่เฉลี่ยทั้ง ${x.hits} ฮิตได้ ${pct(r.expected, x.expected)}` }), ...warnRows(x.warnings)))));
  if (r.blocked.length) $("suggestList").append(el("details", { className: "sup" }, el("summary", {}, el("span", {}, el("b", { textContent: `ใส่เพิ่มไม่ได้ในเกม ${r.blocked.length} ตัว` }), el("small", { textContent: "Lineage ที่สกิลอื่นใช้อยู่ หรือหมวดซ้ำกับที่ใส่แล้ว" }))), ...r.blocked.map((x) => {
    const m = x.move, row = (t) => el("small", { textContent: `${t.skill}: DPS ${fmt(t.before)} → ${fmt(t.after)} (${t.before ? pct(t.before, t.after) : "ไม่มีดาเมจเอง"})` });
    return el("div", { className: "slot" }, el("b", { className: "withart" }, gemArt(x), x.name, x.lineage ? el("small", { className: "tagged", textContent: "Lineage" }) : ""), x.kind === "same_category" ? el("button", { textContent: `แทน ${x.instead_of}`, ariaLabel: `ใส่ ${x.name} แทน ${x.instead_of}`, onclick: () => { $("suggest").close(); run("กำลังใส่…", async () => { const s = await call("gem", { group, add: x.name, index: x.index }); return `ใส่ ${x.name} แล้ว · DPS ${fmt(s.stats.CombinedDPS)}`; }); } }) : "",
      el("small", { textContent: inThai(x.why) }), ...(x.kind === "same_category" ? [row({ skill: `ถ้าแทน ${x.instead_of}`, before: r.dps, after: x.dps })] : []), ...(m ? [el("small", { textContent: `ถ้าย้ายมา${m.to.instead_of ? "แทน " + m.to.instead_of : ""}:` }), row(m.to), row(m.from)] : []));
  })));
  if (r.not_counted.length) $("suggestList").append(el("details", { className: "sup" }, el("summary", {}, el("span", {}, el("b", { textContent: `มีผลกับบิลด์นี้ แต่ PoB ไม่นับ ${r.not_counted.length} ตัว` }))), ...r.not_counted.map((x) => el("div", { className: "slot" }, el("b", { className: "withart" }, gemArt(x), x.name, x.lineage ? el("small", { className: "tagged", textContent: "Lineage" }) : ""), el("button", { textContent: "ใส่", ariaLabel: "ใส่ " + x.name, onclick: () => put(x) }), el("small", { textContent: x.text || "" })))));
  if (!$("suggest").open) $("suggest").showModal();
}
seg("gemMode", "boss"); for (const b of $("gemMode").children) b.addEventListener("click", () => asked && run("PoB กำลังลองใหม่…", findSupports));
// What each support now in a skill is worth, and what a level or quality would add
function inspect(group) {
  run("PoB กำลังลองถอดและอัปทีละเจม…", async () => {
    const g = S.groups[group - 1], r = await call("suggest_gems", { group }).catch((e) => ({ current: [], note: e.message, stats: {} })), up = g.source ? { results: [] } : await call("gem_upgrades", { group });
    const base = up.stats || r.stats; $("inspectTitle").textContent = S.skills[group - 1]; $("inspectSub").textContent = base.CombinedDPS ? `DPS ของสกิลนี้ ${fmt(base.CombinedDPS)}` : "สกิลนี้ไม่มีดาเมจเองใน PoB";
    const raise = (x) => { $("inspect").close(); run("กำลังคำนวณ…", async () => { await call("gem", { group, index: x.index, [x.what]: x.to }); return `${x.name} ${x.what === "level" ? "เลเวล" : "Quality"} ${x.to} แล้ว`; }); };
    $("inspectBody").replaceChildren(el("h3", { textContent: "อัปเจมตัวไหนคุ้ม" }), ...(up.results.length ? up.results.map((x) => { const d = base.CombinedDPS ? pct(base.CombinedDPS, x.dps) : "", none = Math.abs(x.dps - (base.CombinedDPS || 0)) < .5, e = Math.abs(x.ehp - (base.TotalEHP || 0)) < .5 ? "" : `EHP ${pct(base.TotalEHP, x.ehp)}`; return el("div", { className: "slot" }, el("b", { className: "withart" }, gemArt(gemNamed(x.name)), `${x.name} ${x.what === "level" ? "เลเวล" : "Quality"} ${x.from} → ${x.to}`), el("button", { textContent: "อัป", ariaLabel: `อัป ${x.name} ${x.what === "level" ? "เลเวล" : "Quality"} ${x.to}`, onclick: () => raise(x) }), el("small", { className: none && !e ? "" : "up", textContent: [none ? "DPS เท่าเดิม" : `DPS ${d}`, e].filter(Boolean).join(" · ") + (x.what === "level" && x.to > 20 ? " · เกิน 20 ต้องมาจาก corrupt หรือของที่เพิ่มเลเวล" : "") }), ...(x.worse.length ? [el("small", { className: "down", textContent: "ทำให้ขาด: " + x.worse.join(", ") })] : [])); }) : [el("p", { textContent: g.source ? "ไอเทมให้สกิลนี้มา เลเวลจึงอยู่กับไอเทม" : "เจมในสกิลนี้เต็มแล้ว" })]),
      el("h3", { textContent: "ซัพพอร์ตที่ใส่อยู่คุ้มแค่ไหน" }), ...(r.current.length ? r.current.map((c) => el("div", { className: "slot" }, el("b", { className: "withart" }, gemArt(gemNamed(c.name)), c.name), el("button", { textContent: "เปลี่ยน", ariaLabel: "เปลี่ยน " + c.name, onclick: () => { $("inspect").close(); suggest(group, c.index, c.name); } }), c.counted ? el("small", { textContent: `ถ้าถอด DPS ${Math.abs(c.loses) < .5 ? "เท่าเดิม (มีผลกับค่าอื่น)" : fmt(c.loses)} · ครบเงื่อนไขให้ ${fmt(c.met)} ไม่มีเงื่อนไขให้ ${fmt(c.unmet)}` }) : el("small", { className: "tagged", textContent: "PoB ไม่นับ: " + inThai(c.warnings.find((w) => w.kind === "not_counted")?.text || "").replace("ไม่มีตัวเลขใน PoB ผลของเจม: ", "") }), ...warnRows(c.warnings.filter((w) => c.counted || w.kind !== "not_counted")))) : [el("p", { textContent: r.note || "ยังไม่มีซัพพอร์ต" })]));
    $("inspect").showModal();
  });
}
$("newSkill").onsubmit = (e) => { e.preventDefault(); const add = $("skillName").value.trim(); if (add) run("กำลังเพิ่ม…", async () => { await call("gem", { add, main: !S.stats.CombinedDPS }); $("skillName").value = ""; }); };

// ---------- items
// Shown until the picture arrives, and for what poe2db has no picture of
const SHAPES = {
  Sword: "M19 3l2 2L10 16l-2-2zM6 13l5 5M8 16l-5 5", Axe: "M5 21L15 7M12 4c4-2 8 1 8 6-3-1-5 0-7 2l-4-4c2-1 3-2 3-4z", Mace: "M4 20l9-9M13 5l3-2 5 5-2 3-3 2-5-5z", Dagger: "M18 4l1 2-8 9-2-2zM7 12l5 5M8 16l-4 4", Claw: "M5 19c0-7 1-12 4-15M10 19c0-6 2-10 5-13M15 19c0-5 2-8 5-10M4 20h13", Spear: "M4 20L16 8M14 6l6-3-3 6-3 1z", Flail: "M4 20l7-9M11 11c0-4 3-6 5-5M18 5a3 3 0 100 6 3 3 0 000-6z",
  Bow: "M6 3c10 2 13 8 13 9s-3 7-13 9M6 3v18M3 12h15M15 9l3 3-3 3", Crossbow: "M12 22V6M4 11c2-5 5-6 8-6s6 1 8 6M4 11h16M9 16h6", Quiver: "M8 9h8l-1 13H9zM10 9V3M14 9V3M8 5l2-2 2 2 2-2 2 2", Staff: "M12 22V9M12 9a4 4 0 114-4c0 2-2 2-3 1", Quarterstaff: "M5 21L19 3M7 21l-3-3M20 6l-3-3", Wand: "M5 21L15 9M17 3l1 3 3 1-3 1-1 3-1-3-3-1 3-1z", Sceptre: "M7 21l6-11M12 4l4-2 4 4-2 4-4 1-3-3z", Focus: "M12 3l6 9-6 9-6-9zM6 12h12M12 3v18", Talisman: "M5 6c0 8 3 14 7 15 4-1 7-7 7-15l-4 3-3-5-3 5zM9 13h1M14 13h1",
  Shield: "M12 3l8 3c0 8-3 12-8 15-5-3-8-7-8-15zM12 3v18M5 10h14", Buckler: "M12 4a8 8 0 100 16 8 8 0 000-16zM12 9a3 3 0 100 6 3 3 0 000-6z", Helmet: "M4 18v-6a8 8 0 0116 0v6l-5 1v-6H9v6zM12 4v5", "Body Armour": "M8 3l4 3 4-3 5 4-3 5v9H6v-9L3 7zM12 6v15", Gloves: "M7 21v-6l-3-4 2-2 3 3V5a1 1 0 012 0v5V4a1 1 0 012 0v6-5a1 1 0 012 0v6-3a1 1 0 012 0v8l-2 5z", Boots: "M8 3h7v10l5 3v4H7zM8 8h7M7 17h13", Belt: "M2 9h20v6H2zM9 7h6v10H9zM12 12h3", Amulet: "M5 3c0 7 3 10 7 10s7-3 7-10M12 13l3 4-3 4-3-4z", Ring: "M12 9a6 6 0 100 12 6 6 0 000-12zM9 5l3-3 3 3-3 4z",
  "Prospero's Coin": "M12 3a9 9 0 100 18 9 9 0 000-18zM12 6a6 6 0 100 12 6 6 0 000-12zM12 9l2 3-2 3-2-3z", Flask: "M10 3h4v5l4 7a4 4 0 01-4 6h-4a4 4 0 01-4-6l4-7zM7 15h10", Charm: "M12 3v4M12 7l6 4-2 8-4 2-4-2-2-8zM12 11v6", Jewel: "M7 4h10l4 6-9 11L3 10zM3 10h18M9 10l3 11 3-11-3-6z", Weapon: "M19 3l2 2L10 16l-2-2zM6 13l5 5M8 16l-5 5", Other: "M12 4l8 8-8 8-8-8z",
};
const KIND = [[/Two Hand|One Hand/, (t) => t.replace(/^(One|Two) Hand(ed)? /, "")], [/Targe|Shield/, () => "Shield"], [/^Warstaff/, () => "Quarterstaff"]];
const shape = (type) => SHAPES[type] || SHAPES[KIND.find(([r]) => r.test(type))?.[1](type)] || SHAPES.Other;
function art24(type) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS(s.namespaceURI, "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", shape(type || "")); s.append(p); return s; }
// The real picture from poe2db (kept on this computer); a rare is asked for by its base, never by its own name
const noPicture = new Set();
const artName = (i) => ((i.rarity === "UNIQUE" || i.rarity === "RELIC") ? i.name : i.base || "").replace(/ \(.+\)$/, "");
const jewelArts = new Map(); // the same pictures, for the tree
function jewelArt(i) {
  const name = artName(i); if (!name) return null;
  if (!jewelArts.has(name)) { const img = new Image(); img.onload = draw; img.src = "/item/" + encodeURIComponent(name); jewelArts.set(name, img); }
  const img = jewelArts.get(name); return img.complete && img.naturalWidth ? img : null;
}
function picture(i) {
  const box = el("span", { className: "pic" }, art24(i.type)), name = artName(i); if (!name || noPicture.has(name)) return box;
  const img = el("img", { alt: "", loading: "lazy", draggable: false }); img.onload = () => box.classList.add("ready"); img.onerror = () => { noPicture.add(name); img.remove(); }; img.src = (i.type === "Rune" ? "/gem/" : "/item/") + encodeURIComponent(name); box.append(img); return box;
}
// "^xRRGGBB" and "^7" are PoB's own colours; two of them are too dark on this page
const CODE = { 1: "#ff7f6b", 2: "#5ee6b1", 3: "#6db8ff", 8: "#9ea4a5" }, LIGHTER = { AF6025: "#e08a45", DD0022: "#ff7f6b", "7F7F7F": "#9ea4a5", F05050: "#ff7f6b" };
function coloured(line, tag = "p") {
  const e = el(tag); let color = "";
  for (const part of line.split(/(\^x[0-9A-Fa-f]{6}|\^\d)/)) { if (/^\^x/.test(part)) color = LIGHTER[part.slice(2).toUpperCase()] || "#" + part.slice(2); else if (/^\^\d$/.test(part)) color = CODE[part[1]] || ""; else if (part) { const s = el("span", { textContent: part.replace(/^"|"$/g, (q) => q) }); s.style.color = color; e.append(s); } }
  return e;
}
const ROMAN = ["", "I", "II", "III"], SETCOLOR = (i) => SETS[i] || "#cfd5d8";
// Where a slot sits, as in the game's inventory: column, row, width, height
const PLACE = { "Weapon 1": [1, 1, 2, 4], "Weapon 2": [7, 1, 2, 4], Helmet: [4, 1, 2, 2], "Body Armour": [4, 3, 2, 3], Amulet: [6, 3, 1, 1], "Ring 1": [3, 4, 1, 1], "Ring 2": [6, 4, 1, 1], "Ring 3": [3, 3, 1, 1], "Prospero's Coin 1": [3, 2, 1, 1], "Prospero's Coin 2": [6, 2, 1, 1], Gloves: [2, 5, 2, 2], Boots: [6, 5, 2, 2], Belt: [4, 6, 2, 1], "Flask 1": [2, 7, 1, 2], "Flask 2": [7, 7, 1, 2] };
const EMPTY = { "Weapon 1": "Weapon", "Weapon 2": "Shield" };
const plain = (slot) => slot.replace(/ (Swap|Set 3)$/, "");
const wornAt = (slot) => [...S.items, ...(S.squire?.items || [])].find((i) => i.slot === slot);
const slotName = (slot) => plain(slot) + (/ Swap$/.test(slot) ? " (ชุด II)" : / Set 3$/.test(slot) ? " (ชุด III)" : "");
let itemTipN = 0, seenSets = new Map();
const tips = new Map(); // forgotten whenever the build changes
function tipBeside(target, fill) {
  const T = $("tip"); clearTimeout(tipT); tipN++; hover = held = null; (target.closest("dialog") || HOME).append(T); T.className = "glass item"; fill(T); T.hidden = false;
  const r = target.getBoundingClientRect(), w = T.offsetWidth, h = T.offsetHeight, edge = innerWidth > 820 && target.closest("#side") ? $("side").getBoundingClientRect().left : r.left, left = edge - w - 12;
  T.style.left = (left > 6 ? left : Math.max(6, Math.min(document.documentElement.clientWidth - w - 6, r.right + 12))) + "px"; T.style.top = Math.max(6, Math.min(r.top - 20, innerHeight - h - 6)) + "px";
}
function tipAway() { itemTipN++; const T = $("tip"); if (T.classList.contains("item")) { T.hidden = true; T.className = "glass"; HOME.append(T); } }
// The lines of PoB's tooltip under the name. A Bonded line that does nothing now is faded, with the reason below
const BONDED = { locked: "Bonded สีจางยังไม่ทำงาน ต้องเป็น Shaman ที่อัป Wisdom of the Maji หรือใส่ Fox Idol ในเสื้อ ซึ่งเปิดให้เฉพาะ Idol ชิ้นอื่น", rune: "Bonded ของรูนยังไม่ทำงาน เพราะ Fox Idol เปิดให้เฉพาะ Idol", own_idol: "Bonded ของ Fox Idol เองไม่ทำงาน เพราะเปิดให้เฉพาะ Idol ชิ้นอื่น" };
function itemBody(lines, bonded = []) {
  let n = 0;
  const body = lines.map((l) => { if (!l) return el("hr"); const p = coloured(l); if (/^Bonded:/.test(p.textContent) && bonded[n++]?.active === false) p.classList.add("idle"); return p; });
  return [...body, ...[...new Set(bonded.map((b) => b.why).filter(Boolean))].map((w) => el("small", { className: "why", textContent: BONDED[w] }))];
}
function itemTip(target, item, args, foot) {
  const my = ++itemTipN, key = JSON.stringify(args), draw = (tipData) => tipBeside(target, (T) => {
    const lines = tipData?.lines || [`^7${item.name}`, `^8${item.base || ""}`], at = lines.indexOf("");
    T.dataset.rarity = item.rarity || "UNIQUE";
    const head = el("div", { className: "head" }, ...lines.slice(0, at < 0 ? lines.length : at).map((l) => coloured(l, "b"))), body = el("div", { className: "body" }, ...(at < 0 ? [] : itemBody(lines.slice(at + 1), tipData?.bonded)));
    const last = foot || (tipData?.without && el("footer", {}, el("small", { textContent: "ถ้าถอดชิ้นนี้ออก" }), deltas(tipData.now, tipData.without)));
    const held = socketText(item); if (tipData?.other_set) held.push(el("small", { textContent: `อยู่กับอาวุธเซ็ต ${tipData.other_set} สกิลหลักตอนนี้ไม่ได้ใช้เซ็ตนี้` }));
    T.replaceChildren(head, body, ...(held.length ? [el("div", { className: "held" }, ...held)] : []), ...(last ? [last] : []));
  });
  draw(tips.get(key)); if (tips.has(key) || busy) return;
  call("item_tip", args).then((v) => { tips.set(key, v); if (my === itemTipN && target.isConnected) draw(v); }).catch(() => {});
}
const hoverable = (e, show) => { e.onpointerenter = show; e.onfocus = () => e.matches(":focus-visible") && show(); e.onpointerleave = e.onblur = tipAway; return e; };
// What is socketed in an item, over its picture. An imported item has its runes only as lines, without names
const inside = (i) => [...(i.jewels || []), ...(i.runes || []).map((name) => ({ name, base: name, rarity: "NORMAL", type: "Rune" }))];
const placed = (where, i) => still(where, () => picture(i), i.type, artName(i));
function sockets(i, where) {
  const list = inside(i), lines = list.length ? 0 : (i.enchants || []).length; if (!list.length && !lines) return [];
  return [el("span", { className: "sockets" }, ...list.map((j, k) => placed(`${where} ${k}`, j)), ...(lines ? [el("em", { textContent: "◆" + (lines > 1 ? lines : "") })] : []))];
}
function socketText(i) {
  const list = inside(i), out = [];
  if (list.length) out.push(el("small", { textContent: "ในช่องของชิ้นนี้" }), ...list.flatMap((j) => [el("div", { className: "insock" }, picture(j), el("b", { className: j.rarity, textContent: j.name + (j.base && j.base !== j.name ? ` (${j.base})` : "") })), ...(j.lines || []).map((l) => el("p", { textContent: l }))]));
  else if ((i.enchants || []).length) out.push(el("small", { textContent: `◆ รูนหรือ enchant ${i.enchants.length} บรรทัด (โค้ดไม่ได้เก็บชื่อรูน)` }));
  return out;
}
function cell(i) {
  const p = plain(i.slot).replace(/^Squire /, ""), label = i.label === "Jewel" ? "Jewel" : slotName(i.slot), kind = i.type || EMPTY[p] || p.replace(/ \d+$/, "");
  const b = el("button", { className: "cell " + (i.name ? "has " + i.rarity : isCoin(p) ? "none coin" : "none"), onclick: () => { tipAway(); openSlot(i); } }, i.name ? placed(i.slot, i) : art24(kind)); b.setAttribute("aria-label", i.name ? `${label}: ${i.name}` : `${label}: ว่าง กดเพื่อเลือกของ`);
  const at = PLACE[p]; if (at) { b.style.gridArea = `${at[1] + 1}/${at[0]}/span ${at[3]}/span ${at[2]}`; if (at[2] > 1 && at[3] > 1 && i.name) b.append(el("small", { textContent: i.name })); }
  if (i.name) b.append(...sockets(i, i.slot)); else if (isCoin(p)) b.append(el("small", { textContent: "Coin" }));
  return hoverable(b, () => i.name ? itemTip(b, i, { slot: i.slot }) : tipBeside(b, (T) => { delete T.dataset.rarity; T.replaceChildren(el("div", { className: "head" }, el("b", { textContent: label }), el("small", { textContent: "ว่าง กดเพื่อดูว่าใส่อะไรดี" }))); }));
}
// The Knight's Squire: his own gear, and what it asks for that he has not
const lackText = (l) => l.what === "weapon" ? `${l.name} ต้องใช้ ${l.needs === "a shield" ? "โล่" : l.needs === "two weapons" ? "อาวุธสองมือข้างละชิ้น" : l.needs}` : `${l.name} ต้องการ ${l.what === "level" ? "เลเวล" : l.what} ${fmt(l.need)} Squire มี ${fmt(l.have)}`;
const toHim = () => { $("tabItems").click(); $("squire").scrollIntoView({ block: "center" }); };
// Why he does no damage, and what each of his skills does; a press makes one the skill that counts
function squireDamage() {
  const q = S.squire, bare = !q.items.some((i) => i.name), gone = q.lacks.filter((l) => l.what === "weapon"), out = [];
  if (bare || gone.length) out.push(...(bare ? [el("small", { className: "warn", textContent: "Squire ยังไม่มีของสักชิ้น โค้ด PoB และ poe.ninja ให้มาแค่เจมของเขา ต้องดูของในเกมแล้วใส่เอง" })] : []), ...gone.map((l) => el("small", { className: "down", textContent: lackText(l) })), el("button", { className: "main", textContent: "ใส่ของให้ Squire", onclick: toHim }));
  const skills = q.skills || [], choose = (i) => run("กำลังคำนวณ…", async () => { await call("main_skill", { group: q.group, minion_skill: i + 1 }); });
  if (skills.length > 1) out.push(el("small", { textContent: "ดาเมจแต่ละท่า กดเพื่อเลือกท่าที่ใช้คิด" }), el("div", { className: "his" }, ...skills.map((x, i) => { const b = el("button", { onclick: () => choose(i) }, el("span", { textContent: x.name }), el("b", { textContent: fmt(x.dps) })); b.setAttribute("aria-pressed", S.minion.skill === i + 1); return b; })));
  return out;
}
function showSquire() {
  const q = S.squire; $("squire").hidden = !q; if (!q) return;
  const main = S.main_skill === q.group;
  $("squire").replaceChildren(el("div", { className: "line" }, el("h3", { textContent: `ของที่ Squire ใส่ (เลเวล ${q.level})` }), main ? "" : el("button", { textContent: "ดูดาเมจของ Squire", onclick: () => run("กำลังคำนวณ…", async () => { await call("main_skill", { group: q.group }); }) })),
    el("div", { className: "doll" }, ...q.items.map(cell)),
    el("small", { textContent: `Str ${fmt(q.attributes.Str)} · Dex ${fmt(q.attributes.Dex)} · Int ${fmt(q.attributes.Int)} · สกิลและซัพพอร์ต ${q.sockets.used}/${q.sockets.max} ช่อง` }),
    ...q.lacks.map((l) => el("small", { className: "down", textContent: lackText(l) })),
    el("button", { textContent: "ใส่สกิลให้ Squire", onclick: () => { $("tabGems").click(); $("squireSkill")?.focus(); } }));
}
function showItems(old) {
  tips.clear(); tipAway();
  // DPS last seen in each set, as long as nothing but the gear changed
  const rest = (s) => s && JSON.stringify([s.name, s.level, s.nodes, s.groups.filter((g) => !g.source)]); if (rest(old) !== rest(S)) seenSets.clear();
  const open = S.item_sets.find((s) => s.active); seenSets.set(open.id, S.stats.CombinedDPS || 0);
  const index = S.item_sets.indexOf(open) + 1; $("items").style.setProperty("--set", SETCOLOR(index));
  $("itemSets").replaceChildren(...Array.from({ length: Math.max(3, S.item_sets.length) }, (_, k) => {
    const s = S.item_sets[k], b = el("button", s ? { title: s.active ? `${s.name} (กำลังใช้)` : `เปิด ${s.name}`, onclick: () => !s.active && run("กำลังสลับเซ็ต…", async () => { const v = await call("item_set", { id: s.id }); return `${s.name} · DPS ${fmt(v.stats.CombinedDPS)}`; }) } : { className: "add", title: "คัดลอกเซ็ตนี้ไปลองแบบใหม่", onclick: () => run("กำลังคัดลอกเซ็ต…", async () => { await call("item_set", { copy: true }); return "คัดลอกเป็นเซ็ตใหม่แล้ว ลองเปลี่ยนของได้เลย"; }) },
      el("b", { textContent: s ? `เซ็ต ${k + 1}` : `+ เซ็ต ${k + 1}` }), el("small", { textContent: s ? (seenSets.has(s.id) ? "DPS " + fmt(seenSets.get(s.id)) : s.name) : "คัดลอก" }));
    b.style.setProperty("--k", SETCOLOR(k + 1)); if (s) b.setAttribute("aria-pressed", s.active); return b;
  }), ...(S.item_sets.length > 1 ? [el("button", { className: "icon", textContent: "ลบเซ็ตนี้", onclick: () => run("กำลังลบ…", async () => { await call("item_set", { remove: open.id }); return `ลบ ${open.name} แล้ว กดย้อนกลับได้`; }) })] : []));
  const onDoll = (i) => PLACE[plain(i.slot)] || /^Charm/.test(i.slot), main = S.items.filter(onDoll), extra = S.items.filter((i) => !/ Jewel Socket \d$/.test(i.slot) && !onDoll(i) && (i.name || i.label === "Jewel" || !/^(Arm|Leg) /.test(i.slot)));
  const hands = (side) => { const seg = el("div", { className: "seg small hands " + side }, ...Array.from({ length: S.weapon_set_count }, (_, k) => { const b = el("button", { textContent: ROMAN[k + 1], title: `ถืออาวุธชุด ${ROMAN[k + 1]}`, onclick: () => holdAndLook(k + 1) }); b.setAttribute("aria-checked", S.weapon_set === k + 1); b.setAttribute("role", "radio"); b.style.setProperty("--k", SETCOLOR(k + 1)); return b; })); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "ชุดอาวุธที่ถือ"); return seg; };
  const isCharm = (i) => /^Charm/.test(i.slot); $("doll").replaceChildren(hands("left"), hands("right"), ...main.filter((i) => !isCharm(i)).map(cell), el("div", { className: "charms" }, ...main.filter(isCharm).map(cell))); $("bits").replaceChildren(...extra.map(cell)); $("bits").hidden = !extra.length;
  const worn = extra.filter((i) => i.label === "Jewel" && i.name).length; $("bitsHead").hidden = !worn; $("bitsHead").textContent = `Jewel บนผัง ${worn} เม็ด`;
  const arms = S.weapons; $("arms").hidden = !arms.length; $("arms").replaceChildren(...Array.from({ length: S.weapon_set_count }, (_, k) => {
    const mine = arms.filter((w) => w.weapon_set === k + 1), row = el("div", { className: "arm" + (S.weapon_set === k + 1 ? " on" : "") }, el("b", { textContent: `เซ็ต ${k + 1}` }), ...mine.map((w) => { const b = el("button", { className: "cell has " + w.rarity, onclick: () => S.weapon_set === k + 1 ? openSlot(w) : holdAndLook(k + 1) }, placed("arm " + w.slot, w), ...sockets(w, "arm " + w.slot)); b.setAttribute("aria-label", `อาวุธเซ็ต ${k + 1}: ${w.name}${inside(w).length ? " มี " + inside(w).map((j) => j.name).join(", ") : ""}`); return hoverable(b, () => itemTip(b, w, { slot: w.slot })); }), mine.length ? "" : el("small", { textContent: "ว่าง" }));
    row.style.setProperty("--k", SETCOLOR(k + 1)); return row;
  }));
  showSquire();
  keep($("affinity"), showAffinity);
  $("emptyNote").hidden = !main.some((i) => i.name) || S.items.some((i) => /^(Flask|Charm)/.test(i.slot) && i.name);
  if (!$("emptyNote").hidden) call("builds").then((l) => { $("fromSaved").hidden = !l.length; keep($("fromSaved"), () => $("savedFrom").replaceChildren(...l.map((n) => el("option", { value: n, textContent: n })))); }).catch(() => {});
  $("handNote").replaceChildren(...S.empty_hands.map((h) => el("p", {}, `อาวุธเซ็ต ${ROMAN[h.weapon_set]} ไม่มีของในมือรอง แต่ช่องของเซ็ตอื่นใส่ ${h.name} อยู่ ในเกมใช้ชิ้นเดียวกันหลายเซ็ตได้ แต่โค้ดบอกไว้แค่เซ็ตเดียว`,
    el("button", { className: "main", textContent: `ใส่ในเซ็ต ${ROMAN[h.weapon_set]} ด้วย`, onclick: () => run("กำลังใส่…", async () => { const was = S.stats, s = await call("equip_item", { slot: h.slot, same_as: h.same_as }); return `ใส่ ${h.name} ในเซ็ต ${ROMAN[h.weapon_set]} แล้ว · DPS ${pct(was.CombinedDPS || 0, s.stats.CombinedDPS || 0)}`; }) }))));
  const charms = S.items.filter((i) => /^Charm/.test(i.slot) && i.name).length;
  $("charmNote").hidden = !S.charms.from || charms > 0;
  $("charmNote").textContent = `${S.charms.from} ให้โบนัสตาม Charm ที่ใส่ แต่บิลด์นี้ยังไม่มี Charm ตัวเลขจึงยังไม่ครบ กดช่อง Charm แล้วเลือกให้ตรงกับในเกม`;
  const N = $("wsNote"), g = S.groups[S.main_skill - 1], off = g && S.skill_weapon_set && S.skill_weapon_set !== S.weapon_set; N.hidden = !off;
  if (off) N.replaceChildren(`สกิลหลัก ${S.skills[S.main_skill - 1]} ใช้อาวุธชุด ${ROMAN[S.skill_weapon_set]} อยู่ ตัวเลขจึงคิดจากชุดนั้น `, ...(g.source ? [] : [el("button", { textContent: `ให้ใช้ชุด ${ROMAN[S.weapon_set]}`, onclick: () => run("กำลังคำนวณ…", async () => { await call("gem", { group: S.main_skill, weapon_set: S.weapon_set }); }) })]));
}
$("fromSaved").onsubmit = (e) => { e.preventDefault(); const name = $("savedFrom").value; run("กำลังดึงขวดและ Charm…", async () => { const v = await call("copy_flasks", { name }).catch((x) => { throw /no flasks or charms/.test(x.message) ? new Error(`"${name}" ก็ไม่มีขวดและ Charm ลองเลือกบิลด์อื่น`) : x; }); return `ดึงขวดและ Charm จาก "${name}" มา ${v.copied.length} ชิ้น`; }); };
// ---------- one slot: what is in it, and which uniques would do better
let slotOpen = null, uT, uN = 0;
// ---------- the jewel lab: all affinities compared, the way to a bonus, Time-Lost jewels
let labN = 0, labAgain = null, labFilter = null, labRank = [], labPasted = null;
// Which skills the results are ordered by: the main one, or several that count the same
function showSkills(r) {
  const box = $("labSkills"); box.hidden = !r.skills || r.skills.length < 2; if (box.hidden) return;
  keep(box, () => box.replaceChildren(el("span", { textContent: "เรียงตามสกิล" }), ...r.skills.map((x) => el("button", { ariaPressed: String(x.ranked), textContent: x.skill, title: `DPS ${fmt(x.dps)} ใช้อาวุธเซ็ต ${ROMAN[x.weapon_set]}`, onclick: () => { const on = r.skills.filter((y) => y === x ? !y.ranked : y.ranked).map((y) => y.group); if (on.length) { labRank = on; labAgain(); } else say("ต้องเลือกไว้อย่างน้อยหนึ่งสกิล"); } })), ...(r.skills.filter((x) => x.ranked).length > 1 ? [el("small", { textContent: "DPS ที่เห็นเป็นค่าเฉลี่ยของสกิลที่เลือก ทุกสกิลมีน้ำหนักเท่ากัน" })] : [])));
}
const skillRows = (r, x) => x.by_skill && r.skills?.length > 1 ? el("small", { className: "skills" }, ...x.by_skill.map((b, i) => { const o = r.skills[i].dps, flat = Math.abs(o - b.dps) < Math.max(.01, o * 5e-5); return el("span", { className: flat ? "" : b.dps > o ? "up" : "down", textContent: `${b.skill} ${flat ? "เท่าเดิม" : pct(o, b.dps)}` }); })) : "";
const rageRow = (x) => x.rage_lost ? el("small", { className: "warn conflict", textContent: `ระวัง: ${x.rage_lost.item} ที่จะถอดออกเป็นตัวให้ Rage (${x.rage_lost.lines.map((l) => l.replace(/^.*also grant /, "")).join(", ")}) ` + (x.rage_lost.others.length ? `ยังได้จาก ${x.rage_lost.others.slice(0, 4).join(", ")} แต่จะขึ้นช้าลง ซึ่ง DPS ที่แสดงไม่ได้หักให้` : "และไม่มีอย่างอื่นให้ Rage แล้ว") }) : "";
const labHints = (r) => (r.config_hints || []).filter((h) => h.kind !== "armour_broken").map((h) => { const b = hintBox(h, () => labAgain?.()); b.className = "hint"; return b; });
function lab(title, name, args, show, wait) {
  labAgain = () => {
    const my = ++labN; labFilter = null; $("labBody").replaceChildren(); $("labNote").textContent = wait;
    call(name, { ...args, goal: $("labGoal").value, ...(labRank.length ? { skills: labRank } : {}) }).then((r) => { if (my !== labN) return; $("labNote").textContent = ""; showSkills(r); show(r); $("labBody").prepend(...labHints(r)); }).catch((e) => { if (my === labN) $("labNote").textContent = e.message; });
  };
  tipAway(); $("labTitle").textContent = title; $("labQ").value = ""; $("labQ").hidden = true; $("labPaste").hidden = true; $("labSkills").hidden = true; labRank = labRank.filter((i) => S.groups[i - 1]); $("labBar").hidden = false; if (!$("lab").open) $("lab").showModal(); labAgain();
}
const against = (a, x) => el("span", { className: "side" }, ...[["DPS", a.dps, x.dps], ["EHP", a.ehp, x.ehp]].map(([n, o, v]) => el("span", { className: Math.abs(o - v) < Math.max(.01, o * 5e-5) ? "" : v > o ? "up" : "down", textContent: `${n} ${Math.abs(o - v) < Math.max(.01, o * 5e-5) ? "เท่าเดิม" : pct(o, v)}` })));
const wear = (what, slot, name) => { $("lab").close(); run("กำลังใส่…", async () => { const s = await call("equip_item", { ...what, slot }); return `ใส่ ${name} แล้ว · DPS ${fmt(s.stats.CombinedDPS)}${lostSay(s)}${needSay(s)} กดย้อนกลับได้`; }); };
const tryActs = (what, slot, name) => el("div", { className: "acts" }, el("button", { textContent: "ลองใส่", onclick: () => wear(what, slot, name) }), el("button", { textContent: "ปรับแต่ง", onclick: () => { $("lab").close(); openCraft(slot, what); } }));
const worseRow = (x) => x.worse?.length ? el("small", { className: "down", textContent: "ทำให้ขาด: " + x.worse.join(", ") }) : "";
const labCard = (...kids) => el("div", { className: "find" }, ...kids);
function jewelTools() {
  const open = S.items.filter((i) => i.label === "Jewel"); if (!open.length) return [];
  const free = open.find((i) => !i.name) || open[0];
  return [el("h2", { textContent: "ห้องทดลอง Jewel" }), el("div", { className: "tools2" }, el("button", { textContent: "เทียบ Affinity ครบ 97 แบบ (Pale)", onclick: () => openPale(free.slot) }), el("button", { textContent: "วิเคราะห์ Time-Lost", onclick: () => openLost() }), el("button", { textContent: "Undying Hate / Heroic Tragedy (เม็ดที่มีเลข)", onclick: () => openTimeless() }), el("button", { textContent: "Grand Spectrum (ใส่กี่เม็ด สีไหนดี)", onclick: () => openSpectrum() }))];
}
function openPale(slot) {
  lab("Pale Sovereign's Demand: เทียบกับของที่ใส่", "affinity", { slot, detail: true }, (r) => {
    const same = (x) => r.worn.length === 3 && x.names.every((n) => r.worn.some((w) => w.name === n)), trio = (x, title) => labCard(el("div", {}, el("b", { textContent: title }), ...x.names.map((n) => el("small", { textContent: n })), skillRows(r, x), worseRow(x), rageRow(x), same(x) ? el("small", { textContent: "คือชุดที่ใส่อยู่แล้ว" }) : tryActs({ text: x.text }, r.slot, "Pale Sovereign's Demand")), against(r.now, x));
    const top = [...(r.safe ? [trio(r.safe, "ชุดที่ดีที่สุดแบบไม่เสียอะไร")] : []), ...(!r.safe || r.best.names.join() !== r.safe.names.join() ? [trio(r.best, "แรงสุดถ้ายอมเสียอย่างอื่น")] : [])], list = el("div", { className: "finds" });
    labFilter = () => {
      const q = $("labQ").value.trim().toLowerCase(), hits = r.affinities.filter((a) => `${a.name} ${a.tag.replace("_", " ")} ${a.lines.map((l) => l.text).join(" ")}`.toLowerCase().includes(q));
      list.replaceChildren(...hits.map((a) => el("details", { className: "affinity" }, el("summary", { className: "row" }, el("span", {}, el("b", { textContent: a.name + (a.worn ? " (ใส่อยู่)" : "") }), el("small", { textContent: `ของ ${a.tag.replace("_", " ")} ${a.items} ชิ้น ได้ ${a.on} จาก ${a.lines.length} ข้อ${a.not_counted ? ` (${a.not_counted} ข้อ PoB ไม่คิด)` : ""}` }), a.next ? el("small", { textContent: `ถัดไปที่ ${a.next.needs} ชิ้น: ${a.next.text}` }) : ""), against(r.empty, a)), bonusList(a.lines, a.items)))); if (!hits.length) list.append(el("p", { textContent: "ไม่มี Affinity ที่ตรงกับคำค้น" }));
    };
    $("labQ").hidden = false; $("labBody").replaceChildren(...top, el("h3", { textContent: "ทีละ Affinity" }), el("p", { textContent: `คิดเมื่อมีข้อนั้นข้อเดียว เทียบกับ Pale เปล่าในช่องเดียวกัน นับของที่สกิลหลักใช้ (เซ็ต ${ROMAN[r.set]})` }), list); labFilter();
  }, "PoB กำลังลองครบ 97 แบบ…");
}
function openReach(name, items) {
  lab(`${name}: ทางไปโบนัสถัดไป`, "affinity", { reach: name, ...(items ? { items } : {}) }, (r) => {
    const x = r.reach, next = el("div", { className: "finds" }, ...x.next.map((n) => labCard(el("div", {}, el("b", { textContent: `${n.needs} ชิ้น: ${n.text}` }), el("small", { textContent: n.counted ? `ขาดอีก ${n.short} ชิ้น` : `ขาดอีก ${n.short} ชิ้น · PoB ไม่มีตัวเลขให้ข้อนี้` }), n.needs !== x.aim ? el("div", { className: "acts" }, el("button", { textContent: "หาทางถึงข้อนี้", onclick: () => openReach(name, n.needs) })) : ""), against(r.now, n))));
    const row = (c, acts = true) => labCard(el("div", {}, el("small", { textContent: slotName(c.slot) + (c.item ? " · " + c.item : " · ว่าง") }), el("b", { className: c.kind === "unique" ? "UNIQUE" : "", textContent: (c.kind === "unique" ? "เปลี่ยนเป็น " : "ให้มี ") + c.name }), c.remove ? el("small", { textContent: "แทน " + c.remove }) : "", c.level > S.level ? el("small", { className: "down", textContent: `ต้องเลเวล ${c.level}` }) : "", skillRows(r, c), worseRow(c), rageRow(c), ...lostRows(c.lost), acts ? tryActs(c.kind === "unique" ? { unique: c.unique } : { text: c.text }, c.slot, c.kind === "unique" ? c.name : c.item) : ""), against(r.now, c));
    const both = x.together && labCard(el("div", {}, el("b", { textContent: `เปลี่ยน ${x.together.changes.length} ชิ้นพร้อมกัน` }), ...x.together.changes.map((c) => el("small", { textContent: `${slotName(c.slot)}: ${c.name}${c.remove ? " แทน " + c.remove : ""}` })), skillRows(r, x.together), worseRow(x.together)), against(r.now, x.together));
    $("labBody").replaceChildren(el("p", { textContent: `ตอนนี้นับได้ ${x.items} ชิ้น: ${x.have.map((h) => slotName(h.slot)).join(", ") || "ไม่มี"} นับเฉพาะ mod ของไอเทม รูนและ enchant ไม่นับ` }), el("h3", { textContent: "โบนัสที่ยังไม่ถึง" }), next, ...(both ? [el("h3", { textContent: "ทำพร้อมกัน" }), both] : []), el("h3", { textContent: "เปลี่ยนชิ้นไหนได้บ้าง" }), el("p", { textContent: "เป็นเป้าไว้หาของ ค่ากลาง ไม่ได้แปลว่ามีขายหรือราคาเท่าไร mod ที่เสียไปบางอย่าง เช่น leech ไม่ขึ้นใน DPS/EHP" }), x.changes.length ? el("div", { className: "finds" }, ...x.changes.map((c) => row(c))) : el("p", { textContent: "ไม่มีชิ้นไหนเปลี่ยนได้" }));
  }, "PoB กำลังลองทีละชิ้น…");
}
// "Notable Passive Skills in Radius also grant X" is long to read four times: the kind goes in front
const radiusLine = (t) => { const m = t.match(/^(Small|Notable) Passive Skills in Radius also grant (.+)$/); return el("small", { className: "rad" }, ...(m ? [el("i", { className: m[1], textContent: m[1] === "Small" ? "โหนดเล็ก" : "Notable" }), m[2]] : [t])); };
function showRing(at) { ring = { x: at.x, y: at.y }; $("lab").close(); $("tab").children[0].click(); if (innerWidth <= 820) HOME.scrollIntoView(); fly(at.x, at.y, Math.min(size().w, size().h) / (S.jewel_radii[2] * 2.5)); say("วงของช่องนี้: Small, Medium, Large กด Esc หรือคลิกผังเพื่อปิด"); }
function openLost(text) {
  lab("Time-Lost: อะไรคุ้มกับช่องไหน", "time_lost", text ? { text } : {}, (r) => {
    const place = (slot) => { const x = r.sockets.find((s) => s.slot === slot); return x.name ? `ช่องที่ใส่ ${x.name}` : `ช่องว่าง ${slot}`; }, by = $("labGoal").value, out = [];
    if (r.rated) out.push(el("h3", { textContent: `เม็ดที่วางมา: ${r.rated.name}` }), el("div", { className: "finds" }, ...r.rated.slots.map((x) => labCard(el("div", {}, el("b", { textContent: place(x.slot) }), x.of_best != null ? el("small", { textContent: `ได้ ${fmt(x.of_best)}% ของเม็ดที่ดีที่สุดที่หาได้สำหรับช่องนี้` }) : "", skillRows(r, x), worseRow(x), rageRow(x), tryActs({ text }, x.slot, r.rated.name)), against(r.now, x)))),
      el("p", { textContent: "แต่ละบรรทัดช่วยเท่าไรในช่องแรก" }), el("div", { className: "finds" }, ...r.rated.lines.map((l) => labCard(radiusLine(l.text), el("span", { className: "side" }, el("span", { className: l.dps_gain > .5 ? "up" : l.dps_gain < -.5 ? "down" : "", textContent: `DPS ${l.dps_gain > 0 ? "+" : ""}${fmt(l.dps_gain)}` }), el("span", { className: l.ehp_gain > .5 ? "up" : l.ehp_gain < -.5 ? "down" : "", textContent: `EHP ${l.ehp_gain > 0 ? "+" : ""}${fmt(l.ehp_gain)}` }))))));
    if (!r.sockets.length) out.push(el("p", { textContent: "บิลด์นี้ยังไม่ได้อัปช่อง Jewel บนผัง" }));
    if (r.sockets.some((s) => s.time_lost)) out.push(el("h3", { textContent: "ย้ายเม็ดที่มีอยู่" }), r.arrange ? labCard(el("div", {}, ...r.arrange.moves.map((m) => el("small", { textContent: `${m.name} ไป${place(m.slot)}` })), skillRows(r, r.arrange), el("div", { className: "acts" }, el("button", { textContent: "ย้ายให้เลย", onclick: () => { $("lab").close(); run("กำลังย้าย…", async () => { const s = await call("move_jewels", { moves: r.arrange.moves }); return `ย้ายแล้ว · DPS ${fmt(s.stats.CombinedDPS)} กดย้อนกลับได้`; }); } }))), against(r.now, r.arrange)) : el("p", { textContent: "ที่ใส่อยู่ถูกช่องแล้ว สลับแบบอื่นไม่ดีกว่านี้" }));
    const best = (s) => Math.max(...r.targets.filter((t) => t.slot === s.slot).map((t) => t[by]));
    for (const s of [...r.sockets].sort((a, b) => best(b) - best(a))) {
      // A Diamond that comes out the same as a Ruby is one target
      const list = []; for (const t of r.targets.filter((t) => t.slot === s.slot)) { const twin = list.find((x) => x.mods.join() === t.mods.join()); if (twin) twin.bases.push(t.base.slice(10)); else list.push({ ...t, bases: [t.base.slice(10)] }); }
      out.push(el("h3", { textContent: place(s.slot) }), el("div", { className: "line" }, el("p", { textContent: s.radii.map((q) => `${q.size}: Notable ${q.notable} เล็ก ${q.small}`).join(" · ") + (s.shared ? ` · ${s.shared} โหนดซ้อนกับวงของเม็ดอื่น PoB นับให้เม็ดเดียว` : "") }), el("button", { textContent: "ดูวงบนผัง", onclick: () => showRing(s) })), el("div", { className: "finds" }, ...list.map((t) => labCard(el("div", {}, el("b", { textContent: `Time-Lost ${t.bases.join(" หรือ ")} วง ${t.size}` }), ...t.mods.filter((m) => !/^Upgrades Radius/.test(m)).map(radiusLine), skillRows(r, t), worseRow(t), rageRow(t), tryActs({ text: t.text }, t.slot, t.base)), against(r.now, t)))));
    }
    if (r.mods.length) out.push(el("h3", { textContent: "mod ที่ควรมองหา" }), el("p", { textContent: "ค่าต่อ 1 โหนดในวง คูณจำนวนโหนดแบบเดียวกันในวงของช่อง" }), el("div", { className: "finds" }, ...r.mods.slice(0, 15).map((m) => labCard(el("div", {}, radiusLine(m.text), el("small", { textContent: `${m.affix} · ${m.bases.join(", ")}` })), el("span", { className: "side" }, el("span", { className: m.dps_each > 0 ? "up" : "", textContent: `DPS +${fmt(m.dps_each)}` }), el("span", { className: m.ehp_each > 0 ? "up" : "", textContent: `EHP +${fmt(m.ehp_each)}` }))))));
    if (r.nearby.length) out.push(el("h3", { textContent: "ช่อง Jewel ที่ยังไม่ได้อัป" }), el("div", { className: "finds" }, ...r.nearby.map((n) => labCard(el("div", {}, el("b", { textContent: `ห่าง ${n.points} แต้ม` }), el("small", { textContent: "โหนดที่มีแล้วในวง " + n.radii.map((q) => `${q.size}: Notable ${q.notable} เล็ก ${q.small}`).join(" · ") })), el("button", { textContent: "ดูวงบนผัง", onclick: () => showRing(n) })))));
    $("labBody").replaceChildren(el("p", { textContent: "เม็ดด้านล่างเป็นเป้าไว้หา คิดค่ากลาง ไม่ได้แปลว่ามีขาย ตัวเลขเทียบกับบิลด์ตอนนี้" }), ...out);
  }, "PoB กำลังลองทุก mod ในทุกช่อง ใช้เวลาราว 10 วินาที…");
  pasteBox((t) => openLost(t), "ประเมินเม็ดนี้", "Time-Lost", !text);
}
function pasteBox(then, button, what, blank) {
  labPasted = then; $("labGo").textContent = button; $("labPaste").hidden = false; if (blank) $("labText").value = "";
  $("labText").placeholder = `เจอ ${what} ในร้านหรือมีอยู่แล้ว วางข้อความที่คัดลอกมา (Ctrl+C ในเกม)`; $("labText").ariaLabel = `ข้อความของ ${what}`;
}
// Grand Spectrum: every mix of one to three
const GIVES = { Ruby: (n) => `Life +${n}%`, Emerald: (n) => `Spirit +${n}%`, Sapphire: (n) => `All Res +${n}%` };
function openSpectrum() {
  labAgain = null; if ($("labGoal").value !== "ehp") { $("labGoal").children[1].click(); $("lab").addEventListener("close", () => { labAgain = null; $("labGoal").children[0].click(); }, { once: true }); }
  lab("Grand Spectrum: ใส่กี่เม็ด สีไหนดี", "spectrum", {}, (r) => {
    const card = (x) => labCard(el("div", {}, el("b", { textContent: x.gives.map((g) => `${g.base} ${g.jewels}`).join(" + ") }), el("small", { textContent: "ได้รวม " + x.gives.map((g) => GIVES[g.base](g.total)).join(" · ") }),
      el("small", { textContent: `Life ${fmt(r.now.life)} → ${fmt(x.life)} · Spirit ${fmt(r.now.spirit)} → ${fmt(x.spirit)} (เหลือ ${fmt(x.spirit_left)})` }), el("small", { textContent: x.replaces.length ? "ถอดออก: " + x.replaces.join(", ") : "ใส่ในช่องว่าง ไม่ต้องถอดอะไร" }),
      skillRows(r, x), worseRow(x), ...(x.rage_lost || []).map((l) => rageRow({ rage_lost: l })), x.affinity_lost.length ? el("small", { className: "warn conflict", textContent: `เสียโบนัส Affinity ของ Pale ${lostOnce(x.affinity_lost).length} ข้อ` }) : "",
      el("div", { className: "acts" }, el("button", { textContent: "ลองใส่ชุดนี้", onclick: () => { $("lab").close(); run("กำลังใส่…", async () => { const s = await call("equip_spectrum", { jewels: x.jewels }); return `ใส่ Grand Spectrum ${x.jewels.length} เม็ดแล้ว · DPS ${fmt(s.stats.CombinedDPS)}${lostSay(s)} กดย้อนกลับได้`; }); } }))), against(r.now, x));
    const sound = r.sets.filter((x) => !x.worse.length), rest = r.sets.filter((x) => x.worse.length);
    $("labBody").replaceChildren(el("p", { textContent: "ทุกเม็ดนับ Grand Spectrum ที่ใส่ทั้งหมด ใส่ 3 เม็ดจึงได้รวม 9 เท่าของเม็ดเดียว ตัวเลขคิดทั้งชุดพร้อมกัน ในช่องที่เสียน้อยที่สุด และหักของที่ต้องถอดแล้ว" }),
      ...(sound.length ? [el("h3", { textContent: "ความอึด ค่าต้านทาน และ Spirit ไม่ลด (DPS อาจลด)" }), el("div", { className: "finds" }, ...sound.map(card))] : [el("p", { textContent: "ทุกแบบทำให้อย่างใดอย่างหนึ่งต่ำกว่าตอนนี้ เพราะต้องถอดเม็ดที่ใส่อยู่" })]), ...(rest.length ? [el("h3", { textContent: "ความอึดหรือค่าต้านทานลดด้วย" }), el("div", { className: "finds" }, ...rest.map(card))] : []));
  }, "PoB กำลังลองทุกแบบในทุกช่อง…");
}
// Undying Hate and Heroic Tragedy: what may come, then what did
let timelessBest;
function openTimeless() {
  lab("Undying Hate / Heroic Tragedy: คุ้มเสี่ยงไหม", "timeless", {}, (r) => {
    timelessBest = r.sockets[0]?.slot; const by = $("labGoal").value, unit = by.toUpperCase(), of = (v) => pct(r.now[by], v[by]);
    const card = (x) => labCard(el("div", {}, el("b", { textContent: `${x.jewel} ใน${x.replaces ? `ช่องที่ใส่ ${x.replaces}` : `ช่องว่าง ${x.slot}`}` }),
      x.counts ? el("small", { textContent: `เปลี่ยน Notable ที่อัปแล้ว ${x.counts} ตัว: ${x.notables.filter((n) => n.counts).map((n) => n.name).join(", ")}` }) : el("small", { textContent: "ไม่มี Notable ที่อัปแล้วในวง" }),
      x.kind === "abyss" && x.small ? el("small", { textContent: `โหนดเล็ก ${x.small} ตัวในวงกลายเป็น Tribute` }) : "",
      x.low ? el("small", { textContent: `${unit} เทียบกับตอนนี้: ดวงแย่ ${of(x.low)} · กลางๆ ${of(x.middle)} · ดวงดี ${of(x.high)}` }) : "",
      x.best.some((n) => n[by + "_gain"] >= .1) ? el("small", { textContent: "ตัวที่อยากได้: " + x.best.filter((n) => n[by + "_gain"] >= .1).slice(0, 4).map((n) => `${n.name} +${fmt(n[by + "_gain"])}%`).join(", ") }) : "",
      x.leaders ? el("small", { textContent: "มี Keystone ในวง ชื่อผู้นำบนเม็ดที่ดีสุดคือ " + x.leaders.map((l) => `${l.name} (${l.keystone})`)[0] }) : "", worseRow(x), rageRow(x),
      el("div", { className: "acts" }, el("button", { textContent: "ดูวงบนผัง", onclick: () => { const n = nodes.get(x.node); showRing({ x: n.x, y: n.y }); } }))),
      el("span", { className: "side" }, el("span", { className: x.chance >= 50 ? "up" : "", textContent: x.chance == null ? "–" : `โอกาสดีขึ้น ${x.chance < 1 ? "ไม่ถึง 1" : Math.round(x.chance)}%` })));
    $("labBody").replaceChildren(el("p", { textContent: "เลขบนเม็ดคำนวณล่วงหน้าไม่ได้ เพราะเกมให้เซิร์ฟเวอร์เป็นคนสุ่ม ด้านล่างจึงเป็นโอกาสโดยประมาณ จากการลองทุก Notable ที่ออกได้ใน PoB แล้วจำลอง 4,000 เม็ด" }),
      ...S.timeless.map((t) => labCard(el("div", {}, el("b", { textContent: `ใส่อยู่: ${t.jewel} ${t.number} (${t.leader})` }), el("small", { className: t.unknown ? "warn conflict" : "", textContent: t.unknown ? `ยังไม่ได้บอกว่า Notable ${t.unknown} ตัวกลายเป็นอะไร PoB จึงยังคิดเป็นตัวเดิม` : "ใส่ผลครบทุก Notable แล้ว" })), el("button", { textContent: "ใส่ผลที่เห็นในเกม", onclick: () => openSeen(null, t.slot) }))),
      ...(r.sockets.length ? r.sockets.map(card) : [el("p", { textContent: "บิลด์นี้ยังไม่ได้อัปช่อง Jewel บนผัง" })]));
  }, "PoB กำลังลอง Notable ทุกตัวในทุกช่อง ใช้เวลาราว 10 วินาที…");
  pasteBox((t) => openSeen(t, timelessBest), "ใส่ผลที่เห็นในเกม", "Undying Hate หรือ Heroic Tragedy", true);
}
function openSeen(text, slot) {
  const my = ++labN, open = S.items.filter((i) => i.label === "Jewel"), seen = new Map(); let pools, busy = 0;
  labAgain = null; $("labTitle").textContent = "เม็ดนี้เปลี่ยนอะไรบ้าง"; $("labBar").hidden = $("labPaste").hidden = $("labSkills").hidden = true; $("labNote").textContent = "";
  const args = () => ({ slot: slotPick.value, ...(text ? { text } : {}), seen: [...seen].map(([node, notable]) => ({ node, notable })) });
  const slotPick = el("select", { ariaLabel: "ช่องที่ใส่", onchange: () => { seen.clear(); look(true); } }, ...open.map((i) => el("option", { value: i.slot, textContent: i.name ? `ช่องที่ใส่ ${i.name}` : `ช่องว่าง ${i.slot}` }))), rows = el("div", { className: "finds" }), out = el("div");
  slotPick.value = slot || open[0]?.slot; slotPick.disabled = !text;
  async function look(all) {
    const n = ++busy; $("labNote").textContent = "กำลังคำนวณ…";
    try {
      const t = await call("try_timeless", args()); if (my !== labN || n !== busy) return; $("labNote").textContent = "";
      pools = t.pool;
      if (all) rows.replaceChildren(...t.notables.map((x) => { if (x.becomes) seen.set(x.id, x.becomes); return labCard(el("label", { htmlFor: "seen" + x.id }, el("b", { textContent: x.name }), x.counts ? "" : el("small", { textContent: "อยู่ในเซ็ตอาวุธอื่น ไม่นับกับสกิลหลัก" })), el("select", { id: "seen" + x.id, onchange: (e) => { seen.set(x.id, e.target.value); look(); } }, el("option", { value: "", textContent: "ยังไม่รู้" }), ...pools.map((p) => el("option", { value: p, textContent: p, selected: p === x.becomes })))); }));
      out.replaceChildren(labCard(el("div", {}, el("b", { textContent: `${t.jewel} ${t.number} (${t.leader})` }), t.unknown ? el("small", { textContent: `ยังไม่รู้ ${t.unknown} ตัว คิดเป็นตัวเดิมไปก่อน` }) : "", ...t.keystones.map((k) => el("small", { textContent: `${k.name} กลายเป็น ${k.becomes}` })), skillRows(t, t), worseRow(t), rageRow(t),
        el("div", { className: "acts" }, el("button", { className: "main", textContent: text ? "ใส่เม็ดนี้" : "บันทึกผล", onclick: () => { const a = args(); $("lab").close(); run("กำลังใส่…", async () => { const s = await call("equip_timeless", a); return `ใส่แล้ว · DPS ${fmt(s.stats.CombinedDPS)}${lostSay(s)} กดย้อนกลับได้`; }); } }))),
        against({ dps: t.before.CombinedDPS, ehp: t.before.TotalEHP }, { dps: t.after.CombinedDPS, ehp: t.after.TotalEHP })));
    } catch (e) { if (my === labN) { $("labNote").textContent = /not Undying Hate/.test(e.message) ? "ข้อความนี้ไม่ใช่ Undying Hate หรือ Heroic Tragedy" : e.message; } }
  }
  $("labBody").replaceChildren(el("button", { textContent: "← กลับ", onclick: () => openTimeless() }), el("p", { textContent: "ใส่เม็ดนี้ในเกม ชี้ Notable แต่ละตัวในวง แล้วเลือกชื่อใหม่ที่เห็นให้ตรงกัน" }), slotPick, rows, out);
  if (open.length) look(true); $("labTitle").focus();
}
seg("labGoal", "dps"); for (const b of $("labGoal").children) b.addEventListener("click", () => labAgain?.());
$("labQ").oninput = () => labFilter?.(); $("lab").addEventListener("close", () => labN++);
$("labPaste").onsubmit = (e) => { e.preventDefault(); const t = $("labText").value.trim(); if (t) labPasted(t); else $("labText").focus(); };
C.addEventListener("click", () => { if (ring && !moved) { ring = null; draw(); } });
// Affinities (Pale Sovereign's Demand): how many worn items count for each, and which bonuses that gives
const BONUS = { active: "ได้อยู่", inactive: "ยังไม่ถึง", not_counted: "PoB ไม่คิด" };
const bonusList = (lines, have) => el("ol", {}, ...lines.map((l) => el("li", { className: l.status }, el("i", { textContent: BONUS[l.status] }), el("span", { textContent: `${l.needs} ชิ้น: ${l.text}` }), l.status === "inactive" && have < l.needs ? el("small", { textContent: `ขาดอีก ${l.needs - have} ชิ้น` }) : "")));
const affinityBox = (a, reachable) => {
  const now = S.skill_weapon_set || S.weapon_set, have = a.counts.find((c) => c.set === now)?.items ?? 0, on = a.lines.filter((l) => l.status === "active").length, key = a.slot + a.name;
  const box = el("details", { className: "affinity", open: affinityOpen.has(key) }, el("summary", {}, el("b", { textContent: a.name }), el("small", { textContent: `ของที่มี ${a.tag.replace("_", " ")} ` + a.counts.map((c) => `เซ็ต ${ROMAN[c.set]} ${c.items}`).join(" · ") }), el("small", { textContent: `ได้โบนัส ${on} จาก ${a.lines.length} ข้อ` })),
    bonusList(a.lines, have), reachable && a.lines.some((l) => l.needs > have) ? el("button", { textContent: "หาทางถึงโบนัสถัดไป", onclick: () => openReach(a.name) }) : "");
  box.ontoggle = () => box.open ? affinityOpen.add(key) : affinityOpen.delete(key); return box;
};
const affinityOpen = new Set();
function showAffinity() { $("affinity").replaceChildren(...(S.affinities.length ? [el("h2", { textContent: `Affinity (คิดที่เซ็ต ${ROMAN[S.skill_weapon_set || S.weapon_set]} ที่สกิลหลักใช้)` }), ...S.affinities.map((a) => affinityBox(a, true))] : []), ...jewelTools()); }
const lostText = (l) => `เซ็ต ${l.sets.map((k) => ROMAN[k]).join(", ")} เสีย ${l.text} (มีของ ${l.tag.replace("_", " ")} ${l.items} ชิ้น ต้องมี ${l.needs})`;
// The same bonus lost in several weapon sets is one line
const lostOnce = (list) => { const by = new Map(); for (const l of list || []) { const key = [l.affinity, l.needs, l.items].join(); if (by.has(key)) by.get(key).sets.push(l.set); else by.set(key, { ...l, sets: [l.set] }); } return [...by.values()]; };
const lostRows = (list) => lostOnce(list).map((l) => el("small", { className: "warn conflict", textContent: lostText(l) }));
const lostSay = (s) => { const l = lostOnce(s.affinity_lost); return l.length ? " · ระวัง: " + l.slice(0, 2).map(lostText).join(", ") + (l.length > 2 ? ` และโบนัส Affinity อีก ${l.length - 2} ข้อ` : "") : ""; };
const isCoin = (slot) => /^Prospero's Coin/.test(slot);
function openSlot(i) {
  slotOpen = i.slot; $("slotTitle").textContent = i.label === "Jewel" ? "Jewel" : slotName(i.slot); $("uq").value = "";
  $("slotNow").replaceChildren(...(i.name ? [el("div", { className: "line now" }, picture(i), el("span", {}, el("b", { className: i.rarity, textContent: i.name }), el("small", { textContent: i.base && i.base !== i.name ? " " + i.base : "" })), el("button", { textContent: "ถอดออก", onclick: () => { $("slotBox").close(); run("กำลังถอด…", async () => { await call("remove_item", { slot: i.slot }); return `ถอด ${i.name} แล้ว`; }); } }))] : [el("p", { textContent: "ช่องนี้ยังว่าง" })]));
  const slot = i.slot, go = (args) => { $("slotBox").close(); openCraft(slot, args); }, what = isCoin(slot) ? "ค้นหาเหรียญด้วย mod เช่น Poison" : "ค้นหา Unique ด้วยชื่อหรือ mod เช่น maximum Life"; $("uq").placeholder = what; $("uq").setAttribute("aria-label", what);
  $("slotActs").replaceChildren(...(i.name ? [el("button", { textContent: "ปรับแต่งชิ้นนี้", onclick: () => go({}) })] : []), ...(/^(Arm|Leg) /.test(slot) ? [] : [el("button", { textContent: "+ สร้างไอเทมเอง", onclick: () => go(isCoin(slot) ? { base: "Prospero's Coin" } : null) })]));
  $("uList").replaceChildren(); $("slotBox").showModal(); findUniques();
}
function findUniques() {
  const my = ++uN, slot = slotOpen, query = $("uq").value.trim(); $("uNote").textContent = "PoB กำลังลองใส่ทีละชิ้น…";
  call("uniques", { slot, goal: $("uSort").value, ...(query ? { query } : {}) }).then((r) => {
    if (my !== uN) return;
    const charm = /^Charm/.test(slot); $("uNote").textContent = isCoin(slot) ? r.total ? `เหรียญที่คุ้มสุดกับบิลด์นี้ จับคู่จาก Prefix ${r.prefixes} แบบกับ Suffix ${r.suffixes} แบบ คิดที่ค่า roll กลาง เป็นเป้าไว้หา ไม่ได้แปลว่ามีเหรียญนี้อยู่จริง ถ้ามีเหรียญแล้ว วางข้อความในช่องลองไอเทมได้` : "ไม่มี mod ของเหรียญที่ตรงกับคำค้น" : charm ? r.total ? `Charm ที่ใส่ได้ ${r.total} แบบ${S.charms.from ? ` บรรทัดใต้ชื่อคือโบนัสที่ได้ผ่าน ${S.charms.from} แบบซ้ำไม่ได้เพิ่ม` : ""}` : "ไม่มี Charm ที่ตรงกับคำค้น" : r.total ? `Unique ที่ใส่ช่องนี้ได้ ${r.total} ชิ้น${r.total > r.results.length ? ` แสดง ${r.results.length} ชิ้นแรก` : ""} คิดที่ค่า roll กลาง ของ Rare ให้วางข้อความในช่องลองไอเทม` : "ไม่มี Unique ที่ตรงกับคำค้นในช่องนี้";
    $("uList").replaceChildren(...r.results.map((x) => {
      const what = x.text ? { text: x.text } : { unique: x.unique }, rarity = x.unique ? "UNIQUE" : x.rarity || "NORMAL", late = x.level > S.level, b = el("button", { onclick: () => { tipAway(); $("slotBox").close(); run("กำลังใส่…", async () => { const s = await call("equip_item", { ...what, slot }); return `ใส่ ${x.name} แล้ว · DPS ${fmt(s.stats.CombinedDPS)}${lostSay(s)}${needSay(s)}`; }); } }, picture({ name: x.name, base: x.base, rarity, type: x.type }), el("span", {}, ...(x.mods ? x.mods.map((m) => el("b", { className: rarity, textContent: m }, x.not_counted.includes(m) ? el("small", { textContent: " (PoB ไม่นับ)" }) : "")) : [el("b", { className: rarity, textContent: x.name })]), x.base !== x.name ? el("small", { textContent: x.base }) : "", ...(x.grants || []).map((g) => el("small", { className: g.counted ? "grant" : "grant tagged", textContent: g.text + (!g.counted ? " (PoB ไม่นับ)" : g.config && !S.config.some((o) => o.id === g.config || o.id === "conditionKilledRecently" && /on Kill/i.test(g.text)) ? " (ต้องติ๊กใน Config ถึงจะเห็นผล)" : "") })), x.assumes ? el("small", { className: "grant", textContent: `คิดแบบใส่รูนครบ (${x.assumes.runes.join(", ")}) และได้ mod ที่ดีที่สุดกับบิลด์นี้: ${x.assumes.mods.join(" / ")} ใส่แล้วกด "ปรับแต่งชิ้นนี้" เพื่อเลือก mod และรูนให้ตรงกับของจริง` }) : "", x.already ? el("small", { className: "down", textContent: "ใส่อยู่ช่องอื่นแล้ว โบนัสไม่ซ้อน" }) : "", late ? el("small", { className: "down", textContent: `ต้องเลเวล ${x.level}` }) : "", x.worse.length ? el("small", { className: "down", textContent: "ทำให้ขาด: " + x.worse.join(", ") }) : "", dryRow(x.runs_out)),
        el("span", { className: "side" }, ...[["DPS", r.dps, x.dps], ["EHP", r.ehp, x.ehp]].map(([n, a, v]) => el("span", { className: Math.abs(a - v) < .01 ? "" : v > a ? "up" : "down", textContent: `${n} ${Math.abs(a - v) < .01 ? "เท่าเดิม" : pct(a, v)}` }))));
      return hoverable(b, () => itemTip(b, { name: x.name, base: x.base, rarity }, what));
    }));
  }).catch((e) => { if (my === uN) $("uNote").textContent = e.message; });
}
// ---------- the bench: make an item, or change one; only "ใส่" touches the build
let D = null, craftSlot = "", pickRun = 0, pickRows = [], pickMake = null, craftN = 0, benchBack = null;
async function edit(args) {
  const my = ++craftN; $("craft").classList.add("wait");
  try { const v = await call("edit_item", { slot: craftSlot, ...(D && !args.base ? { text: D.text } : {}), ...args }); if (my === craftN) { D = v; showCraft(); } }
  catch (e) { if (my === craftN) { if (D) showCraft(); $("craftRows").prepend(el("p", { className: "down", textContent: e.message })); } }
  finally { if (my === craftN) $("craft").classList.remove("wait"); }
}
function openCraft(slot, args) {
  D = benchBack = null; craftSlot = slot; $("craftTitle").textContent = `แต่งไอเทม · ${slotName(slot)}`; $("craftCard").replaceChildren(); $("craftRows").replaceChildren(); $("craft").showModal();
  if (args) { bench(); edit(args); } else pickBase();
}
function bench() { pickRun++; $("picker").hidden = true; $("bench").hidden = false; tipAway(); benchBack?.(); benchBack = null; if (!document.activeElement.offsetParent) $("craftTitle").focus(); }
function picker(title, note, back) { tipAway(); if (!$("bench").hidden) benchBack = holdFocus($("bench")); $("bench").hidden = true; $("picker").hidden = false; $("pickTitle").focus(); $("pickTitle").textContent = title; $("pickNote").textContent = note; $("pickList").replaceChildren(); $("pickQ").value = ""; $("pickBack").onclick = back || bench; pickRows = []; return ++pickRun; }
function drawPicks() {
  const q = $("pickQ").value.trim().toLowerCase(), by = $("pickSort").value, hits = pickRows.filter((r) => `${r.name} ${r.text || ""} ${r.kind || ""}`.toLowerCase().includes(q));
  if (pickRows[0]?.dps != null) hits.sort((a, b) => b[by] - a[by] || b.dps - a.dps || b.ehp - a.ehp);
  $("pickList").replaceChildren(...hits.slice(0, 80).map(pickMake)); if (!hits.length) $("pickList").append(el("p", { textContent: "ไม่มีตัวเลือกที่ตรง" })); if (hits.length > 80) $("pickList").append(el("small", { textContent: `แสดง 80 จาก ${hits.length} พิมพ์ค้นหาเพื่อกรอง` }));
}
$("pickQ").oninput = drawPicks; $("pickList").addEventListener("scroll", tipAway);
function pickBase() {
  const my = picker("เลือก base", "กำลังโหลด…", () => D ? bench() : $("craft").close()); $("pickSort").hidden = true;
  call("item_bases", { slot: craftSlot }).then((list) => {
    if (my !== pickRun) return; const held = wornAt(craftSlot)?.type, can = (b) => b.level <= S.level; $("pickNote").textContent = `${list.length} แบบ ตัวที่เลเวลถึงแล้วอยู่ก่อน`;
    pickRows = list.sort((a, b) => (b.type === held) - (a.type === held) || can(b) - can(a) || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : b.level - a.level));
    pickMake = (b) => el("button", { onclick: () => { bench(); edit({ base: b.name }); } }, picture({ base: b.name, type: b.type, rarity: "NORMAL" }), el("span", {}, el("b", { textContent: b.name }), el("small", { textContent: b.kind })), el("span", { className: can(b) ? "side" : "side down", textContent: b.level ? "เลเวล " + b.level : "" })); drawPicks();
  }).catch((e) => { if (my === pickRun) $("pickNote").textContent = e.message; });
}
const KINDS = { prefix: "Prefix", suffix: "Suffix", mod: "mod", rune: "rune ในรูที่", corruption: "corruption" };
function pick(kind, index, use) {
  const my = picker(`เลือก ${KINDS[kind]}${kind === "mod" || kind === "corruption" ? "" : " " + index}`, "PoB กำลังลองทีละตัว…"); $("pickSort").hidden = false;
  call("item_options", { slot: craftSlot, text: D.text, kind, index }).then((r) => {
    if (my !== pickRun) return; $("pickNote").textContent = `${r.total} ตัวเลือก เทียบกับไอเทมตอนนี้${kind === "rune" ? "" : " คิดที่ค่า roll กลาง"}${/fix|mod/.test(kind) ? " tier สูงสุดที่เลเวลนี้ใส่ได้ ปรับได้ทีหลัง" : ""}`; pickRows = r.results;
    pickMake = (x) => el("button", { className: "nopic", onclick: () => { bench(); use(x); } }, el("span", {}, el("b", { textContent: x.name }), x.text ? el("small", { textContent: x.text }) : "", kind === "mod" ? el("small", { textContent: x.affix }) : "", x.limit ? el("small", { textContent: `จำกัด ${x.limit} อัน (Limited to: ${x.limit})` }) : "", x.worse.some((w) => w !== "EHP") ? el("small", { className: "down", textContent: "แย่ลง: " + x.worse.filter((w) => w !== "EHP").join(", ") }) : "", dryRow(x.runs_out), x.level > S.level ? el("small", { className: "down", textContent: `ต้องเลเวล ${x.level}` }) : ""),
      el("span", { className: "side" }, ...[["DPS", r.dps, x.dps], ["EHP", r.ehp, x.ehp]].map(([n, a, v]) => el("span", { className: Math.abs(a - v) < .01 ? "" : v > a ? "up" : "down", textContent: `${n} ${Math.abs(a - v) < .01 ? "เท่าเดิม" : pct(a, v)}` })))); drawPicks();
  }).catch((e) => { if (my === pickRun) $("pickNote").textContent = e.message; });
}
function rowOf(text, onpick, clear, extra) {
  const r = el("div", { className: "modrow" }, el(onpick ? "button" : "span", { className: text ? "mod" : "mod add", textContent: text || "+ เลือก", ...(onpick ? { onclick: onpick } : {}) }), clear ? el("button", { className: "icon", textContent: "✕", ariaLabel: "เอาออก " + text, onclick: clear }) : ""); if (extra) r.append(extra); return r;
}
const roll = (value, label, set) => { const o = el("output", { textContent: value + "%" }), e = el("input", { type: "range", min: 0, max: 100, step: 5, value, oninput: () => o.textContent = e.value + "%", onchange: () => set(+e.value) }); e.setAttribute("aria-label", "ค่า roll " + label); return el("label", { className: "roll" }, el("small", { textContent: "roll" }), e, o); };
function showCraft() { keep($("craft"), drawCraft); }
function drawCraft() {
  const d = D, at = d.lines.indexOf(""), card = el("div", { className: "itemcard" }); card.dataset.rarity = d.rarity;
  card.append(el("div", { className: "head" }, ...d.lines.slice(0, at < 0 ? d.lines.length : at).map((l) => coloured(l, "b"))), el("div", { className: "body" }, ...(at < 0 ? [] : itemBody(d.lines.slice(at + 1), d.bonded))));
  const worn = wornAt(craftSlot);
  $("craftCard").replaceChildren(el("div", { className: "bigpic" }, picture(d)), card, el("div", { className: "effect" }, el("small", { textContent: worn?.name ? `ถ้าใส่แทน ${worn.name}` : "ถ้าใส่ช่องนี้" }), deltas(d.before, d.after)), ...(d.worse.length ? [el("small", { className: "down", textContent: "แย่ลงกว่าเดิม: " + d.worse.join(", ") })] : []), ...lostRows(d.affinity_lost), ...d.affinities.map((a) => affinityBox(a)),
    el("button", { className: "main", textContent: "ใส่ช่อง " + slotName(craftSlot), onclick: () => { const { text, name } = d; $("craft").close(); run("กำลังใส่…", async () => { const s = await call("equip_item", { text, slot: craftSlot }); return `ใส่ ${name} แล้ว · DPS ${fmt(s.stats.CombinedDPS)}${lostSay(s)}${needSay(s)}`; }); } }));
  const R = [], head = (t, side) => el("div", { className: "line" }, el("h3", { textContent: t }), side || ""), num = (value, max, label, set) => { const e = el("input", { type: "number", min: 0, max, value, onchange: () => e.value !== "" && set(Math.max(0, Math.min(max, Math.round(+e.value)))) }); e.setAttribute("aria-label", label); return e; };
  R.push(el("div", { className: "line" }, isCoin(craftSlot) ? "" : el("button", { textContent: "เปลี่ยน base", onclick: pickBase }), d.quality != null ? el("label", {}, "Quality ", num(d.quality, 100, "Quality", (quality) => edit({ quality }))) : ""));
  if (d.choices.length) {
    R.push(head("เลือก mod ของชิ้นนี้"));
    d.choices.forEach((c, k) => {
      const e = el("select", { onchange: () => edit({ choices: d.choices.map((o, i) => i === k ? +e.value : o.id) }) }, ...c.options.map((o) => el("option", { value: o.id, textContent: o.text, disabled: !d.choices_repeat && d.choices.some((x, i) => i !== k && x.id === o.id) })));
      e.value = c.id; e.setAttribute("aria-label", `mod ที่ ${k + 1}`); R.push(el("div", { className: "modrow" }, e));
    });
  }
  if (d.crafted) {
    const all = () => [...d.prefixes, ...d.suffixes].filter((m) => m.id), save = (list) => edit({ mods: list.map((m) => m.id), rolls: list.map((m) => m.roll ?? 50) });
    for (const [list, kind, name] of [["prefixes", "prefix", "Prefix"], ["suffixes", "suffix", "Suffix"]]) {
      R.push(head(name)); d[list].forEach((m, k) => {
        const use = (x) => save([...all().filter((o) => o !== m), { id: x.id, roll: 50 }]); if (!m.id) return R.push(rowOf("", () => pick(kind, k + 1, use)));
        const t = el("select", { onchange: () => save(all().map((o) => o === m ? { id: t.value, roll: m.roll } : o)) }, ...m.tiers.map((x, i) => el("option", { value: x.id, textContent: `T${i + 1} · ${x.text}` }))); t.value = m.id; t.setAttribute("aria-label", "Tier ของ " + m.text);
        R.push(rowOf(m.text, () => pick(kind, k + 1, use), () => save(all().filter((o) => o !== m)), el("div", { className: "tune" }, t, m.ranged ? roll(m.roll, m.text, (v) => save(all().map((o) => o === m ? { ...m, roll: v } : o))) : "")));
      });
    }
  } else if (d.rolls.length) { R.push(head("ค่า roll", el("button", { className: "icon", textContent: "เต็มทุกค่า", onclick: () => edit({ rolls: d.rolls.map(() => 100) }) }))); d.rolls.forEach((r, k) => R.push(rowOf(r.text, null, null, roll(r.roll, r.text, (v) => edit({ rolls: d.rolls.map((o, i) => i === k ? v : o.roll) }))))); }
  if (d.mods.length || (!d.crafted && /MAGIC|RARE/.test(d.rarity))) { const keep = d.mods.map((_, i) => i + 1); R.push(head("Mod บนไอเทม", el("button", { textContent: "+ เพิ่ม mod", onclick: () => pick("mod", 1, (x) => edit({ add_mods: [x.id] })) }))); d.mods.forEach((m, k) => R.push(rowOf(m, null, () => edit({ keep_lines: keep.filter((i) => i !== k + 1) })))); R.push(el("small", { textContent: "ของที่คัดลอกมา PoB ไม่รู้ว่า mod ไหนเป็น Prefix หรือ Suffix จำนวนที่ใส่ได้จริงต้องดูในเกม" })); }
  if (d.max_sockets) {
    const names = d.runes.map((r) => r.name), set = (n) => edit({ sockets: n }); R.push(head(`รู ${d.sockets}/${d.max_sockets}`, el("span", { className: "acts" }, el("button", { textContent: "−", ariaLabel: "ลดรู", disabled: !d.sockets, onclick: () => set(d.sockets - 1) }), el("button", { textContent: "+", ariaLabel: "เพิ่มรู", disabled: d.sockets >= d.max_sockets, onclick: () => set(d.sockets + 1) }))));
    const put = (k, name) => edit({ runes: names.map((n, i) => i === k ? name : n) }); d.runes.forEach((r, k) => { const on = r.name !== "None"; R.push(rowOf(on ? r.name : "", () => pick("rune", k + 1, (x) => put(k, x.id)), on ? () => put(k, "None") : null, r.text ? el("small", { textContent: r.text }) : null)); });
  }
  const box = el("input", { type: "checkbox", checked: d.corrupted, onchange: () => edit({ corrupted: box.checked }) }); R.push(head("Corrupted", el("label", { className: "check" }, box, " corrupt แล้ว")));
  if (d.corrupted && d.can_corrupt) { const had = d.corruptions.map((c) => c.id), fixed = had.some((id) => !id); for (let k = 0; k < 2; k++) { const c = d.corruptions[k]; if (!c && k > d.corruptions.length) break; R.push(fixed ? (c ? rowOf(c.text) : "") : rowOf(c?.text, () => pick("corruption", k + 1, (x) => edit({ corruptions: [...had.filter((_, i) => i !== k), x.id] })), c ? () => edit({ corruptions: had.filter((_, i) => i !== k) }) : null)); } }
  const scroll = $("craftRows").scrollTop; $("craftRows").replaceChildren(...R.filter(Boolean)); $("craftRows").scrollTop = scroll;
}
$("craft").addEventListener("close", () => { if ($("craft").open) return; craftN++; pickRun++; $("craft").classList.remove("wait"); tipAway(); });
seg("pickSort", "dps"); for (const b of $("pickSort").children) b.addEventListener("click", drawPicks);
seg("uSort", "dps"); for (const b of $("uSort").children) b.addEventListener("click", findUniques);
$("uq").oninput = () => { clearTimeout(uT); uT = setTimeout(findUniques, 250); }; $("slotBox").addEventListener("close", () => { uN++; tipAway(); }); $("uList").addEventListener("scroll", tipAway);
let itemT, itemN = 0;
$("itemText").oninput = () => {
  clearTimeout(itemT); const text = $("itemText").value.trim(), my = ++itemN, R = $("itemResult"); R.replaceChildren(); if (!text) return;
  itemT = setTimeout(async () => {
    try {
      const mine = await call("try_item", { text }).catch((e) => { if (S.squire && /takes this item/.test(e.message)) return null; throw e; }), his = S.squire && await call("try_item", { text, slot: "Squire" }).catch(() => null); if (my !== itemN) return; if (!mine && !his) throw new Error("ไม่มีช่องไหนใส่ชิ้นนี้ได้");
      R.append(el("b", { className: (mine || his).rarity, textContent: (mine || his).name }));
      for (const [r, s] of [...(mine ? mine.slots.slice(0, 3).map((s) => [mine, s]) : []), ...(his ? his.slots.map((s) => [his, s]) : [])]) R.append(el("small", { textContent: `${s.label}${s.replaces ? " แทน " + s.replaces : " (ช่องว่าง)"}` }), deltas(r.before, s.after), ...(s.worse.length ? [el("small", { className: "down", textContent: "ทำให้ขาด: " + s.worse.join(", ") })] : []), rageRow(s), ...(r.timeless ? [el("small", { textContent: "ตัวเลขนี้ยังไม่รวม Notable ที่เม็ดเปลี่ยน ใช้ Undying Hate / Heroic Tragedy ในแท็บไอเทม" })] : []), ...lostRows(s.affinity_lost), ...needRows(s.needs_config, r.before.CombinedDPS), el("button", { textContent: "ใส่ช่อง " + s.label, onclick: () => run("กำลังใส่…", async () => { const v = await call("equip_item", { text, slot: s.slot }); $("itemText").value = ""; R.replaceChildren(); return "ใส่ " + r.name + " แล้ว" + lostSay(v) + needSay(v); }) }), el("button", { textContent: "ปรับแต่งก่อนใส่", onclick: () => openCraft(s.slot, { text }) }));
    } catch (e) { if (my === itemN) R.append(el("p", { className: "down", textContent: /cannot read/.test(e.message) ? "PoB อ่านไอเทมนี้ไม่ได้ ต้องคัดลอกจากเกมภาษาอังกฤษ" : e.message })); }
  }, 250);
};

// ---------- agents: Claude, Codex or any other program that speaks MCP
const MCP = location.origin + "/mcp", TOOLS = { tabs: "ดูแท็บ", state: "อ่านบิลด์", load: "เปิดบิลด์", new: "สร้างบิลด์", find: "ค้นหาโหนด", try: "ลองโหนด", change: "ปรับโหนด", plan: "หาแผน passive", apply_plan: "ใช้แผน", main_skill: "เปลี่ยนสกิลหลัก", suggest_gems: "หาซัพพอร์ต", gem: "ปรับเจม", try_gem: "ลองเจม", gem_upgrades: "ดูว่าอัปเจมไหนคุ้ม", summary: "สรุปทุกสกิลและทุกเซ็ต", config: "เงื่อนไขที่ใช้คิด", compare: "เทียบกับอีกบิลด์", attribute: "ตั้งโหนด attribute", try_item: "ลองไอเทม", timeless: "ดูโอกาสของ Timeless Jewel", spectrum: "เทียบ Grand Spectrum", equip_spectrum: "ใส่ Grand Spectrum", try_timeless: "ลอง Timeless Jewel", equip_timeless: "ใส่ Timeless Jewel", equip_item: "ใส่ไอเทม", remove_item: "ถอดไอเทม", try_convert_tree: "ลองแปลง tree", convert_tree: "แปลง tree", uniques: "ค้นหา Unique", copy_flasks: "ดึงขวดและ Charm", edit_item: "แต่งไอเทม", item_options: "หา mod/rune", item_set: "จัดเซ็ตของ", weapon_set: "สลับอาวุธ", level: "ตั้งเลเวล", save: "เซฟ", undo: "ย้อนกลับ", export: "ขอโค้ด PoB" };
const ago = (ms) => ms < 5e3 ? "เมื่อครู่" : ms < 6e4 ? `${Math.round(ms / 1e3)} วินาทีก่อน` : ms < 36e5 ? `${Math.round(ms / 6e4)} นาทีก่อน` : `${Math.round(ms / 36e5)} ชั่วโมงก่อน`;
const copyRow = (text) => el("div", { className: "copy" }, el("code", { textContent: text }), el("button", { textContent: "คัดลอก", onclick: async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText(text); b.textContent = "คัดลอกแล้ว"; } catch { b.textContent = "คัดลอกไม่ได้"; } setTimeout(() => b.textContent = "คัดลอก", 1500); } }));
let aiT;
// Two chats of one program have the same name: each is told by its tab, and moved to another here
const chatTab = (c) => { const e = el("select", { ariaLabel: "แท็บของ " + c.name, onchange: () => call("move_chat", { session: c.session, tab: +e.value }).then(showAgents).catch((x) => say(x.message, "bad")) }, ...(openTabs.some((t) => t.id === c.tab) ? [] : [el("option", { value: "", textContent: "ยังไม่ได้เลือกแท็บ" })]), ...openTabs.map((t) => el("option", { value: t.id, textContent: t.name || "แท็บใหม่" }))); e.value = openTabs.some((t) => t.id === c.tab) ? c.tab : ""; return e; };
async function showAgents() {
  clearTimeout(aiT);
  try {
    const v = await call("agents"), live = v.clients.filter((c) => v.now - c.at < 6e5);
    $("aiDot").className = live.length ? "on" : ""; $("aiBtn").title = live.length ? "ใช้งานล่าสุด: " + live.map((c) => c.name).join(", ") : "ยังไม่มี AI ใช้งานใน 10 นาทีนี้";
    if ($("ai").open) {
      $("aiEdits").checked = v.edits;
      $("aiState").replaceChildren(...(v.clients.length ? v.clients.map((c) => el("div", { className: "line" }, el("span", {}, el("i", { className: v.now - c.at < 6e5 ? "dot on" : "dot" }), c.name), el("small", { textContent: "ใช้งานล่าสุด " + ago(v.now - c.at) }), openTabs.length > 1 ? chatTab(c) : "")) : [el("p", { textContent: "ยังไม่มีโปรแกรมไหนต่อเข้ามาตั้งแต่เปิด studio" })]));
      $("aiLog").replaceChildren(...(v.calls.length ? v.calls.map((c) => { const n = c.tool.replace("studio_", ""); return el("div", { className: "line" }, el("span", { className: c.error ? "down" : "", textContent: `${TOOLS[n] || n}${c.error ? " ไม่สำเร็จ: " + c.error : ""}` }), el("small", { textContent: `${c.client} · ${ago(v.now - c.at)}` })); }) : [el("p", { textContent: "ยังไม่มี" })]));
    }
  } catch { $("aiDot").className = ""; }
  aiT = setTimeout(showAgents, $("ai").open ? 2000 : 15000);
}
async function testMcp(e) {
  const b = e.currentTarget; b.disabled = true;
  try { const r = await fetch("/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }), v = await r.json(); b.textContent = `พร้อมใช้ ${v.result.tools.length} คำสั่ง`; } catch { b.textContent = "ช่อง MCP ไม่ตอบ"; }
  b.disabled = false;
}
$("aiHow").append(
  el("details", { open: true }, el("summary", { textContent: "Claude Code" }), copyRow(`claude mcp add --scope user --transport http studio ${MCP}`), el("small", { textContent: "ถ้าเปิดแชทในโฟลเดอร์ของ studio ไม่ต้องใช้คำสั่งนี้ พิมพ์ /mcp แล้วอนุมัติ studio ได้เลย" })),
  el("details", {}, el("summary", { textContent: "Codex" }), copyRow(`codex mcp add studio --url ${MCP}`), el("small", { textContent: "ถ้าเปิดในโฟลเดอร์ของ studio ให้ trust โฟลเดอร์แทน" })),
  el("details", {}, el("summary", { textContent: "โปรแกรมอื่นที่รองรับ MCP แบบ HTTP" }), copyRow(MCP), copyRow(JSON.stringify({ mcpServers: { studio: { type: "http", url: MCP } } }))),
  el("div", { className: "line" }, el("small", { textContent: "ต่อแล้วให้เปิดแชทใหม่ และเปิด studio ก่อนเปิดแชททุกครั้ง" }), el("button", { textContent: "ทดสอบช่อง MCP", onclick: testMcp })));
$("aiTry").append(...["ดูบิลด์ใน studio แล้วบอกจุดอ่อนที่ควรแก้ก่อน", "หา passive เพิ่มดาเมจ 10 แต้ม แล้วแสดงแผนบนหน้าเว็บ", "คัดลอกเซ็ตของเป็นเซ็ตใหม่ แล้วลองหา Unique ที่ดีกว่าในช่องแหวน"].map(copyRow));
$("aiBtn").onclick = () => { $("ai").showModal(); showAgents(); };
$("aiEdits").onchange = async () => { const e = $("aiEdits"); try { await call("allow_agents", { edits: e.checked }); } catch (x) { e.checked = !e.checked; say(x.message, "bad"); } showAgents(); };
showAgents();

// ---------- tabs and saving
seg("tab", sessionStorage.getItem("side") || "tree"); // stays when another build is opened
function showTab() { const v = $("tab").value; sessionStorage.setItem("side", v); $("side").classList.toggle("gear", v === "items"); for (const s of document.querySelectorAll("[data-tab]")) s.hidden = s.dataset.tab !== v || (s.id === "plan" && !plan); if (v === "gems" && !skillNames) { skillNames = true; call("gem_names").then((l) => $("skills").append(...l.map((n) => el("option", { value: n })))).catch(() => skillNames = false); } }
for (const b of $("tab").children) b.addEventListener("click", showTab);
$("save").onclick = () => { const worn = (slot) => S.items.find((i) => i.slot === slot && i.name); $("saveCard").replaceChildren(buildCard({ ...S, ascendancy: S.ascendancy === "None" ? "" : S.ascendancy, skill: S.skills[S.main_skill - 1], armour: worn("Body Armour"), weapon: worn("Weapon 1") })); $("saveName").value = S.name; $("saveBox").showModal(); $("saveName").select(); };
$("saveForm").onsubmit = (e) => { e.preventDefault(); $("saveBox").close(); run("กำลังเซฟ…", async () => `เซฟเป็น ${(await call("save", { name: $("saveName").value })).saved} แล้ว`); };
$("load").onclick = () => {
  const t = $("code").value.trim(), link = /^https?:\/\//i.test(t), ninja = /^https?:\/\/([\w-]+\.)*poe\.ninja\//i.test(t); $("codeNote").hidden = !link; if (!t) return $("code").focus();
  if (link) { $("codeNote").textContent = ninja ? "poe.ninja ไม่อนุญาตให้โปรแกรมอื่นดึงบิลด์จากลิงก์ เปิดลิงก์นี้ในเบราว์เซอร์ กด Copy ที่โค้ด Path of Building แล้วนำโค้ดมาวางแทน" : "นี่คือลิงก์ ให้วางตัวโค้ด PoB แทน"; return $("code").focus(); }
  $("open").close(); first = true; run("กำลังเปิดบิลด์…", async () => { const v = await call("load", t.startsWith("<") ? { xml: t } : { code: t }); $("code").value = ""; if (v.charms_worn) return `ใส่ ${v.charms_worn.join(", ")} ลงช่อง Charm ที่ว่างให้แล้ว เพราะโค้ดไม่ได้บอกว่าอยู่ช่องไหน${v.charms_left.length ? ` เหลือที่ไม่มีช่อง: ${v.charms_left.join(", ")}` : ""}`; }); };
addEventListener("keydown", (e) => { const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== "range"; if (e.key === "Escape" && ring && !document.querySelector("dialog[open]")) { ring = null; draw(); } if (e.key === "Escape" && held) { unpin(); return; } if (e.key === "Escape" && e.target === $("q")) { $("q").value = ""; $("q").oninput(); spot = null; $("q").blur(); } if (typing || document.querySelector("dialog[open]")) return; if (e.key === "/") { e.preventDefault(); $("q").focus(); } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") { e.preventDefault(); undo(); } else if (e.code === "KeyF" && !e.ctrlKey && !e.metaKey) fit(); });
follow();
