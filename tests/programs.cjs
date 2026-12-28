/* Test programs: hand-built ones that put a feature on every awkward spot of a tile edge,
   and random ones. */
'use strict';

const f = (v) => String(+v.toFixed(4));

// A 300 x 2000 mm job with zero at the front left corner. With 800 mm tiles the edges are at Y 800 and 1600.
function sign(o) {
  o = o || {};
  const L = [];
  const p = (s) => L.push(s);
  p('(Long sign)');
  p('G21 G90 G17');
  p('G0 Z15');
  p('M3 S18000');
  p('G4 P2');
  // outline, three depths
  p('G0 X0 Y0'); p('G0 Z5');
  for (const z of [-2, -4, -6]) {
    p('G1 Z' + z + ' F300');
    p('G1 X300 F1500'); p('G1 Y2000'); p('G1 X0'); p('G1 Y0');
  }
  p('G0 Z15');
  // a full circle with its centre on a tile edge, starting on the edge
  p('G0 X190 Y800'); p('G0 Z5'); p('G1 Z-3 F300'); p('G2 X190 Y800 I-40 J0 F1200'); p('G0 Z5');
  // a full circle the other way round that crosses the second edge
  p('G0 X150 Y1560'); p('G1 Z-3 F300'); p('G3 X150 Y1560 I0 J30 F1200'); p('G0 Z15');
  // a circle that only touches the edge
  p('G0 X20 Y760'); p('G0 Z5'); p('G1 Z-3 F300'); p('G2 X20 Y760 I40 J0 F1200'); p('G0 Z15');
  // arcs given by radius, across the edge and back
  p('G0 X220 Y780'); p('G0 Z5'); p('G1 Z-2 F300'); p('G2 X260 Y820 R40 F1000'); p('G3 X220 Y780 R-40'); p('G0 Z15');
  // a spiral down around a centre on the second edge
  p('G0 X260 Y1600'); p('G0 Z5'); p('G1 Z0 F300');
  for (const z of [-2, -4, -6]) p('G2 X260 Y1600 Z' + z + ' I-20 J0 F900');
  p('G2 X260 Y1600 I-20 J0'); p('G0 Z15');
  // holes: before, on and after an edge
  for (const y of [400, 800, 1700]) { p('G0 X100 Y' + y); p('G0 Z5'); p('G1 Z-8 F200'); p('G0 Z15'); }
  // slanted lines across both edges, with a rapid at the low retract height between them
  p('G0 X30 Y700'); p('G0 Z5'); p('G1 Z-1 F300'); p('G1 X90 Y900 F2000'); p('G0 Z5'); p('G0 X120 Y905'); p('G1 Z-1 F300'); p('G1 X60 Y1750 Z-3 F2000'); p('G1 X80 Y650 Z-1'); p('G0 Z15');
  // a cut that lies exactly on an edge
  p('G0 X50 Y1600'); p('G0 Z5'); p('G1 Z-1 F300'); p('G1 X250 F1500'); p('G0 Z15');
  // a cut that comes up to the edge and turns back, and one that leaves and comes back through the same point
  p('G0 X200 Y700'); p('G0 Z5'); p('G1 Z-1 F300'); p('G1 Y800 F1500'); p('G1 X210 Y700'); p('G1 X215 Y900'); p('G1 X215 Y700'); p('G0 Z15');
  if (o.arcsInVerticalPlane) {
    p('G0 X280 Y780'); p('G0 Z5'); p('G1 Z2 F300'); p('G19'); p('G3 Y820 Z2 J20 K0 F800'); p('G17'); p('G0 Z15');
  }
  p('M5');
  if (o.park) { p('G53 G0 Z0'); p('G53 X0 Y0'); }
  p('M30');
  return L.join('\n') + '\n';
}

