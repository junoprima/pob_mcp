// The build every test here starts from: a level 95 Master at Arms with three weapon sets (Manifold Master).
import { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { fixture, start } from "./harness.mjs";

export const XML = fixture("master-at-arms.xml"), GIANTS_BLOOD = 32349, SANDBLAST = 2, INFERNAL_STEP = 1;
export const s = {};
before(async () => { Object.assign(s, await start()); });
after(async () => { await s.stop?.(); });
beforeEach(async () => { await s.api("load", { xml: XML, name: "case" }); });
export const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
export const xml = async () => (await s.api("export")).xml;
