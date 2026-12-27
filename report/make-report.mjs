// node report/make-report.mjs reports/name.json  -> reports/name.html, one self-contained page; the studio lists it. The plan format is in AGENTS.md.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (v) => (typeof v === "number" ? v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 1 }) : esc(v));

// Same placement as PoB's PassiveTree.lua: group centre + orbit radius at the node's angle
export function layout(tree) {
  const { orbitRadii, orbitAnglesByOrbit } = tree.constants;
  const at = new Map();
  for (const [id, n] of Object.entries(tree.nodes)) {
    const g = tree.groups[n.group - 1];
    if (!g || n.ascendancyId || n.ascendancyName) continue;
    const a = orbitAnglesByOrbit[n.orbit ?? 0]?.[n.orbitIndex ?? 0] ?? 0, r = orbitRadii[n.orbit ?? 0] ?? 0;
    at.set(+id, { x: Math.round(g.x + Math.sin(a) * r), y: Math.round(g.y - Math.cos(a) * r), n });
  }
  return at;
}

function treeSvg(tree, allocated, add, remove) {
  const at = layout(tree), have = new Set(allocated), plus = new Set(add), minus = new Set(remove);
  const on = (id) => have.has(id) || plus.has(id);
  const quiet = [], live = [], fresh = [], dots = [], marks = [], seen = new Set();
  for (const [id, p] of at) {
    for (const c of p.n.connections ?? []) {
      const q = at.get(+c.id), key = id < c.id ? `${id}-${c.id}` : `${c.id}-${id}`;
      if (!q || seen.has(key)) continue;
      seen.add(key);
      (on(id) && on(+c.id) ? (plus.has(id) || plus.has(+c.id) ? fresh : live) : quiet).push(`M${p.x} ${p.y}L${q.x} ${q.y}`);
    }
    const kind = plus.has(id) ? "add" : minus.has(id) ? "rem" : have.has(id) ? "have" : "off";
    const r = p.n.isKeystone ? 105 : p.n.isNotable ? 75 : 42;
    if (kind === "off") { dots.push(`M${p.x - r / 2} ${p.y}a${r / 2} ${r / 2} 0 1 0 ${r} 0a${r / 2} ${r / 2} 0 1 0 ${-r} 0`); continue; }
    marks.push(`<circle class="${kind}" cx="${p.x}" cy="${p.y}" r="${kind === "have" ? r : r + 70}"><title>${esc([p.n.name, ...(p.n.stats ?? [])].join("\n"))}</title></circle>`);
  }
  const pts = [...at].filter(([id]) => on(id) || minus.has(id)).map(([, p]) => p);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), pad = 500;
  const box = pts.length ? [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad] : [-13000, -13000, 26000, 26000];
  return `<svg id="tree" viewBox="${box.join(" ")}" role="img" aria-label="ผัง passive"><path class="quiet" d="${quiet.join("")}"/><path class="dots" d="${dots.join("")}"/><path class="live" d="${live.join("")}"/><path class="fresh" d="${fresh.join("")}"/>${marks.join("")}</svg>`;
}

// Labels ending in "(%)" are percentages already: show points, not a percentage of a percentage
const change = ({ label, before, after }) => {
  if (typeof before !== "number" || typeof after !== "number" || before === after) return "–";
  if (label.endsWith("(%)")) return `${after > before ? "+" : ""}${+(after - before).toFixed(1)}`;
  return before ? `${after > before ? "+" : ""}${(((after - before) / before) * 100).toFixed(1)}%` : `+${after}`;
};
// Each stat keeps the colour the game and the studio give it
const HUES = [[/dps|damage|ดาเมจ/i, "#f0b95a"], [/fire/i, "#ff8552"], [/cold/i, "#6db8ff"], [/lightning/i, "#ffd95a"], [/chaos/i, "#c983e8"], [/ehp|อึด/i, "#e8dcc0"], [/life/i, "#ff6b6b"], [/energy|\bES\b/i, "#8fb4ff"], [/mana/i, "#5b8cff"], [/spirit/i, "#b9a2ff"], [/evasion/i, "#c3d65c"], [/armour/i, "#d6a07a"]];
const hue = (label) => HUES.find(([re]) => re.test(label))?.[1] ?? "#c9c2b2";
// What stayed in the stat's colour, then what was gained or lost
function bar({ label, before, after }) {
  if (typeof before !== "number" || typeof after !== "number") return "";
  const full = label.endsWith("(%)") ? Math.max(75, before, after) : Math.max(before, after), w = (v) => (full > 0 ? Math.max(0, (v / full) * 100).toFixed(1) : 0);
  return `<span class="bar" aria-hidden="true"><i style="width:${w(Math.min(before, after))}%"></i><i class="${after > before ? "more" : "less"}" style="width:${w(Math.max(before, after)) - w(Math.max(0, Math.min(before, after)))}%"></i></span>`;
}
const list = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;