// The same shapes the way Fusion's free licence posts them: no G0 at all, travel as G1 on the top level.
function noRapids() {
  const L = [];
  const p = (s) => L.push(s);
  p('G90 G94 G17 G21');
  p('S12000 M3');
  p('G54');
  p('G1 Z15 F2000');
  for (const [x, y0, y1] of [[20, 50, 1900], [60, 1850, 100], [100, 300, 1500]]) {
    p('G1 X' + x + ' Y' + y0 + ' F2000');
    p('G1 Z5'); p('G1 Z-2 F300'); p('G1 Y' + y1 + ' F1200'); p('G1 X' + (x + 10)); p('G1 Y' + y0); p('G1 Z15 F2000');
  }
  p('G1 X150 Y820'); p('G1 Z5'); p('G1 Z-2 F300'); p('G2 X150 Y820 I0 J-40 F1000'); p('G1 Z15 F2000');
  p('M5'); p('M30');
  return L.join('\n') + '\n';
}

// Two tools. Tool 2 only works at the far end, so the first tiles should not ask for it.
function twoTools() {
  const L = [];
  const p = (s) => L.push(s);
  p('G21 G90'); p('G53 G0 Z0');
  p('T1 M6'); p('S16000 M3'); p('G4 P3'); p('M8');
  p('G0 X10 Y10'); p('G0 Z5'); p('G1 Z-2 F300'); p('G1 Y2300 F1500'); p('G1 X40'); p('G1 Y10'); p('G0 Z15');
  p('M5'); p('M9'); p('G53 G0 Z0');
  p('T2 M6'); p('S20000 M3'); p('G4 P3');
  p('G0 X100 Y2000'); p('G0 Z5'); p('G1 Z-4 F250'); p('G2 X100 Y2000 I0 J50 F900'); p('G0 Z15');
  p('M5'); p('G53 G0 Z0'); p('G53 G0 X0 Y0'); p('M30');
  return L.join('\n') + '\n';
}

// A laser file: no Z at all, power on the cutting lines.
function laser() {
  const L = [];
  const p = (s) => L.push(s);
  p('G21 G90'); p('M4 S0');
  for (let i = 0; i < 12; i++) {
    const x = 10 + i * 8;
    p('G0 X' + x + ' Y' + (i % 2 ? 1500 : 5));
    p('G1 Y' + (i % 2 ? 5 : 1500) + ' F3000 S' + (300 + i * 20));
  }
  p('G0 X150 Y700'); p('G3 X150 Y700 I0 J60 F2000 S500');
  p('M5'); p('M2');
  return L.join('\n') + '\n';
}

