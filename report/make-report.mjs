// node report/make-report.mjs plan.json out.html  -> one self-contained page. The plan format is in AGENTS.md.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (v) => (typeof v === "number" ? v.toLocaleString("en-US", { maximumFractionDigits: 1 }) : esc(v));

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
  const quiet = [], live = [], dots = [], marks = [], seen = new Set();
  for (const [id, p] of at) {
    for (const c of p.n.connections ?? []) {
      const q = at.get(+c.id), key = id < c.id ? `${id}-${c.id}` : `${c.id}-${id}`;
      if (!q || seen.has(key)) continue;
      seen.add(key);
      (on(id) && on(+c.id) ? live : quiet).push(`M${p.x} ${p.y}L${q.x} ${q.y}`);
    }
    const kind = plus.has(id) ? "add" : minus.has(id) ? "rem" : have.has(id) ? "have" : "off";
    const r = p.n.isKeystone ? 105 : p.n.isNotable ? 75 : 42;
    if (kind === "off") { dots.push(`M${p.x - r / 2} ${p.y}a${r / 2} ${r / 2} 0 1 0 ${r} 0a${r / 2} ${r / 2} 0 1 0 ${-r} 0`); continue; }
    marks.push(`<circle class="${kind}" cx="${p.x}" cy="${p.y}" r="${kind === "have" ? r : r + 70}"><title>${esc([p.n.name, ...(p.n.stats ?? [])].join("\n"))}</title></circle>`);
  }
  const pts = [...at].filter(([id]) => on(id) || minus.has(id)).map(([, p]) => p);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), pad = 500;
  const box = pts.length ? [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad] : [-13000, -13000, 26000, 26000];
  return `<svg id="tree" viewBox="${box.join(" ")}" role="img" aria-label="ผัง passive"><path class="quiet" d="${quiet.join("")}"/><path class="dots" d="${dots.join("")}"/><path class="live" d="${live.join("")}"/>${marks.join("")}</svg>`;
}

// Labels ending in "(%)" are percentages already: show points, not a percentage of a percentage
const change = ({ label, before, after }) => {
  if (typeof before !== "number" || typeof after !== "number" || before === after) return "–";
  if (label.endsWith("(%)")) return `${after > before ? "+" : ""}${+(after - before).toFixed(1)}`;
  return before ? `${after > before ? "+" : ""}${(((after - before) / before) * 100).toFixed(1)}%` : `+${after}`;
};
const list = (items) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;

