// pourplan pictures: plan, day-by-day 3D view and the climbing steps, drawn from the wall outlines in the job file.
// x = metres along the walls, y = across (up on the plan), z = up. Plain SVG strings, no libraries.
(function (root) {
  const f1 = x => (Math.round(x * 10) / 10).toString();
  const poly = (pts, cls) => `<polygon class="${cls}" points="${pts.map(p => f1(p[0]) + "," + f1(p[1])).join(" ")}"/>`;
  const text = (x, y, s, a, cls) => `<text x="${f1(x)}" y="${f1(y)}" text-anchor="${a || "middle"}" class="${cls || "lbl"}">${s}</text>`;
  const area = p => Math.abs(p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0)) / 2;
  const STATES = ["Not started", "Rebar", "Forms on", "Pouring", "Poured"];

  // part of a wall face between two joints; a face is [[x, y], ...] and may step (same x twice)
  function clip(pts, a, b) {
    const at = (x, side) => { let y = pts[0][1];
      for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        if (x1 > x0 && x >= x0 - 1e-9 && x <= x1 + 1e-9) { y = y0 + (y1 - y0) * (x - x0) / (x1 - x0); if (side < 0 || x < x1 - 1e-9) return y; } }
      return y; };
    return [[a, at(a, 1)], ...pts.filter(p => p[0] > a + 1e-6 && p[0] < b - 1e-6), [b, at(b, -1)]];
  }

  function create(M) {
    const { IDS, WALLS, LIFTS, FIRST } = M, V = M.job.view || {};
    const pair = p => p.map(q => Array.isArray(q) ? q : [q.x, q.y]);
    const faces = Object.fromEntries(IDS.map(w => [w, [pair(WALLS[w].face_a), pair(WALLS[w].face_b)]]));
    const mid = w => { const ys = faces[w].flat().map(p => p[1]); return (Math.min(...ys) + Math.max(...ys)) / 2; };
    const farFirst = IDS.slice().sort((a, b) => mid(b) - mid(a));
    // walls are pulled apart in 3D so the ones behind show; strips that touch stay together
    const groups = []; for (const w of farFirst) { const g = groups.find(g => g.some(o => M.touching(w).includes(o))); if (g) g.push(w); else groups.push([w]); }
    const spread = {}; groups.forEach((g, i) => g.forEach(w => { spread[w] = ((groups.length - 1) / 2 - i) * (V.spread ?? 6.5); }));
    const joined = w => !M.LINK[w] && M.touching(w).length > 0, label = (w, b) => (joined(w) ? w : "") + WALLS[w].bays[b].name;
    const footprint = (w, b, apart) => { const J = WALLS[w].joints, dy = apart ? spread[w] : 0;
      return [...clip(faces[w][0], J[b], J[b + 1]), ...clip(faces[w][1], J[b], J[b + 1]).reverse()].map(([x, y]) => [x, y + dy]); };
    const nameOf = w => M.LINK[w] ? M.LINK[w].name[0].toLowerCase() + M.LINK[w].name.slice(1) : WALLS[w].name[0].toLowerCase() + WALLS[w].name.slice(1);
    const all = IDS.flatMap(w => faces[w].flat()), lo = i => Math.min(...all.map(p => p[i])), hi = i => Math.max(...all.map(p => p[i]));

    // a link spans from one wall to the other: the two facing faces, looked up at its middle
    const between = (l, apart) => { const x = (l.x[0] + l.x[1]) / 2, ids = [...new Set(l.touches.map(t => t[0]))].sort((a, b) => mid(b) - mid(a));
      const at = (w, pick) => pick(...faces[w].map(f => clip(f, x, WALLS[w].joints[WALLS[w].joints.length - 1])[0][1])) + (apart ? spread[w] : 0);
      return [at(ids[0], Math.min), at(ids[1], Math.max)]; };
    function plan(north) {
      const S = 930 / (hi(0) - lo(0)), X = x => 20 + (x - lo(0)) * S, Y = y => 34 + (hi(1) - y) * S;
      let h = "";
      for (const w of farFirst) WALLS[w].bays.forEach((bay, b) => {
        const fp = footprint(w, b), A = fp.reduce((s, [x, y], i) => { const [u, v] = fp[(i + 1) % fp.length], c = x * v - u * y; return [s[0] + c, s[1] + (x + u) * c, s[2] + (y + v) * c]; }, [0, 0, 0]);
        h += poly(fp.map(([x, y]) => [X(x), Y(y)]), M.phase(w, b) ? "second" : "first") ;
        const ys = fp.map(p => p[1]), thin = (Math.max(...ys) - Math.min(...ys)) * S < 22; // letters go below a wall too thin to hold them
        h += text(X(A[1] / A[0] / 3), thin ? Y(Math.min(...ys)) + 20 : Y(A[2] / A[0] / 3) + 6, label(w, b), "middle", thin ? "bay" : M.phase(w, b) ? "bay on2" : "bay on1");
      });
      farFirst.forEach((w, i) => { if (joined(w)) return; // names sit above each wall, except the nearest one, which has its name below
        const x = Math.min(...faces[w].flat().map(p => p[0])) + ((V.label_shift || {})[w] || 0), below = i > 0 && i === farFirst.length - 1;
        const ys = faces[w].flatMap(p => p.filter(q => q[0] < x + 0.2 * (hi(0) - lo(0))).map(q => q[1]));
        h += text(X(x) + 8, below ? Y(Math.min(...ys)) + 20 : Y(Math.max(...ys)) - 8, WALLS[w].name, "start"); });
      for (const l of M.LINKS) if (l.x) { const [a, b] = between(l), top = l.lift === M.LAST;
        h += poly([[l.x[0], a], [l.x[1], a], [l.x[1], b], [l.x[0], b]].map(([x, y]) => [X(x), Y(y)]), top ? "later link" : "later"); }
      for (const m of V.marks || []) h += (m.outline ? poly(pair(m.outline).map(([x, y]) => [X(x), Y(y)]), "later") : "") + (m.label ? text(X(m.at[0]), Y(m.at[1]) + 5, m.label, "start", "lbl mute") : "");
      if (V.flow) h += `<path class="flow" d="M${f1(X(V.flow.from[0]))} ${f1(Y(V.flow.from[1]))}H${f1(X(V.flow.to_x))}m-9 -6l9 6l-9 6"/>` + text(X(V.flow.to_x) + 12, Y(V.flow.from[1]) + 5, V.flow.label, "start", "lbl mute");
      const yd = Y(lo(1)) + 38, J = WALLS[IDS[0]].joints;
      WALLS[IDS[0]].bays.forEach((bay, b) => { h += `<path class="dim" d="M${f1(X(J[b]) + 1)} ${f1(yd - 5)}v10m0 -5H${f1(X(J[b + 1]) - 1)}m0 -5v10"/>` + text(X((J[b] + J[b + 1]) / 2), yd + 20, (J[b + 1] - J[b]).toFixed(3) + " m", "middle", "lbl mute"); });
      if (north) h += `<image href="${north}" x="964" y="${f1((yd + 30) / 2 - 48)}" width="77" height="96"/>`;
      return `<svg viewBox="0 0 1050 ${f1(yd + 30)}" role="img" aria-label="Plan of the walls, split into bays. The first-poured bays and the bays that fill the gaps are in different colours.">${h}</svg>`;
    }

    // ---- 3D: walls drawn further apart than they are, so the ones behind can be seen ----
    const TH = -20 * Math.PI / 180, PH = 33 * Math.PI / 180, cT = Math.cos(TH), sT = Math.sin(TH), sP = Math.sin(PH), cP = Math.cos(PH);
    const K = 780 / (hi(0) - lo(0)), depth = (x, y) => x * sT + y * cT, raw = (x, y, z) => [(x * cT - y * sT) * K, -(depth(x, y) * sP + z * cP) * K];
    const high = LIFTS.reduce((a, l) => a + l.h, 0), zs = Math.max(1, 0.05 * (hi(0) - lo(0)) / high); // thin slabs are drawn thicker, or they vanish
    const Z = [0]; for (const l of LIFTS) Z.push(Z[Z.length - 1] + l.h * zs);
    const TOP = Z[Z.length - 1], ends = IDS.flatMap(w => WALLS[w].bays.flatMap((_, b) => footprint(w, b, true).flatMap(([x, y]) => [raw(x, y, 0), raw(x, y, TOP)])));
    const bx = [Math.min(...ends.map(p => p[0])) - 14, Math.min(...ends.map(p => p[1])) - 42, Math.max(...ends.map(p => p[0])) + 14, Math.max(...ends.map(p => p[1])) + 40];
    const P3 = (x, y, z) => { const p = raw(x, y, z); return [p[0] - bx[0], p[1] - bx[1]]; };
    const cells = [];
    for (const w of farFirst) WALLS[w].bays.forEach((_, b) => LIFTS.forEach((l, li) => {
      const fp = footprint(w, b, true), z0 = Z[li], z1 = Z[li + 1], cx = WALLS[w].curve_x;
      const sgn = Math.sign(fp.reduce((s, [x, y], i) => { const [u, v] = fp[(i + 1) % fp.length]; return s + x * v - u * y; }, 0));
      const sides = fp.map((p, i) => { const q = fp[(i + 1) % fp.length], dx = q[0] - p[0], dy = q[1] - p[1], nx = sgn * dy, ny = -sgn * dx;
        return { p, q, see: -(nx * sT + ny * cT), d: depth((p[0] + q[0]) / 2, (p[1] + q[1]) / 2), end: Math.abs(nx) > Math.abs(ny), curve: cx && [p[0], q[0]].every(x => x > cx[0] - 1e-6 && x < cx[1] + 1e-6) }; })
        .filter(e => e.see > 1e-3).sort((a, c) => c.d - a.d);
      const lid = poly(fp.map(([x, y]) => P3(x, y, z1)), "t");
      cells.push({ w, b, n: l.no, ghost: li === LIFTS.length - 1 ? lid : "",
        svg: sides.map(e => poly([P3(...e.p, z0), P3(...e.q, z0), P3(...e.q, z1), P3(...e.p, z1)], e.curve ? "s n" : e.end ? "e" : "s")).join("") + lid });
    }));

    // links are drawn as plain blocks, after the wall behind them and before the wall in front
    for (const l of M.LINKS) if (l.x) {
      const [a, b] = between(l, true), z0 = l.z[0] * zs, z1 = l.z[1] * zs, [x0, x1] = l.x;
      const svg = poly([P3(x1, a, z0), P3(x1, b, z0), P3(x1, b, z1), P3(x1, a, z1)], "e") + poly([P3(x0, b, z0), P3(x1, b, z0), P3(x1, b, z1), P3(x0, b, z1)], "s") + poly([P3(x0, a, z1), P3(x1, a, z1), P3(x1, b, z1), P3(x0, b, z1)], "t");
      const back = [...new Set(l.touches.map(t => t[0]))].sort((p, q) => mid(q) - mid(p))[0], at = cells.map(c => c.w === back || (c.link && c.back === back)).lastIndexOf(true);
      cells.splice(at + 1, 0, { w: l.id, b: 0, n: l.lift, link: l, back, ghost: "", svg });
    }

    const index = r => r.idx || (r.idx = Object.fromEntries(r.tasks.map(t => [t.id, t])));
    function stateOf(r, w, b, n, d) { // what is happening to one block during day d (0 = first day)
      if (M.LINK[w]) { const t = s => index(r)[`${w}-${s}`], day = Math.floor(t("P").start + 1e-6); return d >= day ? (d > day ? 4 : 3) : t("R").start < d + 1 ? 1 : t("F").start < d + 1 ? 2 : 0; }
      const slab = M.KIND === "slab", t = s => index(r)[`${w}-${n}${WALLS[w].bays[b].name}-${s}`], day = Math.floor(t("P").start + 1e-6);
      if (d >= day) return d > day ? 4 : 3;
      const set = t(n === FIRST ? "S" : "K").start < d + 1, bar = t(n === FIRST || slab ? "R" : "R1"), tied = bar.start < d + 1 && bar.end > bar.start;
      return slab ? (tied ? 1 : set ? 2 : 0) : set ? 2 : tied ? 1 : 0; // slabs get edge forms before steel, walls the other way round
    }
    function view(r, d) {
      let h = "";
      for (const c of cells) { const s = stateOf(r, c.w, c.b, c.n, d);
        if (c.link && !s) continue;
        h += `<g class="c${s}"><title>${nameOf(c.w)}${c.link ? "" : `, bay ${WALLS[c.w].bays[c.b].name}`}, ${M.WORDS.lift} ${c.n}: ${STATES[s].toLowerCase()}</title>${s ? c.svg : c.ghost}</g>`; }
      const near = farFirst[farFirst.length - 1];
      if (!joined(near)) WALLS[near].bays.forEach((bay, b) => { const fp = footprint(near, b, true), p = P3((WALLS[near].joints[b] + WALLS[near].joints[b + 1]) / 2, Math.min(...fp.map(q => q[1])), 0); h += text(p[0] - 4, p[1] + 28, bay.name, "middle", "bay"); });
      for (const c of cells) if (joined(c.w) && c.n === M.LAST) { const fp = footprint(c.w, c.b, true), J = WALLS[c.w].joints, ys = fp.map(q => q[1]), p = P3((J[c.b] + J[c.b + 1]) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, TOP); h += text(p[0], p[1] + 6, label(c.w, c.b), "middle", "bay tag"); }
      for (const w of farFirst) if (!joined(w)) { const p = P3(lo(0), mid(w) + spread[w], TOP); h += text(p[0] - 4, p[1] - 21, WALLS[w].name, "start"); }
      return `<svg viewBox="0 0 ${f1(bx[2] - bx[0])} ${f1(bx[3] - bx[1])}" role="img" aria-label="The walls on day ${d + 1}, coloured by what is happening in each bay and lift">${h}</svg>`;
    }
    function caption(r, d) {
      const list = a => a.length ? a.map(t => t.link ? nameOf(t.w) : `${nameOf(t.w)} ${WALLS[t.w].bays[t.b].name}, ${t.n > M.LAST && !M.job.continues_above ? `clear of ${M.WORDS.lift} ${M.LAST}` : LIFTS.length > 1 ? `${M.WORDS.lift} ${t.n}` : ""}`.replace(/, $/, "")).join("; ") : "nothing";
      const pours = r.tasks.filter(t => t.kind === "pour"), day = t => Math.floor(t.start + 1e-6);
      return { done: pours.filter(t => day(t) <= d).length, pour: list(pours.filter(t => day(t) === d)),
        climb: list(r.tasks.filter(t => (t.kind === "climb" || t.set) && t.start < d + 1 - 1e-6 && t.end > d + 1e-6)) };
    }

    // ---- how one bay climbs: four small sections through a wall ----
    function climb() {
      const W = 230, base = 250, L = 74, wall = 34, one = (i, body) => `<g transform="translate(${i * W + W / 2} 0)"><path class="mat" d="M-95 ${base}h190v16h-190z"/>${body}</g>`;
      const conc = (k, cls) => `<rect class="${cls || "conc"}" x="${-wall / 2}" y="${base - L * k}" width="${wall}" height="${L}"/>`;
      const bars = k => [-10, 0, 10].map(x => `<path class="bar1" d="M${x} ${base - L * (k - 1)}v${-L - 8}"/>`).join("") + [1, 2, 3, 4].map(j => `<path class="bar1" d="M-13 ${base - L * (k - 1) - j * 15}h26"/>`).join("");
      const cone = k => [-1, 1].map(s => `<path class="cone" d="M${s * wall / 2} ${base - L * k + 13}h${-s * 11}"/>`).join("");
      const form = (k, off) => [-1, 1].map(s => { const y = base - L * k, x = s * (wall / 2 + off);
        return `<rect class="panel" x="${f1(s > 0 ? x : x - 7)}" y="${y - 6}" width="7" height="${L + 14}"/><path class="strut" d="M${x + s * 7} ${y + 12}L${x + s * 38} ${y + L + 8}M${x + s * 7} ${y + L + 8}H${x + s * 46}${k > 1 ? `M${x + s * 7} ${y + L + 36}L${x + s * 38} ${y + L + 8}M${x + s * 4} ${y + L + 8}v28` : ""}"/>`; }).join("");
      const up = [-1, 1].map(s => `<path class="up" d="M${s * 84} ${base - 70}v-62m-6 9l6 -9l6 9"/>`).join("");
      return `<svg viewBox="0 84 ${W * 4} 186" role="img" aria-label="Four steps: pour a lift, let it cure, lift the forms onto the anchors just cast, then pour the next lift">`
        + one(0, conc(1, "wet") + cone(1) + form(1, 0)) + one(1, conc(1) + cone(1) + bars(2) + form(1, 0))
        + one(2, conc(1) + cone(1) + bars(2) + form(2, 13) + up) + one(3, conc(1) + conc(2, "wet") + cone(1) + cone(2) + form(2, 0)) + `</svg>`;
    }
    return { plan, view, caption, climb, stretched: zs > 1, STATES, footprint, area, stateOf };
  }

  const api = { create };
  if (typeof module !== "undefined") module.exports = api; else root.PourPictures = api;
})(typeof window !== "undefined" ? window : globalThis);