export function render(plan, tree) {
  for (const k of ["title", "stats", "steps", "allocated"]) if (plan[k] == null) throw new Error(`the report needs "${k}"`);
  const tone = (s) => (s.before === s.after || typeof s.before !== "number" || typeof s.after !== "number" ? "" : s.after > s.before ? "up" : "down");
  const stats = plan.stats.map((s) => `<li style="--k:${hue(s.label)}"><span class="name">${esc(s.label.replace(/ *\(%\)$/, ""))}</span><span class="pill ${tone(s)}">${tone(s) ? change(s) : "เท่าเดิม"}</span><span class="now">${fmt(s.after)}${s.label.endsWith("(%)") ? "%" : ""}</span><span class="was">${tone(s) ? "จาก " + fmt(s.before) : ""}</span>${bar(s)}</li>`).join("");
  const steps = plan.steps.map((s) => `<li><h3>${esc(s.title)}</h3><p class="pill ${/^[^+]*[-−]\d/.test(s.gain ?? "") ? "down" : "up"}">${esc(s.gain)}</p><p class="why">${esc(s.why)}</p></li>`).join("");
  const options = plan.options?.length ? `<section><h2>ทางเลือกที่ลองแล้ว</h2><div class="scroll"><table><thead><tr><th>แบบ</th><th>DPS</th><th>EHP</th><th class="note">ข้อแลก</th></tr></thead><tbody>${plan.options.map((o) => `<tr><th scope="row">${esc(o.name)}</th><td>${esc(o.dps)}</td><td>${esc(o.ehp)}</td><td class="note">${esc(o.note)}</td></tr>`).join("")}</tbody></table></div></section>` : "";
  const codes = (plan.codes ?? []).map((c, i) => `<div class="code"><span>${esc(c.label)}</span><button data-code="c${i}">คัดลอกโค้ด PoB</button><textarea id="c${i}" readonly rows="2" aria-label="${esc(c.label)}">${esc(c.code)}</textarea></div>`).join("");
  const lists = [["เรื่อง passive", plan.passives], ["ตัวเลขนี้ขึ้นกับอะไร", plan.assumptions]].filter(([, l]) => l?.length).map(([h, l]) => `<section><h2>${h}</h2>${list(l)}</section>`).join("");
  return `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(plan.title)}</title><style>
:root{--bg:#0d1114;--panel:#12171b;--ink:#ece6d8;--soft:#a3a9aa;--line:#33322c;--quiet:#3a4147;--have:#e0b566;--add:#5ee6b1;--rem:#ff7f6b;color-scheme:dark}
@media print{:root{--bg:#fff;--panel:#fff;--ink:#1d1b17;--soft:#55514a;--line:#cfcabd;--quiet:#cfcabd;--have:#8a6212;--add:#0f6b4d;--rem:#b02a20;color-scheme:light}.stats .name{color:var(--ink)}.legend .soft,.code button{display:none}}
*{box-sizing:border-box}::selection{background:var(--have);color:#1d1405}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 "Leelawadee UI","Noto Sans Thai",system-ui,sans-serif}
main{max-width:1240px;margin:auto;padding:36px 24px 72px}h1,h2{font-family:"Palatino Linotype","Leelawadee UI",Georgia,serif;font-weight:600;text-wrap:balance}h1{font-size:2rem;line-height:1.3;margin:0}h2{font-size:1.3rem;line-height:1.35;color:var(--have);margin:0 0 12px}h3{font-size:1rem;margin:0}
p{margin:0;max-width:70ch}.sub{color:var(--soft);margin-top:4px}.verdict{font-size:1.25rem;line-height:1.55;margin-top:18px}
.two{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(320px,1fr);gap:36px;align-items:start;margin-top:32px}.two>*{min-width:0}.rest{display:grid;gap:36px;min-width:0}.rest{margin-top:44px}
@media(max-width:860px){main{padding:24px 16px 56px}h1{font-size:1.6rem}.two{grid-template-columns:minmax(0,1fr)}}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{padding:7px 12px 7px 0;border-bottom:1px solid var(--line);text-align:right}th:last-child,td:last-child{padding-right:0}th:first-child{text-align:left;font-weight:400}.note.note{text-align:left;min-width:220px;padding-left:12px}thead th{color:var(--soft);font-size:.9rem;font-weight:400}.pill{justify-self:end;align-self:start;border-radius:99px;padding:1px 11px;font-size:.92rem;font-weight:600;white-space:nowrap;color:var(--soft);background:rgba(140,150,155,.14)}.pill.up{color:var(--add);background:color-mix(in srgb,var(--add) 15%,transparent)}.pill.down{color:var(--rem);background:color-mix(in srgb,var(--rem) 16%,transparent)}
.stats.stats{list-style:none;padding:0;max-width:none;display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:12px;margin-top:28px}.stats li{display:grid;grid-template-columns:1fr auto;gap:2px 10px;align-items:baseline;padding:13px 15px 15px;border-radius:12px;border:1px solid color-mix(in srgb,var(--k) 38%,transparent);background:color-mix(in srgb,var(--k) 9%,var(--panel))}.stats .name{color:var(--k);font-weight:600}.stats .now{font:600 1.7rem/1.25 "Palatino Linotype",Georgia,serif;font-variant-numeric:lining-nums tabular-nums}.stats .was{color:var(--soft);font-size:.92rem;text-align:right}
.bar{grid-column:1/-1;display:flex;height:9px;margin-top:7px;border-radius:5px;overflow:hidden;background:rgba(140,150,155,.18);print-color-adjust:exact}.bar i{background:var(--k)}.bar .more{background:var(--add)}.bar .less{background:var(--rem);opacity:.55}.scroll{overflow-x:auto}
.map{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden}#tree{display:block;width:100%;height:min(68vh,620px);cursor:grab;touch-action:pan-y}@media(max-width:860px){#tree{height:min(48vh,420px)}}
.quiet{stroke:var(--quiet);stroke-width:14;fill:none}.dots{fill:var(--quiet)}.live{stroke:var(--have);stroke-width:34;fill:none}.fresh{stroke:var(--add);stroke-width:46;fill:none}.have{fill:var(--have)}.add{fill:var(--add);stroke:var(--panel);stroke-width:30}.rem{fill:var(--rem);stroke:var(--panel);stroke-width:30}
.legend{display:flex;flex-wrap:wrap;gap:4px 18px;padding:10px 14px;border-top:1px solid var(--line);font-size:.92rem}.legend i{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:6px}.soft{color:var(--soft)}.finger{display:none}@media(pointer:coarse){.finger{display:inline}.mouse{display:none}}
ol{list-style:none;counter-reset:n;padding:0;margin:0}ol li{counter-increment:n;display:grid;grid-template-columns:1.7em minmax(0,1fr) auto;gap:2px 12px;padding:13px 0;border-bottom:1px solid var(--line)}ol li::before{content:counter(n);width:1.7em;height:1.7em;line-height:1.7em;text-align:center;border-radius:50%;background:color-mix(in srgb,var(--have) 22%,transparent);color:var(--have);font-weight:600;font-size:.9rem}.why{grid-column:2/-1;color:var(--soft)}ul{padding-left:1.2em;margin:0;max-width:75ch}
.code{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px}.code+.code{margin-top:18px}textarea{flex:1 0 100%;width:100%;background:var(--panel);color:var(--soft);border:1px solid var(--line);border-radius:8px;padding:9px;font:12px/1.45 ui-monospace,monospace;resize:vertical}
button{font:inherit;padding:8px 16px;border-radius:8px;border:1px solid var(--have);background:none;color:var(--ink);cursor:pointer}button:hover{background:rgba(224,181,102,.16)}:focus-visible{outline:2px solid var(--have);outline-offset:2px}
</style></head><body><main><h1>${esc(plan.title)}</h1><p class="sub">${esc(plan.subtitle)}</p><p class="verdict">${esc(plan.verdict)}</p>
<ul class="stats" aria-label="ก่อนและหลัง">${stats}</ul>
<div class="two"><div class="map">${treeSvg(tree, plan.allocated, plan.add ?? [], plan.remove ?? [])}<div class="legend"><span><i style="background:var(--have)"></i>มีอยู่แล้ว</span><span><i style="background:var(--add)"></i>เพิ่ม (${(plan.add ?? []).length})</span><span><i style="background:var(--rem)"></i>ถอน (${(plan.remove ?? []).length})</span><span class="soft mouse">ลากเพื่อเลื่อน หมุนล้อเพื่อซูม ชี้เพื่ออ่าน</span><span class="soft finger">ใช้สองนิ้วเพื่อเลื่อนและซูมผัง</span></div></div>
<section><h2>สิ่งที่ควรทำ</h2><ol>${steps}</ol></section></div>
<div class="rest">${options}${lists}${codes ? `<section><h2>เอาไปเปิดใน Path of Building</h2>${codes}</section>` : ""}</div></main><script>
document.querySelectorAll("[data-code]").forEach(b=>b.onclick=async()=>{const t=document.getElementById(b.dataset.code);let ok=true;try{await navigator.clipboard.writeText(t.value)}catch{t.select();ok=document.execCommand("copy")}b.textContent=ok?"คัดลอกแล้ว":"กด Ctrl+C เพื่อคัดลอก"});
const v=document.getElementById("tree"),b=v.viewBox.baseVal,f=new Map();const k=()=>Math.max(b.width/v.clientWidth,b.height/v.clientHeight);
const zoom=(z,x,y)=>{if(b.width*z>40000||b.width*z<800)return;const m=new DOMPoint(x,y).matrixTransform(v.getScreenCTM().inverse());b.x=m.x-(m.x-b.x)*z;b.y=m.y-(m.y-b.y)*z;b.width*=z;b.height*=z};
v.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?1.2:1/1.2,e.clientX,e.clientY)};
v.onpointerdown=e=>{f.set(e.pointerId,[e.clientX,e.clientY]);v.setPointerCapture(e.pointerId)};v.onpointerup=v.onpointercancel=e=>f.delete(e.pointerId);
v.onpointermove=e=>{const p=f.get(e.pointerId);if(!p)return;const n=[e.clientX,e.clientY],s=k()/f.size,o=[...f].find(([i])=>i!==e.pointerId)?.[1];b.x-=(n[0]-p[0])*s;b.y-=(n[1]-p[1])*s;if(o)zoom(Math.hypot(p[0]-o[0],p[1]-o[1])/(Math.hypot(n[0]-o[0],n[1]-o[1])||1),(n[0]+o[0])/2,(n[1]+o[1])/2);f.set(e.pointerId,n)};
for(const t of["touchstart","touchmove"])v.addEventListener(t,e=>{if(e.touches.length>1)e.preventDefault()},{passive:false});
</script></body></html>`;
}