export function render(plan, tree) {
  const rows = plan.stats.map((s) => `<tr><th scope="row">${esc(s.label)}</th><td>${fmt(s.before)}</td><td>${fmt(s.after)}</td><td>${change(s)}</td></tr>`).join("");
  const steps = plan.steps.map((s) => `<li><h3>${esc(s.title)}</h3><p class="gain">${esc(s.gain)}</p><p>${esc(s.why)}</p></li>`).join("");
  const options = plan.options?.length ? `<h2>ทางเลือกที่ลองแล้ว</h2><div class="scroll"><table><thead><tr><th>แบบ</th><th>DPS</th><th>EHP</th><th class="note">ข้อแลก</th></tr></thead><tbody>${plan.options.map((o) => `<tr><th scope="row">${esc(o.name)}</th><td>${esc(o.dps)}</td><td>${esc(o.ehp)}</td><td class="note">${esc(o.note)}</td></tr>`).join("")}</tbody></table></div>` : "";
  const codes = (plan.codes ?? []).map((c, i) => `<div class="code"><button data-code="c${i}">คัดลอกโค้ด PoB</button><span>${esc(c.label)}</span><textarea id="c${i}" readonly rows="2" aria-label="${esc(c.label)}">${esc(c.code)}</textarea></div>`).join("");
  return `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(plan.title)}</title><style>
:root{--bg:#f6f5f1;--panel:#fff;--ink:#23211d;--soft:#68635a;--line:#d9d5ca;--quiet:#cfcabd;--have:#a8781a;--add:#12805c;--rem:#c2352b}
@media(prefers-color-scheme:dark){:root{--bg:#171614;--panel:#201e1b;--ink:#ece8df;--soft:#a69f92;--line:#3a3631;--quiet:#3d3933;--have:#d9a441;--add:#3ecf9a;--rem:#ff7a6e}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 "Leelawadee UI","Noto Sans Thai",system-ui,sans-serif}
main{max-width:1240px;margin:auto;padding:28px 20px 60px}h1{font-size:1.7rem;line-height:1.3;margin:0 0 4px}h2{font-size:1.2rem;margin:36px 0 10px}h3{font-size:1rem;margin:0}
p{margin:4px 0;max-width:70ch}.sub{color:var(--soft)}.verdict{font-size:1.08rem;margin-top:14px}
.two{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(300px,1fr);gap:24px;align-items:start}@media(max-width:860px){.two{grid-template-columns:minmax(0,1fr)}}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{padding:7px 10px 7px 0;border-bottom:1px solid var(--line);text-align:right}th:first-child{text-align:left;font-weight:500}.note.note{text-align:left;min-width:220px;padding-left:12px}thead th{color:var(--soft);font-size:.87rem}.scroll{overflow-x:auto}
.map{background:var(--panel);border:1px solid var(--line);border-radius:8px;overflow:hidden}#tree{display:block;width:100%;height:min(68vh,620px);cursor:grab;touch-action:none}
.quiet{stroke:var(--quiet);stroke-width:14;fill:none}.dots{fill:var(--quiet)}.live{stroke:var(--have);stroke-width:34;fill:none}.have{fill:var(--have)}.add{fill:var(--add);stroke:var(--panel);stroke-width:30}.rem{fill:var(--rem);stroke:var(--panel);stroke-width:30}
.legend{display:flex;flex-wrap:wrap;gap:6px 18px;padding:10px 14px;border-top:1px solid var(--line);font-size:.9rem}.legend i{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:6px}
ol{padding-left:1.3em;margin:0}ol li{margin-bottom:16px}.gain{color:var(--add);font-weight:600}ul{padding-left:1.2em;margin:0;max-width:75ch}
.code{display:grid;grid-template-columns:auto 1fr;gap:8px 12px;align-items:center;margin-bottom:14px}textarea{grid-column:1/-1;width:100%;background:var(--panel);color:var(--soft);border:1px solid var(--line);border-radius:6px;padding:8px;font:12px/1.4 ui-monospace,monospace;resize:vertical}
button{font:inherit;padding:7px 14px;border-radius:6px;border:1px solid var(--ink);background:var(--ink);color:var(--bg);cursor:pointer}button:focus-visible{outline:3px solid var(--have);outline-offset:2px}
</style></head><body><main><h1>${esc(plan.title)}</h1><p class="sub">${esc(plan.subtitle)}</p><p class="verdict">${esc(plan.verdict)}</p>
<h2>ก่อนและหลัง</h2><div class="two"><div class="map">${treeSvg(tree, plan.allocated, plan.add ?? [], plan.remove ?? [])}<div class="legend"><span><i style="background:var(--have)"></i>มีอยู่แล้ว</span><span><i style="background:var(--add)"></i>เพิ่ม (${(plan.add ?? []).length})</span><span><i style="background:var(--rem)"></i>ถอน (${(plan.remove ?? []).length})</span><span class="sub">ลากเพื่อเลื่อน หมุนล้อเพื่อซูม ชี้เพื่ออ่าน</span></div></div>
<div class="scroll"><table><thead><tr><th>ค่า</th><th>ก่อน</th><th>หลัง</th><th>ต่าง</th></tr></thead><tbody>${rows}</tbody></table></div></div>
<h2>สิ่งที่ควรทำ</h2><ol>${steps}</ol>${options}
${plan.passives?.length ? `<h2>เรื่อง passive</h2>${list(plan.passives)}` : ""}${plan.assumptions?.length ? `<h2>ตัวเลขนี้ขึ้นกับอะไร</h2>${list(plan.assumptions)}` : ""}
${codes ? `<h2>เอาไปเปิดใน Path of Building</h2>${codes}` : ""}</main><script>
document.querySelectorAll("[data-code]").forEach(b=>b.onclick=async()=>{const t=document.getElementById(b.dataset.code);try{await navigator.clipboard.writeText(t.value)}catch{t.select();document.execCommand("copy")}b.textContent="คัดลอกแล้ว"});
const v=document.getElementById("tree"),b=v.viewBox.baseVal;let d=null;const k=()=>Math.max(b.width/v.clientWidth,b.height/v.clientHeight);
v.onwheel=e=>{e.preventDefault();const z=e.deltaY>0?1.2:1/1.2;if(b.width*z>40000||b.width*z<800)return;const m=new DOMPoint(e.clientX,e.clientY).matrixTransform(v.getScreenCTM().inverse());b.x=m.x-(m.x-b.x)*z;b.y=m.y-(m.y-b.y)*z;b.width*=z;b.height*=z};
v.onpointerdown=e=>{d=[e.clientX,e.clientY,b.x,b.y];v.setPointerCapture(e.pointerId)};v.onpointermove=e=>{if(d){b.x=d[2]-(e.clientX-d[0])*k();b.y=d[3]-(e.clientY-d[1])*k()}};v.onpointerup=v.onpointercancel=()=>d=null;
</script></body></html>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [planFile, out] = process.argv.slice(2);
  if (!out) throw new Error("usage: node report/make-report.mjs plan.json out.html");
  const plan = JSON.parse(fs.readFileSync(planFile, "utf8"));
  if (plan.build_xml) plan.allocated = /<Spec\b[^>]*\bnodes="([^"]*)"/.exec(fs.readFileSync(plan.build_xml, "utf8"))[1].split(",").map(Number); // shortcut: first tree of the file, pass allocated when a build has several
  const tree = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "pob2", "TreeData", plan.tree_version ?? "1_0", "tree.json"), "utf8"));
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, render(plan, tree));
  console.log(path.resolve(out));
}