// Incremental moves and inches.
function incremental() {
  const L = [];
  const p = (s) => L.push(s);
  p('G20 G90'); p('G0 Z0.5'); p('M3 S10000');
  p('G0 X1 Y1'); p('G1 Z-0.1 F10');
  p('G91');
  for (let i = 0; i < 6; i++) { p('G1 Y70 F60'); p('G1 X0.5'); p('G1 Y-70'); p('G1 X0.5'); }
  p('G3 X2 Y0 I1 J0'); p('G2 X0 Y40 I0 J20'); p('G1 Z0.6 F30');
  p('G90'); p('G0 X0 Y0'); p('M5'); p('M30');
  return L.join('\n') + '\n';
}

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// A random program of lines, arcs, spirals, holes and rapids on a W x H area. axis: the long way.
// more: also coolant, a tool with its length, work offset G55, a closing %, rapids that stay down in the
// cut, and a first move with X, Y and Z together.
function random(seed, axis, more) {
  const r = rng(seed);
  const W = 300, H = 1200 + Math.floor(r() * 1800);
  const L = [];
  const xy = (x, y) => (axis === 'x' ? 'X' + f(y) + ' Y' + f(x) : 'X' + f(x) + ' Y' + f(y));
  const ij = (i, j) => (axis === 'x' ? 'I' + f(j) + ' J' + f(i) : 'I' + f(i) + ' J' + f(j));
  const turn = (cw) => ((axis === 'x') !== cw ? 'G2' : 'G3');       // swapping X and Y mirrors the turn
  const round = (v) => Math.round(v * 1000) / 1000;
  const p = (s) => L.push(s);
  const retract = r() < 0.5 ? 5 : 15;
  let x = 0, y = 0, z = 15;
  const q = rng(seed * 31 + 7);
  if (more) p('%');
  p('G21 G90 G17' + (more ? ' G55' : ''));
  if (more) { p('T1 M6'); p('G43 H1'); }
  if (more && q() < 0.5) { p('M3 S9000'); p('M8'); p('G0 ' + xy(round(r() * W), round(r() * H)) + ' Z15'); r(); }
  else { p('G0 Z15'); p('M3 S' + (8000 + Math.floor(r() * 10) * 1000)); if (more) p(q() < 0.5 ? 'M8' : 'M7'); }
  const enter = () => {
    x = round(r() * W); y = round(r() * H);
    p('G0 Z' + (r() < 0.5 ? 15 : retract)); p('G0 ' + xy(x, y));
    if (r() < 0.6) p('G0 Z' + retract);
    z = -round(0.5 + r() * 6); p('G1 Z' + f(z) + ' F' + (100 + Math.floor(r() * 4) * 100));
  };
  enter();
  const n = 25 + Math.floor(r() * 50);
  for (let i = 0; i < n; i++) {
    if (more && q() < 0.08) { x = round(q() * W); y = round(Math.max(0, Math.min(H, y + (q() - 0.5) * 100))); p('G0 Z' + f(z + 0.5)); p('G0 ' + xy(x, y)); p('G1 Z' + f(z) + ' F200'); }
    if (more && q() < 0.04) p(q() < 0.5 ? 'M9' : 'M8');
    const kind = r();
    const feed = ' F' + (600 + Math.floor(r() * 12) * 100);
    if (kind < 0.18) { p('G0 Z' + retract); if (retract < 15 && r() < 0.5) p('G0 Z15'); enter(); }
    else if (kind < 0.55) {
      x = round(r() * W); y = round(Math.max(0, Math.min(H, y + (r() - 0.5) * (r() < 0.3 ? 1500 : 300))));
      if (r() < 0.25) { z = -round(0.5 + r() * 6); p('G1 ' + xy(x, y) + ' Z' + f(z) + feed); } else p('G1 ' + xy(x, y) + feed);
    } else if (kind < 0.62) {
      z = -round(0.5 + r() * 6); p('G1 Z' + f(z) + ' F200');
    } else {
      // an arc: pick the centre, keep the circle on the area
      const rad = 5 + r() * 120, ang = r() * Math.PI * 2;
      const i0 = round(rad * Math.cos(ang)), j0 = round(rad * Math.sin(ang));
      const cx = x + i0, cy = y + j0, rr = Math.hypot(i0, j0);
      if (cx - rr < 0 || cx + rr > W || cy - rr < 0 || cy + rr > H) { i--; if (r() < 0.2) { p('G0 Z' + retract); enter(); } continue; }
      const cw = r() < 0.5;
      if (r() < 0.25) {
        if (r() < 0.4) { z = round(z - r() * 2); p(turn(cw) + ' ' + xy(x, y) + ' Z' + f(z) + ' ' + ij(i0, j0) + feed); }
        else p(turn(cw) + ' ' + xy(x, y) + ' ' + ij(i0, j0) + feed);
      } else {
        const a1 = r() * Math.PI * 2;
        const ex = round(cx + rr * Math.cos(a1)), ey = round(cy + rr * Math.sin(a1));
        if (Math.hypot(ex - x, ey - y) < 0.5) { i--; continue; }
        let line = turn(cw) + ' ' + xy(ex, ey);
        if (r() < 0.2) { z = round(z - r()); line += ' Z' + f(z); }
        p(line + ' ' + ij(i0, j0) + feed);
        x = ex; y = ey;
      }
    }
  }
  p('G0 Z15'); p('M5'); if (more) { p('M9'); p('%'); } else p('M30');
  return { text: L.join('\n') + '\n', length: H };
}

