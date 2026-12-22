// Run by test_pourplan.py: node engine_test.js job.json. Prints JSON.
const fs = require("fs"), W = __dirname + "/../pourplan/web/";
const job = JSON.parse(fs.readFileSync(process.argv[2], "utf8")), M = require(W + "engine.js").create(job), S = require(W + "pictures.js").create(M);
const D = M.DEFAULTS, out = { problems: [], finish: {} };
const cases = { base: {}, two: { pourCrews: 2 }, overtime: { overtime: 3 }, night: { nights: "pour" }, all: { nights: "all" }, inOrder: { bayOrder: "prog" },
  gapsFirst: { bayOrder: "infillFirst" }, oneSet: { setsPerWall: 1 }, twoSets: { setsPerWall: 2, overtime: 1.5 }, whole: { zoneLag: false }, strict: { strict: true }, slow: { riseRate: 0.3 } };
for (const [k, x] of Object.entries(cases)) { const p = { ...D, ...x }, r = M.plan(p); out.finish[k] = r.finish; out.problems.push(...M.audit(p, r).map(m => k + ": " + m)); }
const r = M.plan(D), broken = { ...r, tasks: r.tasks.map(t => t.kind === "pour" ? { ...t, start: 0, end: t.hrs / 24 } : t) };
out.auditCatches = M.audit(D, broken).length; out.pours = r.pours; out.q = M.quantities(D);
out.areas = Object.fromEntries(M.IDS.map(w => [w, M.WALLS[w].bays.map((_, b) => S.area(S.footprint(w, b)))]));
out.svg = [S.plan(""), S.climb(), ...Array.from({ length: Math.ceil(r.finish) }, (_, d) => S.view(r, d))].filter(s => /NaN|undefined|Infinity/.test(s)).length;
out.lastDay = S.caption(r, Math.floor(r.finish)); console.log(JSON.stringify(out));