// The passives and tree version of the tree that is active in a saved build
export function activeTree(xml) {
  const specs = [...xml.matchAll(/<Spec\b[^>]*>/g)].map((m) => m[0]);
  const spec = specs[Number(/<Tree\b[^>]*\bactiveSpec="(\d+)"/.exec(xml)?.[1] ?? 1) - 1] ?? specs[0];
  if (!spec) throw new Error("build_xml has no passive tree");
  const attr = (n) => new RegExp(`\\b${n}="([^"]*)"`).exec(spec)?.[1];
  return { allocated: (attr("nodes") ?? "").split(",").filter(Boolean).map(Number), tree_version: attr("treeVersion") };
}
const newest = (dir) => fs.readdirSync(dir).filter((d) => /^\d+_\d+$/.test(d)).sort((a, b) => a.replace("_", ".") - b.replace("_", ".")).at(-1);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [planFile, out = planFile?.replace(/\.json$/i, "") + ".html"] = process.argv.slice(2);
  if (!planFile) throw new Error("usage: node report/make-report.mjs reports/name.json");
  let plan = JSON.parse(fs.readFileSync(planFile, "utf8"));
  if (plan.build_xml) plan = { ...activeTree(fs.readFileSync(plan.build_xml, "utf8")), ...plan };
  const trees = path.join(import.meta.dirname, "..", "pob2", "TreeData");
  const tree = JSON.parse(fs.readFileSync(path.join(trees, plan.tree_version ?? newest(trees), "tree.json"), "utf8"));
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, render(plan, tree));
  console.log(path.resolve(out));
}
