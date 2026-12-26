// Reads one poe2db.tw page per name and keeps only the parts an agent needs. Nothing here feeds PoB's numbers.
import fs from "node:fs";
import path from "node:path";

const HOST = "poe2db.tw";
const KEEP_MS = 7 * 86400_000;
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—" };

export function text(html) {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(div|li|tr|p)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
      const n = hex ? parseInt(hex, 16) : dec ? +dec : null;
      return n === null ? ENTITIES[name] ?? all : n <= 0x10ffff ? String.fromCodePoint(n) : all;
    })
    .replace(/<size:\d+>|[{}]/g, "") // game markup left in some Thai names
    .replace(/\u200b/g, "") // poe2db marks Thai word breaks with it
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

export const slug = (name) => encodeURIComponent(name.trim().replace(/['’]/g, "").replace(/\s+/g, "_"));

function table(html, title) {
  const at = html.indexOf(`card-header">${title}`);
  if (at < 0) return [];
  const body = html.slice(at, html.indexOf("</table>", at));
  return [...body.matchAll(/<tr>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>/g)].map((m) => [text(m[1]), m[2]]);
}

export function parse(html, name) {
  const at = html.indexOf("newItemPopup");
  if (at < 0) return null;
  const start = html.indexOf(">", at) + 1;
  const ends = ["itemboximage", "newItemPopup", 'class="card '].map((s) => html.indexOf(s, start)).filter((i) => i > 0);
  const end = html.lastIndexOf("<", Math.min(html.length, start + 20_000, ...ends));
  const id = /PassiveSkillsHash<\/div>\s*<div class="value">(\d+)/.exec(html)?.[1];
  const history = table(html, "Version history").slice(0, 5).map(([version, cell]) => {
    // One patch note can list dozens of skills: keep the lines about this one
    const lines = text(cell).split("\n");
    const own = lines.filter((l) => l.toLowerCase().includes(name.toLowerCase()));
    return { version, changes: (own.length ? own : lines).join("\n").slice(0, 600) };
  });
  const supports = table(html, "Recommended Support Gems").flatMap(([, cell]) => [...cell.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((m) => text(m[1])));
  return {
    text: text(html.slice(start, end)).slice(0, 4000),
    ...(id ? { passive_id: +id } : {}),
    ...(history.length ? { history } : {}),
    ...(supports.length ? { recommended_supports: supports } : {}),
  };
}

async function page(name, lang, cacheDir, get) {
  const url = `https://${HOST}/${lang}/${slug(name)}`;
  const file = path.join(cacheDir, `${lang}_${slug(name).replace(/[^\w%-]/g, "_")}.json`);
  try {
    if (Date.now() - fs.statSync(file).mtimeMs < KEEP_MS) return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {}
  const res = await get(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; personal-build-helper)" }, signal: AbortSignal.timeout(25_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`poe2db HTTP ${res.status}`);
  if (res.url && new URL(res.url).hostname !== HOST) throw new Error("poe2db redirected to another site");
  const found = parse(await res.text(), name);
  if (!found) return null;
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ url, ...found }));
  return { url, ...found };
}

// English carries the patch history, Thai the translated text
export async function lookup(name, { cacheDir, get = fetch }) {
  if (!slug(name)) return { name, found: false };
  try {
    const [en, th] = await Promise.all([page(name, "us", cacheDir, get), page(name, "th", cacheDir, get)]);
    if (!en && !th) return { name, found: false };
    const { text: english, ...rest } = en ?? {};
    return { name, found: true, thai: th?.text, english, ...rest, url: th?.url ?? en.url };
  } catch (e) {
    return { name, error: String(e.message ?? e) };
  }
}