// A long sign for the pictures: waves and rings with tool 1, holes at both ends with tool 2, then the outline.
function showpiece() {
  const L = ['(Long sign)', 'G21 G90 G17 G54', 'G53 G0 Z0', 'T1 M6', 'M3 S18000', 'G4 P3', 'M8', 'G0 Z15'];
  const p = (t) => L.push(t);
  [60, 240].forEach((x0, side) => {
    p('G0 X' + x0 + ' Y120'); p('G0 Z3'); p('G1 Z-2 F300');
    for (let y = 130; y <= 1880; y += 10) p('G1 X' + f(x0 + (side ? -1 : 1) * 35 * Math.sin((y - 120) / 110)) + ' Y' + y + ' F1800');
    p('G0 Z15');
  });
  for (let y = 200; y <= 1800; y += 200) [55, 32].forEach((r) => { p('G0 X' + (150 + r) + ' Y' + y); p('G0 Z3'); p('G1 Z-2 F300'); p('G2 X' + (150 + r) + ' Y' + y + ' I-' + r + ' J0 F1500'); p('G0 Z15'); });
  p('M9'); p('M5'); p('G53 G0 Z0'); p('T2 M6'); p('M3 S12000'); p('G4 P3'); p('G0 Z15');
  [[40, 40], [260, 40], [40, 1960], [260, 1960]].forEach(([x, y]) => { p('G0 X' + x + ' Y' + y); p('G0 Z3'); p('G1 Z-12 F200'); p('G0 Z15'); });
  p('G0 X20 Y0'); p('G0 Z3');
  for (const z of [-4, -8, -12]) { p('G1 Z' + z + ' F300'); p('G1 X280 F1500'); p('G3 X300 Y20 I0 J20'); p('G1 Y1980'); p('G3 X280 Y2000 I-20 J0'); p('G1 X20'); p('G3 X0 Y1980 I0 J-20'); p('G1 Y20'); p('G3 X20 Y0 I20 J0'); }
  p('G0 Z15'); p('M5'); p('M30');
  return L.join('\n') + '\n';
}

// Drilling cycles of every kind that is supported: rows of holes over the whole length, also on and next to the
// tile edges at Y 800 and 1600, after a tool change, with both ways of going back up, and one cycle in inches.
function drilling(o) {
  const inch = o && o.inch, L = [], u = (v) => f(inch ? v / 25.4 : v), F = (v) => f(inch ? v / 25.4 : v);
  const p = (s) => L.push(s);
  p(inch ? 'G20 G90 G17' : 'G21 G90 G17'); p('T1 M6'); p('S12000 M3'); p('G4 P2'); p('G0 X' + u(20) + ' Y' + u(20)); p('G0 Z' + u(15));
  p('G98 G81 X' + u(20) + ' Y' + u(20) + ' Z' + u(-5) + ' R' + u(3) + ' F' + F(200));
  for (const y of [400, 790, 800, 805, 810, 815, 1600, 1950]) p('Y' + u(y));
  p('G80'); p('G0 X' + u(60) + ' Y' + u(20));
  p('G99 G83 Z' + u(-12) + ' R' + u(2) + ' Q' + u(4) + ' F' + F(150)); p('Y' + u(795)); p('Y' + u(1700)); p('G98 Y' + u(1900)); p('G80'); p('M5');
  p('T2 M6'); p('S9000 M3'); p('G4 P2'); p('G0 X' + u(100) + ' Y' + u(1500)); p('G0 Z' + u(20));
  p('G82 X' + u(100) + ' Y' + u(1500) + ' Z' + u(-3) + ' R' + u(4) + ' P0.5 F' + F(100)); p('X' + u(140)); p('G73 X' + u(180) + ' Z' + u(-9) + ' R' + u(4) + ' Q' + u(3)); p('G85 X' + u(220) + ' Z' + u(-6) + ' R' + u(4)); p('G89 X' + u(260) + ' Z' + u(-6) + ' R' + u(4) + ' P0.3');
  p('G0 Z' + u(20)); p('M5'); p('M30');
  return L.join('\n') + '\n';
}

// Six double columns of nine 40 mm discs, zero in the middle of the back: two passes and a hole in the middle of each.
function discs() {
  let g = 'G21 G90 G17\nG0 Z15\nM3 S18000\n';
  for (let c = 0; c < 6; c++) for (let i = 0; i < 9; i++) for (let j = 0; j < 2; j++) {
    const x = c * 140 - 375 + j * 50, y = -i * 50 - 25;
    g += 'G0 X' + x + ' Y' + y + '\nG0 Z5\nG1 Z-6 F300\nG0 Z5\n';
    for (const z of [-3, -6]) g += 'G0 X' + (x + 20) + ' Y' + y + '\nG1 Z' + z + ' F300\nG2 X' + (x + 20) + ' Y' + y + ' I-20 J0 F1500\nG0 Z5\n';
    g += 'G0 Z15\n';
  }
  return g + 'M5\nM30\n';
}

module.exports = { discs, drilling, showpiece, sign, noRapids, twoTools, laser, incremental, random, rng };
