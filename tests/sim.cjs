/* A small G-code runner for the tests, written apart from the plugin's own reader so that
   the two can check each other. run(text) follows a program the way grbl would and returns
   closely spaced points along every move. Positions are in mm; NaN = not known yet. */
'use strict';

const STEP = 0.1; // mm between sample points: never more than 0.05 mm from one, below the 0.07 mm the checks allow

function clean(raw) {
  let out = '', depth = 0;
  for (const c of raw) {
    if (depth === 0 && c === ';') break;
    if (c === '(') { depth++; continue; }
    if (c === ')') { depth = Math.max(0, depth - 1); continue; }
    if (depth === 0) out += c;
  }
  return out.toUpperCase().replace(/\s+/g, '');
}

function run(text) {
  const m = { scale: 1, abs: true, plane: 17, motion: null, feed: null, spindle: 0, s: null, tool: 0, flood: false, mist: false, len: null, wcs: null, ret: 98, cyc: null, hole: null,
    pos: [NaN, NaN, NaN], lineNo: 0 };
  const points = [];   // { x, y, z, rapid, feed (mm/min), spindle, s, tool, line, vertical, move }
  const errors = [];
  const lines = [];    // every non-empty program line, in order
  const events = [];   // { line, text, kind } for M-codes and machine moves
  let moveId = 0;
  const num = (v) => typeof v === 'number' && isFinite(v);

  function sample(p0, p1, rapid, path) {
    // path.at(t) gives the point at t in 0..1; path.length is measured along the straight or the arc
    const at = path.at;
    moveId++;
    const vertical = num(p0[0]) && num(p0[1]) && Math.abs(p0[0] - p1[0]) < 1e-9 && Math.abs(p0[1] - p1[1]) < 1e-9;
    const known = num(p0[0]) && num(p0[1]) && num(p1[0]) && num(p1[1]);
    const up = num(p0[2]) && num(p1[2]) ? p1[2] >= p0[2] : false;
    const base = { rapid, feed: rapid ? null : m.feed * m.scale, spindle: m.spindle, s: m.s, tool: m.tool, flood: m.flood, mist: m.mist, len: m.len, wcs: m.wcs, hole: m.hole, line: m.lineNo, vertical, up, move: moveId, z0: p0[2], z1: p1[2] };
    if (!known) { points.push(Object.assign({ x: p1[0], y: p1[1], z: p1[2], fromUnknown: true }, base)); return; }
    if (path.length < 1e-9) return;   // a move to where the tool already is
    const n = Math.max(1, Math.ceil(path.length / STEP));
    for (let i = 0; i <= n; i++) {
      const q = at(i / n);
      points.push(Object.assign({ x: q[0], y: q[1], z: q[2] }, base));
    }
  }
  function lerpZ(z0, z1, t) { return t <= 0 ? z0 : t >= 1 ? z1 : (num(z0) && num(z1) ? z0 + (z1 - z0) * t : NaN); }

  const all = String(text).split('\n');
  for (let i = 0; i < all.length; i++) {
    m.lineNo = i + 1;
    const code = clean(all[i].replace(/\r$/, ''));
    if (!code || code[0] === '%') continue;
    lines.push(code);
    if (code[0] === '$') { if (code.startsWith('$H')) m.pos = [NaN, NaN, NaN]; continue; }
    const found = [...code.matchAll(/([A-Z])([+-]?(?:\d+\.?\d*|\.\d+))/g)];
    const words = found.map((w) => [w[1], parseFloat(w[2])]);
    if (found.reduce((n, w) => n + w[0].length, 0) !== code.length) { errors.push('line ' + m.lineNo + ': cannot read ' + code); continue; }
    const v = {};
    let g53 = false, home = false, dwell = false, motionWord = null, end = false;
    for (const [l, x] of words) {
      if (l === 'G') {
        const k = Math.round(x * 10);
        if (k === 0 || k === 10 || k === 20 || k === 30) motionWord = k / 10;
        else if (k === 40) dwell = true;
        else if (k === 170 || k === 180 || k === 190) m.plane = k / 10;
        else if (k === 200) m.scale = 25.4;
        else if (k === 210) m.scale = 1;
        else if (k === 280 || k === 300) home = true;
        else if (k === 530) g53 = true;
        else if (k === 900) m.abs = true;
        else if (k === 910) m.abs = false;
        else if (k === 800) m.motion = null;
        else if ([730, 810, 820, 830, 850, 890].includes(k)) motionWord = k / 10;
        else if (k === 980 || k === 990) m.ret = x;
        else if (k >= 540 && k <= 590) m.wcs = x;
        else if (k === 490) m.len = null;
        else if (k === 430) m.len = 'H' + (words.find((w) => w[0] === 'H') || [])[1];
        else if ([940, 400, 911, 610, 640].includes(k)) { /* nothing to follow */ }
        else errors.push('line ' + m.lineNo + ': G' + x + ' is not known to the test runner');
      } else if (l === 'M') {
        if (x === 3 || x === 4) { m.spindle = x; events.push({ line: m.lineNo, kind: 'spindle-on', text: code, pos: m.pos.slice(), at: points.length }); }
        else if (x === 5) { m.spindle = 0; events.push({ line: m.lineNo, kind: 'spindle-off', text: code }); }
        else if (x === 6) { events.push({ line: m.lineNo, kind: 'toolchange', text: code }); m.pos = [NaN, NaN, NaN]; m.cyc = null; m.toolChange = true; }
        else if (x === 7) m.mist = true;
        else if (x === 8) m.flood = true;
        else if (x === 9) m.flood = m.mist = false;
        else if (x === 2 || x === 30) end = true;
        else events.push({ line: m.lineNo, kind: 'm' + x, text: code });
      } else v[l] = x;
    }
    if ('T' in v) m.tool = v.T;
    if ('F' in v) m.feed = v.F;
    if ('S' in v) m.s = v.S;
    if (motionWord !== null) { if (motionWord !== m.motion) m.cyc = null; m.motion = motionWord; }
    const hasAxis = 'X' in v || 'Y' in v || 'Z' in v;
    if (g53 || home) {
      if (g53 && !(m.motion === 0 || m.motion === 1)) errors.push('line ' + m.lineNo + ': G53 without G0 or G1 active');
      events.push({ line: m.lineNo, kind: g53 ? 'g53' : 'home', text: code, abs: m.abs });
      ['X', 'Y', 'Z'].forEach((a, k) => { if (a in v || (home && !hasAxis)) m.pos[k] = NaN; });
    } else if (dwell) {
      events.push({ line: m.lineNo, kind: 'dwell', text: code, pos: m.pos.slice(), spindle: m.spindle, at: points.length });
    } else if (hasAxis || ((m.motion === 2 || m.motion === 3) && ('I' in v || 'J' in v || 'K' in v || 'R' in v))) {
      if (m.motion === null) { errors.push('line ' + m.lineNo + ': a move with no motion mode'); continue; }
      if (m.motion > 70) {
        // a drilling cycle, as the controller works it off: across, down to R, drill, back up
        const c = m.cyc || (m.cyc = { z0: m.pos[2] }), u = m.scale;
        for (const [l, f] of [['Z', u], ['R', u], ['Q', u], ['P', 1]]) if (l in v) c[l] = v[l] * f;
        const x = 'X' in v ? v.X * u : m.pos[0], y = 'Y' in v ? v.Y * u : m.pos[1];
        if (!m.abs || m.plane !== 17 || ![x, y, c.z0, c.Z, c.R].every(num) || !(m.feed > 0)) { errors.push('line ' + m.lineNo + ': bad drilling cycle'); continue; }
        m.hole = [x, y];
        const line = (rapid, to) => { const from = m.pos.slice(); sample(from, to, rapid, { at: (t) => from.map((q, i) => (t >= 1 ? to[i] : q + (to[i] - q) * t)), length: Math.hypot(...from.map((q, i) => (num(q) ? to[i] - q : 0))) }); m.pos = to; };
        if (m.pos[2] < c.R) line(true, [m.pos[0], m.pos[1], c.R]);
        line(true, [x, y, m.pos[2]]); line(true, [x, y, c.R]);
        if (m.motion === 73 || m.motion === 83) {
          const back = Math.min(0.5, c.Q / 2);
          for (let at = c.R; at > c.Z + 1e-9;) {
            if (at < c.R && m.motion === 83) line(true, [x, y, at + back]);
            at = Math.max(c.Z, at - c.Q); line(false, [x, y, at]);
            if (at > c.Z + 1e-9) line(true, [x, y, m.motion === 83 ? c.R : at + back]);
          }
        } else line(false, [x, y, c.Z]);
        if ((m.motion === 82 || m.motion === 89) && c.P) events.push({ line: m.lineNo, kind: 'dwell', text: 'G4P' + c.P, pos: m.pos.slice(), spindle: m.spindle, at: points.length });
        if (m.motion === 85 || m.motion === 89) line(false, [x, y, c.R]);
        line(true, [x, y, m.ret === 98 ? Math.max(c.z0, c.R) : c.R]);
        m.hole = null;
        if (end) { events.push({ line: m.lineNo, kind: 'end', text: code }); break; }
        continue;
      }
      const p0 = m.pos.slice(), p1 = m.pos.slice();
      ['X', 'Y', 'Z'].forEach((a, k) => { if (a in v) p1[k] = m.abs ? v[a] * m.scale : p0[k] + v[a] * m.scale; });
      if (m.motion >= 1 && !(m.feed > 0)) errors.push('line ' + m.lineNo + ': a feed move with no feed rate');
      if (m.motion <= 1) {
        const d = Math.hypot(...[0, 1, 2].map((k) => (num(p0[k]) && num(p1[k]) ? p1[k] - p0[k] : 0)));
        const at = (t) => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, lerpZ(p0[2], p1[2], t)];
        sample(p0, p1, m.motion === 0, { at, length: d });
      } else {
        const [a0, a1, lin] = m.plane === 17 ? [0, 1, 2] : m.plane === 18 ? [2, 0, 1] : [1, 2, 0];
        const cw = m.motion === 2;
        const off = [('I' in v ? v.I : 0) * m.scale, ('J' in v ? v.J : 0) * m.scale, ('K' in v ? v.K : 0) * m.scale];
        if (!num(p0[a0]) || !num(p0[a1])) { errors.push('line ' + m.lineNo + ': arc from an unknown position'); m.pos = p1; continue; }
        const dx = p1[a0] - p0[a0], dy = p1[a1] - p0[a1];
        let o0, o1;
        if ('R' in v) {
          let r = v.R * m.scale;
          let h2 = 4 * r * r - dx * dx - dy * dy;
          if (h2 < 0) { errors.push('line ' + m.lineNo + ': arc radius error'); h2 = 0; }
          let h = -Math.sqrt(h2) / Math.hypot(dx, dy);
          if (!cw) h = -h;
          if (r < 0) h = -h;
          o0 = 0.5 * (dx - dy * h); o1 = 0.5 * (dy + dx * h);
        } else { o0 = off[a0]; o1 = off[a1]; }
        const c0 = p0[a0] + o0, c1 = p0[a1] + o1;
        const r0 = Math.hypot(o0, o1), r1 = Math.hypot(p1[a0] - c0, p1[a1] - c1);
        // grbl error 33: the end is not on the circle
        if (Math.abs(r0 - r1) > 0.005 && Math.abs(r0 - r1) > 0.001 * r0) errors.push('line ' + m.lineNo + ': arc end is off the circle by ' + Math.abs(r0 - r1).toFixed(4));
        const s0 = Math.atan2(p0[a1] - c1, p0[a0] - c0);
        let sweep = Math.atan2((p0[a0] - c0) * (p1[a1] - c1) - (p0[a1] - c1) * (p1[a0] - c0), (p0[a0] - c0) * (p1[a0] - c0) + (p0[a1] - c1) * (p1[a1] - c1));
        if (cw) { if (sweep >= -5e-7) sweep -= 2 * Math.PI; } else if (sweep <= 5e-7) sweep += 2 * Math.PI;
        const at = (t) => {
          if (t >= 1) return p1.slice();
          const q = [0, 0, 0], ang = s0 + sweep * t;
          q[a0] = c0 + r0 * Math.cos(ang); q[a1] = c1 + r0 * Math.sin(ang);
          q[lin] = lerpZ(p0[lin], p1[lin], t);
          return q;
        };
        const hl = num(p0[lin]) && num(p1[lin]) ? p1[lin] - p0[lin] : 0;
        sample(p0, p1, false, { at, length: Math.hypot(r0 * Math.abs(sweep), hl) });
      }
      m.pos = p1;
    }
    if (end) { events.push({ line: m.lineNo, kind: 'end', text: code }); break; }
  }
  return { points, errors, lines, events, final: m };
}

/* A grid for "is there a point near here" questions. */
function grid(points, cell) {
  const map = new Map();
  const key = (x, y) => Math.floor(x / cell) + ':' + Math.floor(y / cell);
  points.forEach((p, i) => {
    if (!isFinite(p.x) || !isFinite(p.y)) return;
    const k = key(p.x, p.y);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(i);
  });
  return {
    near(x, y, r, fn) {
      const x0 = Math.floor((x - r) / cell), x1 = Math.floor((x + r) / cell), y0 = Math.floor((y - r) / cell), y1 = Math.floor((y + r) / cell);
      for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
        const list = map.get(gx + ':' + gy);
        if (!list) continue;
        for (const i of list) if (Math.hypot(points[i].x - x, points[i].y - y) <= r && fn(points[i], i)) return true;
      }
      return false;
    }
  };
}

module.exports = { run, grid, STEP };
