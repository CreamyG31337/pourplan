// pourplan engine: schedule and formwork quantities for concrete poured in bays: climbing-form walls, ordinary walls, slabs.
// Everything about a job comes in as one object (see docs/job-file.md). Runs in the browser and in node.
(function (root) {
  const EPS = 1e-7;
  const dep = d => (typeof d === "string" ? [d, 0] : d);

  function create(job) {
    const KIND = job.kind || "climbing", SLAB = KIND === "slab", CLIMBING = KIND === "climbing";
    const WORDS = Object.assign(SLAB ? { wall: "strip", walls: "strips", lift: "Layer" } : { wall: "wall", walls: "walls", lift: "Lift" }, job.words);
    const SHIFT = job.shift_hours || 10; // night shift starts 12 h after the day shift
    const FORM = Object.assign({ panel: 2.438, filler: 0.15, curved_brackets: 3 }, job.form);
    const LIFTS = job.lifts.map(l => ({ no: l.no, top: l.top, h: l.height }));
    const FIRST = LIFTS[0].no, LAST = LIFTS[LIFTS.length - 1].no;
    const IDS = job.walls.map(w => w.id), WALLS = {};
    for (const w of job.walls) {
      const tot = w.bay.reduce((a, b) => a + b.area, 0);
      WALLS[w.id] = Object.assign({}, w, { follows: w.follows || [],
        bays: w.bay.map((b, i) => Object.assign({}, b, { share: b.area / tot, len: w.joints[i + 1] - w.joints[i] })) });
    }
    // links: pours that join walls (cross-walls, beams, slabs between walls), made after the walls they touch
    const LINKS = (job.links || []).map(l => Object.assign({ after: [] }, l)), LINK = Object.fromEntries(LINKS.map(l => [l.id, l]));
    const LEN = w => WALLS[w].joints[WALLS[w].joints.length - 1] - WALLS[w].joints[0];
    const follower = w => WALLS[w].follows.length > 0;
    const leads = new Set(IDS.flatMap(w => WALLS[w].follows));
    // Strips that touch are neighbours too. phase 0 pours first when bays alternate; touching strips are offset, like a checkerboard.
    const touching = w => IDS.filter(o => (WALLS[w].touches || []).includes(o) || (WALLS[o].touches || []).includes(w));
    const row = {};
    for (const w of IDS) if (row[w] == null) { row[w] = 0; for (const q = [w]; q.length;) { const x = q.shift(); for (const o of touching(x)) if (row[o] == null) { row[o] = row[x] + 1; q.push(o); } } }
    const phase = (w, b) => (b + row[w]) % 2;
    const overlap = (w, b, o) => { const a = WALLS[w].joints, c = WALLS[o].joints;
      return WALLS[o].bays.map((_, i) => i).filter(i => c[i] < a[b + 1] - 1e-6 && c[i + 1] > a[b] + 1e-6); };
    const near = (w, b) => [...[b - 1, b + 1].filter(x => x >= 0 && x < WALLS[w].bays.length).map(x => [w, x]), ...touching(w).flatMap(o => overlap(w, b, o).map(x => [o, x]))];
    const pourHeight = (w, n, b) => LIFTS.find(l => l.no === n).h + (n === FIRST ? WALLS[w].bays[b].extra_first || 0 : 0);

    // ---- quantities ----
    function bayQty(b, p) {
      const q = { std: 0, closures: 0, fillers: 0, closureW: [], edge: 0, curved: b.curved || 0, brackets: 0, units: 0,
        boxouts: b.boxouts || 0, ends: (b.ends || []).length, stops: 0 };
      for (const len of [...(b.runs || []), ...(p.formOptional ? b.optional_runs || [] : [])]) {
        q.edge += len; if (SLAB) continue;
        const n = Math.floor(len / FORM.panel + 1e-9), rem = len - n * FORM.panel, c = rem > FORM.filler ? 1 : 0;
        q.std += n; q.closures += c; if (c) q.closureW.push(rem); else if (rem > 0.02) q.fillers++;
        q.brackets += Math.ceil(len / p.bracketSpacing - 1e-9);
        q.units += Math.ceil((n + c) / p.gang);
      }
      q.brackets += q.curved * FORM.curved_brackets; q.units += q.curved;
      return q;
    }
    const KEYS = ["std", "closures", "fillers", "curved", "brackets", "units", "boxouts", "ends", "edge"];
    const sumQ = qs => qs.reduce((a, q) => { for (const k of KEYS) a[k] += q[k]; a.closureW = a.closureW.concat(q.closureW); return a; },
      Object.assign({ closureW: [] }, Object.fromEntries(KEYS.map(k => [k, 0]))));
    // bays that carry their own forms: all of them, or the k largest (sets then move bay to bay)
    const setBays = (w, p) => WALLS[w].bays.map(b => bayQty(b, p)).sort((a, b) => b.brackets - a.brackets).slice(0, p.setsPerWall);
    function quantities(p) {
      const per = {}; for (const w of IDS) per[w] = sumQ(setBays(w, p));
      const tot = sumQ(Object.values(per));
      const full = IDS.reduce((a, w) => a + sumQ(WALLS[w].bays.map(b => bayQty(b, p))).brackets, 0);
      const br = f => IDS.filter(f).reduce((a, w) => a + per[w].brackets, 0);
      return { per, tot, starters: p.shareStarters ? Math.max(br(w => !follower(w)), br(follower)) : tot.brackets,
        cones: Math.ceil(tot.brackets * 2 * 1.05), anchors: full * LIFTS.length, area: tot.edge * Math.max(...LIFTS.map(l => l.h)),
        volume: IDS.reduce((a, w) => a + WALLS[w].volume_m3.reduce((x, y) => x + y, 0), 0) + LINKS.reduce((a, l) => a + l.volume_m3, 0), starterAnchors: full * 2, fullBrackets: full,
        stopEnds: IDS.reduce((a, w) => a + WALLS[w].bays.reduce((x, _, b) => x + near(w, b).length, 0), 0) / 2 };
    }

    // ---- clock: time is in calendar days, 7-day weeks ----
    const DAYS_ONLY = [[0, SHIFT / 24]], BOTH = [[0, SHIFT / 24], [0.5, 0.5 + SHIFT / 24]];
    function nextWork(t, win) { // first working moment at or after t
      const d = Math.floor(t + EPS), f = t - d;
      for (const [a, b] of win) if (f < b - EPS) return d + Math.max(a, f);
      return d + 1 + win[0][0];
    }
    function addWork(t, hours, win) { // end of a job that stops between shifts
      let left = hours / 24;
      for (;;) {
        t = nextWork(t, win);
        const d = Math.floor(t + EPS), f = t - d, w = win.find(([a, b]) => f >= a - EPS && f < b - EPS), room = w[1] - f;
        if (left <= room + EPS) return t + left;
        left -= room; t += room;
      }
    }
    // Work tasks have `hrs`; waiting tasks (cure, strip) have `wait` in calendar days.
    function place(t, s, nights, ot) {
      if (t.hrs == null) return [s, s + t.wait];
      const win = nights === "all" || (nights === "pour" && t.kind === "pour") ? BOTH : DAYS_ONLY;
      s = nextWork(s, win);
      if (t.kind !== "pour") return [s, addWork(s, t.hrs, win)];
      const day = Math.floor(s + EPS);
      if (win === DAYS_ONLY && s - day > EPS && s - day + t.hrs / 24 > (SHIFT + ot) / 24 + EPS)
        s = day + 1; // a pour never stops part-way: no night crew means it finishes in its shift, plus any overtime
      return [s, s + t.hrs / 24];
    }

    // ---- scheduler: crews and crane are pools; deps are "id" or ["id", waiting days] ----
    const onForms = t => t.kind === "form" || t.kind === "pour" || (t.kind === "rebar" && t.n > FIRST);
    const lifted = t => t.kind === "climb" && t.n > FIRST;
    function schedule(proto, pools, p, rule) {
      const tasks = proto.map(t => Object.assign({}, t));
      const free = {}; for (const k in pools) free[k] = Array(pools[k]).fill(0);
      const byId = {}, next = {}, placed = {};
      for (const t of tasks) { byId[t.id] = t; next[t.id] = []; }
      for (const t of tasks) { t.open = t.deps.length; for (const d of t.deps) {
        if (!next[dep(d)[0]]) throw new Error(`${t.id} waits for ${dep(d)[0]}, which doesn't exist`);
        next[dep(d)[0]].push(t); } }
      let ready = tasks.filter(t => !t.open), count = 0;
      const cell = (w, b) => placed[w + "/" + b] || (placed[w + "/" + b] = []);
      while (ready.length) {
        let min = Infinity;
        for (const t of ready) {
          let s = 0;
          for (const d of t.deps) { const [i, lag] = dep(d); s = Math.max(s, byId[i].end + lag); }
          t.slot = -1;
          if (t.res) { const a = free[t.res]; t.slot = a.indexOf(Math.min(...a)); s = Math.max(s, a[t.slot]); }
          let r = place(t, s, p.nights, p.overtime);
          const climb = CLIMBING && lifted(t); // nobody works on the units beside one being lifted
          if (CLIMBING && (climb || onForms(t))) for (let again = true; again;) {
            again = false;
            for (const b of [t.b - 1, t.b + 1]) for (const o of cell(t.w, b))
              if ((climb ? onForms(o) : lifted(o)) && o.start < r[1] - EPS && o.end > r[0] + EPS) { r = place(t, o.end, p.nights, p.overtime); again = true; }
          }
          t.start = r[0]; t.end = r[1]; min = Math.min(min, t.start);
        }
        let best = null;
        for (const t of ready) if (t.start <= min + rule.look + EPS) {
          const k = rule.key(t);
          if (!best || k > best.k + EPS || (Math.abs(k - best.k) <= EPS && t.start < best.t.start - EPS)) best = { t, k };
        }
        const t = best.t;
        if (t.res) free[t.res][t.slot] = t.end;
        cell(t.w, t.b).push(t); count++;
        ready = ready.filter(x => x !== t);
        for (const n of next[t.id]) if (!--n.open) ready.push(n);
      }
      if (count !== tasks.length) throw new Error("the rules wait on each other in a circle");
      return tasks;
    }
    function tails(tasks) { // longest chain of work still to come after each task
      const next = {}, memo = {};
      for (const t of tasks) for (const d of t.deps) { const [i, lag] = dep(d); (next[i] = next[i] || []).push([t, lag]); }
      const go = t => memo[t.id] != null ? memo[t.id] : (memo[t.id] = (t.hrs == null ? t.wait : t.hrs / SHIFT)
        + Math.max(0, ...(next[t.id] || []).map(([n, lag]) => lag + go(n))));
      for (const t of tasks) t.tail = go(t);
    }
    // No single dispatch rule is best everywhere, so each plan is the best of these.
    const RULES = [], idx = Object.fromEntries(IDS.map((w, i) => [w, i])), F = Object.fromEntries(IDS.map(w => [w, follower(w) ? 1 : 0]));
    LINKS.forEach((l, i) => { idx[l.id] = IDS.length + i; F[l.id] = 1; });
    for (const look of [0, 0.05, 0.15, 0.4]) RULES.push(
      { look, key: t => t.tail }, { look, key: t => t.tail + 3 * F[t.w] },
      { look, key: t => -idx[t.w] - t.start * 1e-3 }, { look, key: t => F[t.w] - t.start * 1e-3 });

    // which of two neighbours pours first: compare these left to right
    const rank = (w, b, name) => [name === "prog" ? 0 : name === "alt" ? phase(w, b) : 1 - phase(w, b), idx[w], b];
    const before = (x, y) => { const i = x.findIndex((v, k) => v !== y[k]); return i >= 0 && x[i] < y[i]; };
    const orderFor = (w, name) => WALLS[w].bays.map((_, b) => b).sort((x, y) => before(rank(w, x, name), rank(w, y, name)) ? -1 : 1);

    function buildTasks(p) {
      const T = [], add = t => (T.push(Object.assign({ deps: [] }, t)), t.id);
      const pickHrs = units => (units * p.pickMin) / 60 * SHIFT / p.craneHrs;
      const quarter = d => Math.max(0.25, Math.ceil(d * 4) / 4) * SHIFT;
      const order = {}, items = {};
      for (const w of IDS) { order[w] = p.orders ? p.orders[w] : orderFor(w, p.bayOrder);
        items[w] = LIFTS.flatMap((l, li) => order[w].map(b => [li, b])); }
      const id = (w, n, b, s) => `${w}-${n}${WALLS[w].bays[b].name}-${s}`;
      const rebar = (w, li, b) => { const W = WALLS[w], by = (W.rebar_by_bay || {})[LIFTS[li].no];
        return by ? by[b] : (li < W.rebar_t.length ? W.rebar_t[li] : W.rebar_t[W.rebar_t.length - 1] * p.missingRebarFactor) * W.bays[b].share; };
      // bays of wall o alongside bay b of wall w
      const beside = (w, b, o) => p.zoneLag ? overlap(w, b, o) : WALLS[o].bays.map((_, i) => i);
      const first = (w, b, o, x) => o === w ? order[w].indexOf(x) < order[w].indexOf(b) : before(rank(o, x, p.bayOrder), rank(w, b, p.bayOrder));

      for (const w of IDS) {
        const W = WALLS[w], nb = W.bays.length, k = Math.min(nb, p.setsPerWall);
        items[w].forEach(([li, b], i) => {
          const n = LIFTS[li].no, bay = W.bays[b], q = bayQty(bay, p), tag = `${w}-${n}${bay.name}`, R = rebar(w, li, b) / p.rebarRate * SHIFT;
          const at = { w, n, b }, up = li + 1 < LIFTS.length ? LIFTS[li + 1].no : LAST + 1;
          // a following wall forms a lift only once the walls it follows stand one lift higher alongside
          const gate = W.follows.flatMap(o => beside(w, b, o).map(z => id(o, up, z, up <= LAST && p.strict ? "P" : "K")));
          const setFree = i >= k ? [id(w, LIFTS[items[w][i - k][0]].no, items[w][i - k][1], "X")] : [];
          let formDone;
          if (SLAB) { // edge forms, then steel; no crane and nothing to climb
            const set = add({ ...at, id: `${tag}-${li ? "K" : "S"}`, kind: "form", set: true, res: "forms", hrs: quarter(q.edge / p.edgeRate),
              deps: [...(li ? [id(w, LIFTS[li - 1].no, b, "C")] : []), ...setFree] });
            formDone = add({ ...at, id: `${tag}-R`, kind: "rebar", res: "rebar", hrs: R, deps: [set] });
          } else if (li === 0) {
            add({ ...at, id: `${tag}-R`, kind: "rebar", res: "rebar", hrs: R, deps: W.follows.flatMap(o => beside(w, b, o).map(z => id(o, n, z, "S"))) });
            add({ ...at, id: `${tag}-S`, kind: "climb", res: "crane", hrs: pickHrs(q.units) * 1.5, deps: [`${tag}-R`, ...gate, ...setFree] });
            formDone = add({ ...at, id: `${tag}-A`, kind: "form", res: "forms", hrs: quarter(p.firstSetDays * bay.len / LEN(w) * 2), deps: [`${tag}-S`] });
          } else {
            const pre = R * p.pretie, below = LIFTS[li - 1].no;
            add({ ...at, id: `${tag}-R1`, kind: "rebar", res: "rebar", hrs: pre, deps: [id(w, below, b, "P")] });
            let after = add({ ...at, id: `${tag}-K`, kind: "climb", res: "crane", hrs: pickHrs(q.units), deps: [id(w, below, b, "C"), ...gate, ...setFree] });
            if (CLIMBING && li === 2) after = add({ ...at, id: `${tag}-SP`, kind: "form", res: "forms", hrs: quarter(p.suspDays * q.units / 6), deps: [after] }); // hanging platforms, third section
            formDone = add({ ...at, id: `${tag}-R2`, kind: "rebar", res: "rebar", hrs: R - pre, deps: [after, `${tag}-R1`] });
          }
          // stop-ends only on joints whose neighbour is not poured yet
          const all = near(w, b), poured = all.filter(([o, x]) => first(w, b, o, x));
          const stops = all.length - poured.length, vol = W.volume_m3[li] * bay.share;
          add({ ...at, id: `${tag}-Q`, kind: "form", res: "forms", hrs: (p.closeDays + stops * p.stopDays) * SHIFT, deps: [formDone], stops });
          add({ ...at, id: `${tag}-P`, kind: "pour", res: "pour", hrs: p.pourSetup + Math.max(vol / p.pourRate, SLAB ? 0 : pourHeight(w, n, b) / p.riseRate),
            deps: [`${tag}-Q`, ...(li ? [[id(w, LIFTS[li - 1].no, b, "P"), p.liftGap]] : []), ...poured.map(([o, x]) => [id(o, n, x, "P"), p.adjGap])], vol });
          add({ ...at, id: `${tag}-C`, kind: "cure", wait: p.cureDays, deps: [`${tag}-P`] });
          add({ ...at, id: `${tag}-X`, kind: "strip", wait: 0, deps: [[`${tag}-P`, k < nb ? p.stripDays : p.cureDays]] });
        });
        if (leads.has(w)) for (const b of order[w]) // climb clear, so the following wall's last lift stays one behind
          add({ id: id(w, LAST + 1, b, "K"), w, n: LAST + 1, b, kind: "climb", res: "crane", hrs: pickHrs(bayQty(W.bays[b], p).units), deps: [id(w, LAST, b, "C")] });
      }
      // a link is formed once the wall forms it touches have moved on, and poured after the same waiting time as a neighbour bay
      const have = new Set(T.map(t => t.id));
      for (const l of LINKS) {
        const at = { w: l.id, n: l.lift, b: 0, link: true }, on = l.touches.map(([w, b]) => [w, WALLS[w].bays.findIndex(x => x.name === b)]);
        const moved = ([w, b]) => { const up = id(w, l.lift + 1, b, "K"); return have.has(up) ? up : id(w, l.lift, b, "X"); };
        add({ ...at, id: `${l.id}-F`, kind: "form", set: true, res: "forms", hrs: l.form_days * SHIFT, deps: [...on.map(moved), ...l.after.map(o => `${o}-P`)] });
        add({ ...at, id: `${l.id}-R`, kind: "rebar", res: "rebar", hrs: l.rebar_t / p.rebarRate * SHIFT, deps: [`${l.id}-F`] });
        add({ ...at, id: `${l.id}-P`, kind: "pour", res: "pour", hrs: p.pourSetup + Math.max(l.volume_m3 / p.pourRate, l.height / p.riseRate), vol: l.volume_m3,
          deps: [`${l.id}-R`, ...on.map(([w, b]) => [id(w, l.lift, b, "P"), p.adjGap]), ...l.after.map(o => [`${o}-P`, p.adjGap])] });
        add({ ...at, id: `${l.id}-C`, kind: "cure", wait: p.cureDays, deps: [`${l.id}-P`] });
      }
      return T;
    }

    const lastPour = (T, f) => Math.max(...T.filter(t => t.kind === "pour" && f(t)).map(t => t.end));
    const cache = new Map();
    function plan(p, rules) {
      const key = rules ? null : JSON.stringify(p);
      if (key && cache.has(key)) return cache.get(key);
      const proto = buildTasks(p); tails(proto);
      let best = null;
      for (const rule of rules || RULES) {
        const T = schedule(proto, { crane: p.cranes, rebar: p.rebarCrews, forms: p.formCrews, pour: p.pourCrews }, p, rule), finish = lastPour(T, () => true);
        if (!best || finish < best.finish - EPS) best = { tasks: T, finish };
      }
      const T = best.tasks; for (const t of T) t.dur = t.end - t.start;
      const pours = T.filter(t => t.kind === "pour"), perDay = {};
      for (const t of pours) { const d = Math.floor(t.start + EPS); perDay[d] = (perDay[d] || 0) + 1; }
      const r = { tasks: T, finish: best.finish, wallFinish: lastPour(T, t => !t.link), outFinish: leads.size ? lastPour(T, t => leads.has(t.w)) : best.finish, pours: pours.length,
        craneDays: T.filter(t => t.res === "crane").reduce((a, t) => a + t.hrs / SHIFT, 0), longestPour: Math.max(...pours.map(t => t.hrs)),
        late: pours.map(t => (t.end - Math.floor(t.start + EPS)) * 24 - SHIFT).filter(h => h > 0.01), doubleDays: Object.values(perDay).filter(x => x > 1).length };
      if (key) { if (cache.size > 400) cache.clear(); cache.set(key, r); }
      return r;
    }

    // Every rule a finished schedule must obey, checked without using the scheduler. Returns a list of problems.
    function audit(p, r) {
      const E = 1e-5, by = Object.fromEntries(r.tasks.map(t => [t.id, t])), bad = [];
      for (const t of r.tasks) {
        for (const d of t.deps) { const [i, lag] = dep(d); if (t.start < by[i].end + lag - E) bad.push(`${t.id} starts before ${i} allows`); }
        if (t.kind !== "pour") continue;
        if (Math.abs((t.end - t.start) * 24 - t.hrs) > 0.01) bad.push(`${t.id} stops part-way`);
        const h = (t.start - Math.floor(t.start + EPS)) * 24;
        if (p.nights === "none" && h > E && h + t.hrs > SHIFT + p.overtime + 0.001) bad.push(`${t.id} runs past the allowed overtime`);
      }
      const cap = { crane: p.cranes, rebar: p.rebarCrews, forms: p.formCrews, pour: p.pourCrews };
      for (const k in cap) { const T = r.tasks.filter(t => t.res === k && t.end > t.start + E);
        for (const t of T) if (T.filter(o => o.start <= t.start + E && o.end > t.start + E).length > cap[k]) bad.push(`too many ${k} jobs at ${t.id}`); }
      if (CLIMBING) for (const c of r.tasks.filter(lifted)) for (const o of r.tasks)
        if (o.w === c.w && Math.abs(o.b - c.b) === 1 && onForms(o) && o.end > o.start + E && o.start < c.end - E && o.end > c.start + E) bad.push(`${o.id} works beside ${c.id}`);
      for (const w of IDS) for (const l of LIFTS) for (let b = 0; b < WALLS[w].bays.length; b++) for (const [o, i] of near(w, b)) {
        const [x, y] = [[w, b], [o, i]].map(([v, j]) => by[`${v}-${l.no}${WALLS[v].bays[j].name}-P`]).sort((a, c) => a.start - c.start);
        if (y.start < x.end + p.adjGap - E) bad.push(`${y.id} is poured too soon after ${x.id}`); }
      for (const w of IDS) for (const bay of WALLS[w].bays) for (let i = 1; i < LIFTS.length; i++) {
        const [x, y] = [i - 1, i].map(k => by[`${w}-${LIFTS[k].no}${bay.name}-P`]);
        if (y.start < x.end + p.liftGap - E) bad.push(`${y.id} is poured too soon on ${x.id}`); }
      for (const l of LINKS) for (const [w, b] of l.touches) if (by[`${l.id}-P`].start < by[`${w}-${l.lift}${b}-P`].end + p.adjGap - E) bad.push(`${l.id} is poured too soon against ${w} ${b}`);
      return bad;
    }

    const DEFAULTS = Object.assign({
      setsPerWall: Math.max(...IDS.map(w => WALLS[w].bays.length)), bayOrder: "alt", adjGap: 7, stopDays: 0.5, zoneLag: true, strict: false,
      bracketSpacing: 1.219, gang: 2, pickMin: 35, craneHrs: 6, cranes: 1, cureDays: 1.5, pretie: 0.5, rebarRate: 5, rebarCrews: 3, formCrews: 3,
      firstSetDays: 2, closeDays: 0.5, suspDays: 0.5, riseRate: 0.55, pourRate: 35, pourSetup: 1, pourCrews: 1, overtime: 0, nights: "none",
      stripDays: 1, missingRebarFactor: 1, shareStarters: true, edgeRate: 30, liftGap: 0, formOptional: false },
      SLAB ? { pourSetup: 4, adjGap: 3, cureDays: 1 } : {}, job.defaults);
    return { job, KIND, WORDS, phase, touching, FORM, LIFTS, FIRST, LAST, LINKS, LINK, IDS, WALLS, SHIFT, RULES, DEFAULTS, CJ: WALLS[IDS[0]].joints, BAYS: WALLS[IDS[0]].bays.map(b => b.name),
      bayQty, pourHeight, plan, quantities, audit };
  }

  const api = { create };
  if (typeof module !== "undefined") module.exports = api; else root.PourPlan = api;
})(typeof window !== "undefined" ? window : globalThis);
