// pourplan 3D viewer: the pours as solids you can turn, coloured by what is happening to each one. Plain WebGL, no libraries.
// model = { id: { g: group, t: [x,y,z, ...] three corners per triangle, e: [x,y,z, ...] two ends per edge } } in centimetres, z up, y away from you.
// PourViewer.create(canvas, model, { state: id => 0..5, colors: [css variable for states 1..5], modes: { name: { move: { group: metres }, ghost: [groups] } },
//   yaw, pitch, fill, onpick: (id or null, x, y) => {} }) returns { draw, mode, zoom, pick }, or null when the browser has no WebGL.
(function (root) {
  const VS = `attribute vec3 p;attribute vec3 n;uniform mat4 m;uniform vec3 o;uniform float z;uniform float f;varying float l;
    void main(){gl_Position=m*vec4(p+o,1.);gl_Position.z-=z;l=f>.5?1.:min(1.08,.62+.38*max(0.,dot(n,normalize(vec3(-.35,-.55,.8))))+.12*max(0.,n.z));}`;
  const FS = `precision mediump float;uniform vec4 c;varying float l;void main(){gl_FragColor=vec4(c.rgb*l,1.)*c.a;}`;

  // corner + face direction for every triangle corner, ready for the graphics card
  function lit(t) {
    const v = new Float32Array(t.length * 2);
    for (let k = 0; k < t.length; k += 9) {
      const a = [0, 3, 6].map(d => [t[k + d] / 100, t[k + d + 1] / 100, t[k + d + 2] / 100]), p = a[1].map((x, j) => x - a[0][j]), q = a[2].map((x, j) => x - a[0][j]);
      const n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], L = Math.hypot(...n) || 1;
      a.forEach((w, d) => v.set([...w, n[0] / L, n[1] / L, n[2] / L], k * 2 + d * 6));
    }
    return v;
  }
  const plain = e => { const v = new Float32Array(e.length * 2); for (let k = 0; k < e.length; k += 3) v.set([e[k] / 100, e[k + 1] / 100, e[k + 2] / 100], k * 2); return v; };
  function extent(model) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const i in model) model[i].t.forEach((x, k) => { lo[k % 3] = Math.min(lo[k % 3], x / 100); hi[k % 3] = Math.max(hi[k % 3], x / 100); });
    return { mid: lo.map((x, k) => (x + hi[k]) / 2), r: Math.hypot(...lo.map((x, k) => hi[k] - x)) / 2 };
  }

  function create(cv, model, opt) {
    const gl = cv.getContext("webgl", { antialias: true, preserveDrawingBuffer: true }); if (!gl) return null;
    const ids = Object.keys(model), { mid, r } = extent(model), modes = opt.modes || { whole: {} };
    let px = 0, py = 0, yaw = opt.yaw ?? -0.62, pitch = opt.pitch ?? 0.5, zoom = 1, mode = Object.keys(modes)[0], sel = null;
    const shader = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }, pg = gl.createProgram();
    gl.attachShader(pg, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(pg, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pg); gl.useProgram(pg);
    const u = Object.fromEntries([..."mocfz"].map(k => [k, gl.getUniformLocation(pg, k)])), ap = gl.getAttribLocation(pg, "p"), an = gl.getAttribLocation(pg, "n");
    const buffer = x => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, x, gl.STATIC_DRAW); return { b, n: x.length / 6 }; };
    const buf = Object.fromEntries(ids.map(i => [i, { t: buffer(lit(model[i].t)), e: buffer(plain(model[i].e)) }]));
    gl.enable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enableVertexAttribArray(ap); gl.enableVertexAttribArray(an);
    const paint = (i, what, c, a = 1) => { const x = buf[i][what]; gl.uniform4f(u.c, c[0], c[1], c[2], a); gl.uniform3f(u.o, 0, (modes[mode].move || {})[model[i].g] || 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, x.b); gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(an, 3, gl.FLOAT, false, 24, 12); gl.drawArrays(what === "t" ? gl.TRIANGLES : gl.LINES, 0, x.n); };
    const css = n => { const d = document.createElement("i"); d.style.color = `var(${n})`; document.body.append(d); const c = getComputedStyle(d).color.match(/[\d.]+/g).slice(0, 3).map(x => x / 255); d.remove(); return c; };
    const ghost = i => (modes[mode].ghost || []).includes(model[i].g);
    function camera() {
      const d = Math.min(root.devicePixelRatio || 1, 2), W = Math.round((cv.clientWidth || 1100) * d), H = Math.round((cv.clientHeight || 620) * d);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), far = Math.max(0, ...Object.values(modes[mode].move || {}));
      const S = (opt.fill || 1.1) / (r + far * 0.4) * zoom * Math.min(1, W / H / 1.2), X = S * H / W, D = 0.4 / (r + far);
      const M = [cy * X, sy * sp * S, sy * cp * D, 0, -sy * X, cy * sp * S, cy * cp * D, 0, 0, cp * S, -sp * D, 0, 0, 0, 0, 1];
      for (let k = 0; k < 3; k++) M[12 + k] = -(M[k] * mid[0] + M[4 + k] * mid[1] + M[8 + k] * mid[2]);
      M[12] += px; M[13] += py;
      gl.viewport(0, 0, W, H); gl.uniformMatrix4fv(u.m, false, new Float32Array(M)); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); return d;
    }
    function draw() {
      camera(); gl.enable(gl.BLEND);
      const col = [null, ...opt.colors.map(css)], line = css("--bg"), mute = css("--mute"), ink = css("--ink"), st = ids.map(i => [i, opt.state(i)]);
      for (const [i, s] of st) if (s && !ghost(i)) { gl.uniform1f(u.f, 0); gl.uniform1f(u.z, 0); paint(i, "t", col[s]); gl.uniform1f(u.f, 1); gl.uniform1f(u.z, i === sel ? 0.004 : 0.0012); paint(i, "e", i === sel ? ink : line, i === sel ? 1 : 0.75); }
      gl.uniform1f(u.f, 1); gl.uniform1f(u.z, 0); gl.depthMask(false);   // see-through and unbuilt pours are outlines only
      for (const [i, s] of st) if (!s || ghost(i)) paint(i, "e", s >= 1 && s <= 3 ? col[s] : mute, s ? (s <= 3 ? 0.9 : 0.4) : 0.13);
      gl.depthMask(true);
    }
    // which pour is under the pointer: draw each one in its own number, off screen, and read back one pixel
    let fb = null, tex, rb, size = "";
    function pick(x, y) {
      if (!fb) { fb = gl.createFramebuffer(); tex = gl.createTexture(); rb = gl.createRenderbuffer(); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      if (size !== cv.width + "x" + cv.height) { size = cv.width + "x" + cv.height;
        gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cv.width, cv.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, cv.width, cv.height); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
      const d = camera(), px = new Uint8Array(4); gl.disable(gl.BLEND); gl.uniform1f(u.f, 1); gl.uniform1f(u.z, 0);
      ids.forEach((i, k) => { if (opt.state(i) && !ghost(i)) paint(i, "t", [(k + 1) % 256 / 255, Math.floor((k + 1) / 256) / 255, 0]); });
      gl.readPixels(Math.floor(x * d), cv.height - 1 - Math.floor(y * d), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.enable(gl.BLEND);
      return ids[px[0] + px[1] * 256 - 1] ?? null;
    }
    const tell = (x, y) => { const i = x === null ? null : pick(x, y); if (i !== sel) { sel = i; draw(); } if (opt.onpick) opt.onpick(i, x, y); };
    const turn = (dx, dy) => { yaw += dx * 0.008; pitch = Math.max(-0.15, Math.min(1.45, pitch + dy * 0.006)); draw(); };
    const slide = (dx, dy) => { px += dx * 2 / (cv.clientWidth || 1); py -= dy * 2 / (cv.clientHeight || 1); draw(); };   // right button
    let last = null, moved = 0, wait = 0, right = false;
    cv.addEventListener("pointerdown", e => { last = [e.clientX, e.clientY]; moved = 0; right = e.button === 2; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", e => {
      if (last) { const dx = e.clientX - last[0], dy = e.clientY - last[1]; moved += Math.abs(dx) + Math.abs(dy); last = [e.clientX, e.clientY]; if (moved > 4 && sel) tell(null); return right ? slide(dx, dy) : turn(dx, dy); }
      if (e.pointerType === "mouse" && !wait) wait = requestAnimationFrame(() => { wait = 0; if (!last) tell(e.offsetX, e.offsetY); });
    });
    cv.addEventListener("pointerup", e => { last = null; if (moved < 5 && !e.button) tell(e.offsetX, e.offsetY); });
    cv.addEventListener("pointercancel", () => { last = null; });
    cv.addEventListener("pointerleave", e => { cancelAnimationFrame(wait); wait = 0; if (e.pointerType === "mouse") tell(null); });
    cv.addEventListener("keydown", e => { const k = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key]; if (k) { e.preventDefault(); turn(...k); } });
    cv.addEventListener("contextmenu", e => e.preventDefault()); cv.addEventListener("mousedown", e => { if (e.button === 1) e.preventDefault(); });
    root.addEventListener("resize", draw); root.addEventListener("beforeprint", draw); root.matchMedia("(prefers-color-scheme:dark)").addEventListener("change", draw);
    return { draw, pick, mode(m) { mode = m; sel = null; draw(); }, zoom(k) { const z = Math.max(0.6, Math.min(4, zoom * k)); px *= z / zoom; py *= z / zoom; zoom = z; draw(); } };
  }

  const api = { create, extent, lit };
  if (typeof module !== "undefined") module.exports = api; else root.PourViewer = api;
})(typeof window !== "undefined" ? window : globalThis);
