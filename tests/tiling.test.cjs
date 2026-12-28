/* Runs the window's core logic (the TL-CORE block of plugin/config.html) on its own,
   plus checks across the plugin files. Usage: node tests/tiling.test.cjs */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { run } = require('./sim.cjs');
const { checkTiling } = require('./check.cjs');
const { checkWhole } = require('./whole.cjs');
const P = require('./programs.cjs');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'plugin', 'config.html'), 'utf8');
const core = /\/\* TL-CORE-START[\s\S]*?\/\* TL-CORE-END \*\//.exec(HTML);
assert(core, 'config.html has a TL-CORE block');
const sandbox = {};
vm.runInNewContext(core[0] + '\nthis.TL = TL;', sandbox);
const TL = sandbox.TL;
// The tests from before 0.5 are about tiles that are split at their edges. Whole parts have tests of their own.
const planReal = TL.plan;
TL.plan = (an, s, o) => planReal(an, Object.assign({ wholeParts: false }, s), o);

let passed = 0;
function test(name, fn) {
  if (process.env.QUICK && /^random programs/.test(name)) return;
  const t0 = Date.now();
  try { fn(); passed++; console.log('ok   ' + name + (process.env.TIMES ? '  ' + (Date.now() - t0) + ' ms' : '')); }
  catch (e) { console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); process.exitCode = 1; }
}
const plain = (o) => JSON.parse(JSON.stringify(o));
const near = (a, b, msg) => assert(Math.abs(a - b) < 1e-6, (msg || '') + ' expected ' + b + ', got ' + a);
const Y800 = { axis: 'y', tileLength: 800 };
function tiles(text, settings, opts) {
  const an = TL.analyze(text), pl = TL.plan(an, settings, opts);
  assert(pl.ok, pl.errors.join('; '));
  return { an, pl, out: pl.tiles.map((t, k) => TL.generate(text, an, pl, k)) };
}
const codeLines = (g) => g.split('\n').filter((l) => l && l[0] !== '(');

// ---------- the program is read correctly ----------
test('analyze: size, heights and feeds are read from the program', () => {
  const an = TL.analyze(P.sign());
  assert.deepStrictEqual(plain(an.cutMin), [0, 0]);
  assert.deepStrictEqual(plain(an.cutMax), [300, 2000]);
  assert.strictEqual(an.safeZ, 15, 'the highest height the program travels at');
  assert.strictEqual(an.plungeFrom, 5, 'the lowest height it travels at, above every cut');
  assert.strictEqual(an.plungeFeed, 200, 'the slowest plunge');
  assert.strictEqual(an.zCutMin, -8);
  assert.strictEqual(an.inch, false);
  assert.strictEqual(an.hasZ, true);
  const dots = [];
  for (let i = 0; i < an.dots.length; i += 2) dots.push(an.dots[i] + ',' + an.dots[i + 1]);
  ['100,400', '100,800', '100,1700'].forEach((d) => assert(dots.includes(d), 'the hole at ' + d + ' is kept for the picture'));
  assert(an.dots.length >= 6 && an.dots.length % 2 === 0);
});

test('analyze: an inch program is measured in mm', () => {
  const an = TL.analyze(P.incremental());
  assert.strictEqual(an.inch, true);
  near(an.cutMin[1], 0, 'the arc dips one inch below the start'); near(an.cutMax[1], 71 * 25.4);
  near(an.safeZ, 12.7);
  near(an.plungeFeed, 254);
});

test('plan: tile count, edges and shifts', () => {
  const an = TL.analyze(P.sign());
  let pl = TL.plan(an, { axis: 'y', tileLength: 800 });
  assert.strictEqual(pl.ok, true);
  assert.strictEqual(pl.n, 3);
  assert.deepStrictEqual(plain(pl.tiles.map((t) => [t.lo, t.hi, t.shift])), [[0, 800, 0], [800, 1600, 800], [1600, 2400, 1600]]);
  pl = TL.plan(an, { axis: 'y', tileLength: 800, overlap: 50 });
  assert.strictEqual(pl.n, 3);
  assert.deepStrictEqual(plain(pl.tiles.map((t) => [t.lo, t.hi, t.shift])), [[0, 800, 0], [750, 1550, 750], [1500, 2300, 1500]]);
  assert.strictEqual(TL.plan(an, { axis: 'y', tileLength: 2000 }).n, 1, 'a tile as long as the job: one tile');
  assert.strictEqual(TL.plan(an, { axis: 'y', tileLength: 1000 }).n, 2);
  assert.strictEqual(TL.plan(an, { axis: 'y', tileLength: 999 }).n, 3);
  assert.strictEqual(TL.plan(an, { axis: 'x', tileLength: 100 }).n, 3, 'across X');
});

test('plan: bad settings are refused with a reason', () => {
  const an = TL.analyze(P.sign());
  const err = (s) => { const pl = TL.plan(an, s); assert.strictEqual(pl.ok, false, JSON.stringify(s)); return pl.errors.join(' '); };
  assert(/tile length/.test(err({ axis: 'y' })));
  assert(/tile length/.test(err({ axis: 'y', tileLength: 5 })));
  assert(/overlap/.test(err({ axis: 'y', tileLength: 800, overlap: 500 })));
  assert(/most is/.test(err({ axis: 'y', tileLength: 10 })));
  assert(/safe height must be above/.test(err({ axis: 'y', tileLength: 800, safeZ: -3 })));
  assert(/Rapid down to/.test(err({ axis: 'y', tileLength: 800, plungeFrom: -1 })));
  const warn = TL.plan(an, { axis: 'y', tileLength: 800, safeZ: 8 });
  assert.strictEqual(warn.ok, true);
  assert(/lower than the height the program itself travels/.test(warn.warnings.join(' ')));
  assert.strictEqual(warn.plungeFrom, 5);
  assert.strictEqual(TL.plan(an, { axis: 'y', tileLength: 800, safeZ: 4 }).plungeFrom, 4, '"rapid down to" is never above the safe height');
});

// ---------- the tiles do what the program does ----------
test('sign: three tiles along Y cut what the program cuts, in order, and stay inside', () => {
  const r = checkTiling(TL, P.sign(), Y800);
  assert.strictEqual(r.pl.n, 3);
  r.tiles.forEach((t) => assert(t.checked > 1000, 'the check looked at real cuts'));
});

test('sign: with an overlap, with machine moves at the end, and with arcs in a vertical plane', () => {
  checkTiling(TL, P.sign({ park: true }), { axis: 'y', tileLength: 800, overlap: 40 });
  checkTiling(TL, P.sign({ arcsInVerticalPlane: true }), { axis: 'y', tileLength: 800 });
  checkTiling(TL, P.sign({ arcsInVerticalPlane: true, park: true }), { axis: 'y', tileLength: 640, overlap: 25 });
});

test('the sign of the animation: two tools, G54, machine moves and coolant, along Y and X, with marks', () => {
  checkTiling(TL, P.showpiece(), { axis: 'y', tileLength: 800, overlap: 20, marks: true, markA: 10, markB: 290, markZ: -0.5 });
  checkTiling(TL, P.showpiece(), { axis: 'x', tileLength: 150, overlap: 20 });
});

test('sign: tiles across X, short tiles, and a higher safe height', () => {
  checkTiling(TL, P.sign(), { axis: 'x', tileLength: 110 });
  checkTiling(TL, P.sign(), { axis: 'y', tileLength: 333.3, overlap: 3.3 });
  checkTiling(TL, P.sign(), { axis: 'y', tileLength: 800, safeZ: 25, plungeFrom: 10, plungeFeed: 150 });
});

test('a program with no rapids (travel posted as feed moves) is tiled', () => {
  const r = checkTiling(TL, P.noRapids(), { axis: 'y', tileLength: 700 });
  assert.strictEqual(r.an.safeZ, 15);
  // travel in a tile is a rapid at the safe height, not a slow feed move across the tile edge
  const t2 = r.tiles[1].made.gcode;
  assert(/^G0 X/m.test(t2), 'the tile travels with rapids');
});

test('inches and incremental moves are tiled, and the tile is written in inches', () => {
  const r = checkTiling(TL, P.incremental(), { axis: 'y', tileLength: 800 });
  assert(r.pl.n >= 3);
  const g = r.tiles[1].made.gcode;
  assert(!/G91/.test(codeLines(g).filter((l) => /[XYZ]/.test(l) && !/^G91$/.test(l)).join('\n')), 'moves are absolute');
  const ys = [...g.matchAll(/Y(-?[\d.]+)/g)].map((m) => parseFloat(m[1]));
  assert(Math.max(...ys) < 40, 'coordinates are inches, not mm: ' + Math.max(...ys));
});

test('a laser program without Z is tiled with no Z moves, dwells or marks added', () => {
  const text = P.laser();
  const r = checkTiling(TL, text, { axis: 'y', tileLength: 600 }, { planOpts: { laser: true } });
  r.tiles.forEach((t) => {
    assert(!/Z/.test(codeLines(t.made.gcode).join('\n')), 'no Z in a program without Z');
    assert(!/G4/.test(t.made.gcode), 'no dwell');
  });
  const pl = TL.plan(TL.analyze(text), { axis: 'y', tileLength: 600, marks: true, markA: 0, markB: 100, markZ: -0.5 }, { laser: true });
  assert.strictEqual(pl.ok, false);
  assert(/laser/.test(pl.errors.join(' ')));
});

test('random programs: 120 of them, along Y and along X, with and without overlap', () => {
  for (let seed = 1; seed <= 120; seed++) {
    const axis = seed % 3 === 0 ? 'x' : 'y';
    const prog = P.random(seed, axis);
    const r = P.rng(seed * 977);
    const settings = { axis, tileLength: Math.round(250 + r() * 700), overlap: r() < 0.5 ? 0 : Math.round(r() * 60) };
    try { checkTiling(TL, prog.text, settings); }
    catch (e) { e.message = 'seed ' + seed + ' ' + JSON.stringify(settings) + ': ' + e.message; throw e; }
  }
});

// ---------- tools ----------
test('tools: a tile leaves out the tool change, spindle start, coolant and dwell of a tool it does not use', () => {
  const text = P.twoTools();
  const r = checkTiling(TL, text, { axis: 'y', tileLength: 800 });
  assert.strictEqual(r.pl.n, 3);
  const g1 = r.tiles[0].made.gcode, g3 = r.tiles[2].made.gcode;
  assert(/T1 M6/.test(g1) && !/T2 M6/.test(g1), 'tile 1 changes to tool 1 only');
  assert(!/S20000/.test(g1), 'tile 1 does not start the spindle for tool 2');
  assert.strictEqual((g1.match(/^G4/gm) || []).length, 1, 'one dwell in tile 1');
  assert(/T1 M6/.test(g3) && /T2 M6/.test(g3), 'tile 3 uses both tools');
  assert.strictEqual(r.tiles[0].made.stats.skippedTools, 1);
  assert.strictEqual(r.tiles[0].made.stats.toolChanges, 1);
  [g1, g3].forEach((g) => { assert(/^M5$/m.test(g)); assert(/^M30$/m.test(g)); assert(/G53 G0 X0 Y0/.test(g), 'the end of the program is kept'); });
});

test('tools: with "skip unused tools" off every tile keeps every tool change', () => {
  const r = tiles(P.twoTools(), { axis: 'y', tileLength: 800, skipUnusedTools: false });
  r.out.forEach((t) => { assert(/T1 M6/.test(t.gcode) && /T2 M6/.test(t.gcode)); assert.strictEqual(t.stats.skippedTools, 0); });
});

test('tools: a spindle that a left-out tool started is started again before the next cut', () => {
  // tool 1 cuts only in the last tile and its spindle start is not repeated after the change to tool 2
  const text = ['G21 G90', 'T1 M6', 'M3 S9000', 'G0 Z10', 'G0 X0 Y1500', 'G1 Z-1 F100', 'G1 Y1600 F500', 'G0 Z10',
    'T2 M6', 'G0 X0 Y0', 'G1 Z-1 F100', 'G1 Y1700 F500', 'G0 Z10', 'M5', 'M30'].join('\n');
  const r = checkTiling(TL, text, { axis: 'y', tileLength: 600 });
  const g1 = codeLines(r.tiles[0].made.gcode);
  assert(!g1.includes('T1 M6') && g1.includes('T2 M6'));
  const start = g1.indexOf('M3 S9000');
  assert(start > g1.indexOf('T2 M6'), 'the spindle start is put back after the tool change');
  assert.strictEqual(g1[start + 1], 'G4 P3', 'with time to reach speed');
  assert(start < g1.findIndex((l) => /^G1 /.test(l)), 'before the first cut');
});

// ---------- details of the output ----------
test('output: a cut that crosses the edge stops on the edge, lifts, and the next tile starts there', () => {
  const text = ['G21 G90', 'G0 Z10', 'M3 S1000', 'G0 X0 Y0', 'G1 Z-2 F100', 'G1 X50 Y1000 F900', 'G0 Z10', 'M5', 'M30'].join('\n');
  const r = tiles(text, { axis: 'y', tileLength: 600 });
  assert.deepStrictEqual(codeLines(r.out[0].gcode), ['G21 G90', 'G0 Z10', 'M3 S1000', 'G0 X0 Y0', 'G1 Z-2 F100', 'G1 X30 Y600 F900', 'G0 Z10', 'M5', 'M30']);
  assert.deepStrictEqual(codeLines(r.out[1].gcode), ['G21 G90', 'G0 Z10', 'M3 S1000', 'G0 X30 Y0', 'G1 Z-2 F100', 'G1 X50 Y400 F900', 'G0 Z10', 'M5', 'M30']);
  assert(/tile 2 of 2 along Y/.test(r.out[1].gcode));
  assert(/moved 600 mm towards Y minus/.test(r.out[1].gcode));
});

test('output: the tool comes down fast only to the "rapid down to" height, then at the plunge feed', () => {
  const text = ['G21 G90', 'G0 Z20', 'M3 S1000', 'G0 X0 Y0', 'G0 Z3', 'G1 Z-2 F120', 'G1 Y1000 F900', 'G0 Z3', 'G0 X10 Y0', 'G1 Z-2 F120', 'G0 Z20', 'M5'].join('\n');
  const r = tiles(text, { axis: 'y', tileLength: 600 });
  assert.strictEqual(r.pl.safeZ, 20);
  assert.strictEqual(r.pl.plungeFrom, 3);
  const g2 = codeLines(r.out[1].gcode);
  const at = g2.indexOf('G0 X0 Y0');
  assert.deepStrictEqual(g2.slice(at, at + 4), ['G0 X0 Y0', 'G0 Z3', 'G1 Z-2 F120', 'G1 Y400 F900']);
  const slow = tiles(text, { axis: 'y', tileLength: 600, plungeFrom: 20, plungeFeed: 80 });
  const s2 = codeLines(slow.out[1].gcode);
  assert.deepStrictEqual(s2.slice(s2.indexOf('G0 X0 Y0'), s2.indexOf('G0 X0 Y0') + 3), ['G0 X0 Y0', 'G1 Z-2 F80', 'G1 Y400 F900'], 'the cut gets its own feed back after the plunge');
});

test('output: an arc cut by the edge stays an arc with the same centre', () => {
  const text = ['G21 G90', 'G0 Z5', 'G0 X100 Y560', 'G1 Z-1 F100', 'G2 X100 Y560 I0 J40 F600', 'G0 Z5'].join('\n');
  const r = tiles(text, { axis: 'y', tileLength: 40 });
  assert.strictEqual(r.pl.n, 2);
  const arcs1 = codeLines(r.out[0].gcode).filter((l) => /^G2 /.test(l)), arcs2 = codeLines(r.out[1].gcode).filter((l) => /^G2 /.test(l));
  assert.deepStrictEqual(arcs1, ['G2 X60 Y600 I0 J40 F600', 'G2 X100 Y560 I-40 J0 F600'], 'the lower half, in two pieces around the upper half');
  assert.deepStrictEqual(arcs2, ['G2 X140 Y560 I40 J0 F600'], 'the upper half, moved down by one tile');
  assert.deepStrictEqual(run(r.out[1].gcode).errors, []);
});

test('output: machine moves and homing lines are kept as they are, in the right distance mode', () => {
  const text = ['G21 G90', 'G28 G91 Z0', 'G90', 'G0 X0 Y0', 'G0 Z5', 'G91', 'G1 Z-6 F100', 'G1 Y900 F500', 'G53 Z0', 'G28 X0 Y0', 'G90', 'M30'].join('\n');
  const r = tiles(text, { axis: 'y', tileLength: 500, safeZ: 5 });
  r.out.forEach((t) => {
    const g = codeLines(t.gcode);
    assert(g.includes('G28 G91 Z0'));
    const i53 = g.findIndex((l) => /G53/.test(l));
    assert.strictEqual(g[i53], 'G1 G53 Z0', 'G53 gets the motion mode the program had');
    assert.strictEqual(g[i53 - 1], 'G91', 'and the distance mode it had');
    assert.strictEqual(g[i53 + 1], 'G28 X0 Y0');
    assert.deepStrictEqual(run(t.gcode).errors, []);
  });
});

test('output: words that share a line with a move are kept, in the controller\'s order', () => {
  const text = ['G21 G90 G0 Z5', 'G0 X0 Y0 S12000 M3', 'G1 Z-1 F100', 'G1 Y700 F500 M8', 'G0 Z5 M5', 'M30'].join('\n');
  const r = tiles(text, { axis: 'y', tileLength: 400 });
  const g = codeLines(r.out[1].gcode);
  assert(g.includes('M3 S12000'), 'spindle start with its speed');
  assert(g.indexOf('M8') < g.findIndex((l) => /^G1 Y/.test(l)), 'coolant before the cut it came with');
  assert(g.indexOf('M5') > g.findIndex((l) => /^G1 Y/.test(l)));
  assert.deepStrictEqual(run(r.out[0].gcode).errors, []);
});

test('output: a program that stops while its cut is outside the tile still lifts the tool', () => {
  const text = ['G21 G90', 'G0 Z10', 'G0 X0 Y0', 'G1 Z-1 F100', 'G1 Y1000 F500'].join('\n');
  const r = tiles(text, { axis: 'y', tileLength: 600 });
  const g = codeLines(r.out[0].gcode);
  assert.deepStrictEqual(g.slice(-2), ['G1 Y600 F500', 'G0 Z10']);
});

test('output: a sliver of an arc at a tile edge is a straight move, never a full circle', () => {
  // the arc starts 0.00004 mm before the edge at Y 600: its piece in tile 1 starts and ends on the same written point
  const text = ['G21 G90', 'G0 Z10', 'G0 X50 Y0', 'G1 Z-1 F100', 'G1 X60 F500', 'G0 Z10', 'G0 X100 Y599.99996', 'G1 Z-1 F100', 'G3 X0 Y700 I-100 J0.00004 F500', 'G0 Z10', 'M30'].join('\n');
  const r = checkTiling(TL, text, { axis: 'y', tileLength: 600 });
  assert.strictEqual(r.pl.tiles[0].hi, 600);
  assert(!/^G3/m.test(r.tiles[0].made.gcode), 'no arc line in tile 1');
  assert(/^G3 X0 Y100 I-100 J0 F500$/m.test(r.tiles[1].made.gcode), 'the arc itself is in tile 2');
});

test('laser mode: a program with a focus height gets no lifts, plunges or dwells added', () => {
  const text = ['G21 G90', 'G0 Z3', 'T1 M6', 'M3 S500', 'G0 X0 Y1500', 'G1 Y1600 F900', 'T2 M6', 'G0 X0 Y0', 'G1 Y1700 F900', 'M5', 'M30'].join('\n');
  const r = checkTiling(TL, text, { axis: 'y', tileLength: 600 }, { planOpts: { laser: true } });
  assert.strictEqual(r.pl.safeZ, null);
  r.tiles.forEach((t) => {
    const g = codeLines(t.made.gcode);
    assert.deepStrictEqual(g.filter((l) => /Z/.test(l)), ['G0 Z3'], 'the only Z line is the program\'s own');
    assert(!g.some((l) => /^G4/.test(l)), 'no dwell is added in laser mode');
  });
  assert(codeLines(r.tiles[0].made.gcode).includes('M3 S500'), 'the laser is still switched on for tool 2 in tile 1');
});

// ---------- programs that cannot be tiled ----------
test('refused: tapping, probing, G92, G10, rotary axes, expressions, changing work offsets', () => {
  const bad = { 'G84 X0 Y0 Z-5 R2 F100': /drilling or tapping cycle/, 'G81 X5 Y5 Z-5 R2 F100': /height is not known/, 'G91 G81 X5 Y5 Z-5 R2 F100': /incremental/,
    'G38.2 Z-10 F50': /probing/, 'G92 X0': /G92/, 'G10 L20 P1 X0': /G10/,
    'G1 X5 A90 F100': /rotary/, 'G1 X[5+2] F100': /cannot be read/, '#1=5': /cannot be read/, 'G93': /inverse time/, 'M98 P100': /subprograms/,
    'G2 X5 Y5': /without a centre/, 'G12 X5': /not supported/ };
  Object.keys(bad).forEach((line) => {
    assert.throws(() => TL.analyze('G21 G90\nG0 X0 Y0\n' + line + '\n'), (e) => e.tiling === true && e.lineNo === 3 && bad[line].test(e.message), line);
  });
  assert.throws(() => TL.analyze('G54\nG0 X0 Y0\nG55\n'), /work coordinate system/);
  assert.doesNotThrow(() => TL.analyze('G54\nG0 X0 Y0\nG54\nG1 X5 F100\n'), 'naming the same one again is fine');
});

test('refused: a program that never lifts the tool needs a safe height from the user', () => {
  const text = 'G21 G90\nG1 Z-1 F100\nG1 X0 Y0 F500\nG1 Y1500\nG1 X50\nG1 Y0\n';
  const an = TL.analyze(text);
  assert.strictEqual(an.safeZ, null);
  let pl = TL.plan(an, { axis: 'y', tileLength: 600 });
  assert.strictEqual(pl.ok, false);
  assert(/Enter the safe height/.test(pl.errors.join(' ')));
  pl = TL.plan(an, { axis: 'y', tileLength: 600, safeZ: 10, plungeFeed: 100 });
  assert.strictEqual(pl.ok, true);
  const g = TL.generate(text, an, pl, 1).gcode;
  assert(/G0 Z10/.test(g) && /G1 Z-1 F100/.test(g));
});

// ---------- registration marks ----------
test('marks: each tile but the last cuts two marks on the next tile\'s start line, never deeper than asked', () => {
  const s = { axis: 'y', tileLength: 800, overlap: 20, marks: true, markA: 10, markB: 290, markZ: -0.5 };
  const r = checkTiling(TL, P.sign(), s);
  assert.deepStrictEqual(plain(r.pl.tiles.map((t) => t.marks)), [[[10, 790], [290, 790]], [[10, 1570], [290, 1570]], []]);
  assert.deepStrictEqual(plain(r.pl.tiles.map((t) => t.arrive)), [[], [[10, 10], [290, 10]], [[10, 10], [290, 10]]], 'where the marks are in the next tile');
  assert.deepStrictEqual(r.tiles.map((t) => t.made.stats.marks), [2, 2, 0]);
  const g = codeLines(r.tiles[0].made.gcode);
  const at = g.indexOf('G0 X10 Y790');
  assert(at > g.indexOf('M3 S18000'), 'after the spindle start');
  assert.deepStrictEqual(g.slice(at, at + 7), ['G0 X10 Y790', 'G0 Z5', 'G1 Z-0.5 F200', 'G0 Z15', 'G0 X290', 'G0 Z5', 'G1 Z-0.5 F200']);
});

test('marks: refused when too deep, without positions, or with only one tile', () => {
  const an = TL.analyze(P.sign());
  const err = (s) => TL.plan(an, Object.assign({ axis: 'y', tileLength: 800, marks: true }, s)).errors.join(' ');
  assert(/deeper than the deepest cut/.test(err({ markA: 0, markB: 100, markZ: -9 })));
  assert(/where the two registration marks go/.test(err({ markZ: -0.5 })));
  assert(/different places/.test(err({ markA: 5, markB: 5.5, markZ: -0.5 })));
  assert(/Z height of the bottom/.test(err({ markA: 0, markB: 100 })));
  assert(/below the "Rapid down to" height/.test(err({ markA: 0, markB: 100, markZ: 6 })));
  const one = TL.plan(an, { axis: 'y', tileLength: 2500, marks: true });
  assert.strictEqual(one.ok, true, 'one tile: no marks needed, nothing to refuse');
  assert.strictEqual(one.marks, false);
});

// ---------- one test for each bug that was fixed in 0.2.0 ----------
const J = (...l) => l.join('\n') + '\n';
const Y600 = { axis: 'y', tileLength: 600 };
const gOf = (text, settings, opts) => tiles(text, settings, opts).out.map((t) => codeLines(t.gcode));
const lasers = { planOpts: { laser: true } };

test('random programs with coolant, tool length, G55, stay-down rapids and a first move in X, Y and Z: 40 of them', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const axis = seed % 3 === 0 ? 'x' : 'y', prog = P.random(seed, axis, true), r = P.rng(seed * 977);
    const settings = { axis, tileLength: Math.round(250 + r() * 700), overlap: r() < 0.5 ? 0 : Math.round(r() * 60) };
    try { checkTiling(TL, prog.text, settings); }
    catch (e) { e.message = 'seed ' + seed + ' ' + JSON.stringify(settings) + ': ' + e.message; throw e; }
  }
});

test('laser mode: a router job is refused with the setting to change, not cut without its lifts', () => {
  const router = J('G21 G90', 'G0 Z15', 'M3 S18000', 'G0 X0 Y0', 'G0 Z5', 'G1 Z-3 F300', 'G1 X100 F1500', 'G1 Y1000', 'G0 Z15', 'G0 X200 Y10', 'G0 Z5', 'G1 Z-3 F300', 'G1 Y500', 'G0 Z15', 'M5', 'M30');
  const pl = TL.plan(TL.analyze(router), Y600, { laser: true });
  assert.strictEqual(pl.ok, false);
  assert(/laser mode \(\$32 = 1\)/.test(pl.errors.join(' ')) && /set \$32 to 0/.test(pl.errors.join(' ')));
  assert.strictEqual(TL.plan(TL.analyze(router), Y600).ok, true, 'without laser mode it is tiled');
  assert.strictEqual(TL.plan(TL.analyze(P.sign()), Y800, { laser: true }).ok, false);
  // M4 on, rapids up and down: a laser over a clamp. Its lifts are kept, as rapids.
  const lift = J('G21 G90', 'G0 Z20', 'M4 S500', 'G0 X0 Y0', 'G0 Z2', 'G1 Y1000 F1500', 'G0 Z20', 'G0 X50 Y900', 'G0 Z2', 'G1 Y100', 'G0 Z20', 'M5', 'M30');
  const c = checkTiling(TL, lift, Y600, lasers);
  assert.strictEqual(c.pl.safeZ, 20);
  const fedDown = lift.replace(/G0 Z2$/gm, 'G1 Z2 F500');
  const d = checkTiling(TL, fedDown, Y600, lasers);
  assert(/^G0 Z2$/m.test(d.tiles[1].made.gcode), 'M4 is a laser: not refused, and brought down with a rapid at the edge');
  c.tiles.forEach((t) => { assert(!/^G1 Z/m.test(t.made.gcode), 'never a feed down with the beam on'); assert(/^G0 Z20$/m.test(t.made.gcode)); assert(!/^G4/m.test(t.made.gcode)); });
});

test('laser: a start or a wait for a path outside the tile never burns in one place', () => {
  const each = J('G21 G90', 'G0 X0 Y0', 'M3 S500', 'G4 P0.5', 'G1 Y100 F1000', 'M5', 'G0 X0 Y700', 'M3 S500', 'G4 P0.5', 'G1 Y800 F1000', 'M5', 'G0 X50 Y500', 'M3 S500', 'G4 P0.5', 'G1 Y900 F1000', 'M5', 'M30');
  const g = gOf(each, Y600, { laser: true });
  checkTiling(TL, each, Y600, lasers);
  assert.strictEqual(g[0].filter((l) => /^M3 /.test(l)).length, 2, 'tile 1 has two of the three paths');
  assert.strictEqual(g[0].filter((l) => /^G4/.test(l)).length, 2);
  // the path that comes in over the edge starts the laser at the edge
  const at = g[1].lastIndexOf('M3 S500');
  assert(/^G0 X50 Y0/.test(g[1][at - 1]), g[1][at - 1]); assert.strictEqual(g[1][at + 1], 'G4 P0.5');
  // the laser on all the time and only a wait before each path
  const wait = J('G21 G90', 'M3 S500', 'G0 X0 Y0', 'G4 P0.5', 'G1 Y100 F1000', 'G0 X0 Y700', 'G4 P0.7', 'G1 Y800', 'M5', 'M30');
  const w = gOf(wait, Y600, { laser: true });
  assert.deepStrictEqual(plain(w.map((t) => t.filter((l) => /^G4/.test(l)))), [['G4 P0.5'], ['G4 P0.7']]);
  assert(/^G0 X0 Y100/.test(w[1][w[1].indexOf('G4 P0.7') - 1]));
  // a wait at the start of a path that only comes in over the edge is not repeated at the edge
  const over = gOf(wait.replace('M5\n', 'G0 X50 Y500\nG4 P0.9\nG1 Y900\nM5\n'), Y600, { laser: true });
  assert(over[0].includes('G4 P0.9') && !over[1].includes('G4 P0.9'));
  // a start that was switched off again is forgotten
  const off = gOf(J('G21 G90', 'G0 Z15', 'G0 X0 Y900', 'G0 Z2', 'M3 S500', 'G4 P1', 'M5', 'G0 Z15', 'M3 S900', 'G0 X0 Y0', 'G0 Z2', 'G1 Z-1 F100', 'G1 Y950', 'G0 Z15', 'M5', 'M30'), Y600)[0];
  assert(!off.some((l) => /S500|G4/.test(l)) && off.includes('M3 S900'), off.join(' | '));
  // put back after a tool that is left out: over the cut, not where the tool change was
  const two = gOf(J('G21 G90', 'T1 M6', 'M3 S500', 'G0 X0 Y900', 'G1 Y1000 F900', 'T2 M6', 'G0 X30 Y0', 'G1 Y1000', 'M5', 'M30'), Y600, { laser: true })[0];
  assert.strictEqual(two[two.indexOf('M3 S500') - 1].slice(0, 9), 'G0 X30 Y0');
});

test('a torch that starts low over each path starts there, at its own height, and nowhere else', () => {
  const text = J('G21 G90', 'G0 Z15', 'G0 X0 Y0', 'G0 Z4', 'M3', 'G4 P0.5', 'G1 Z1.5 F1000', 'G1 Y100', 'M5', 'G0 Z15', 'G0 X0 Y700', 'G0 Z4', 'M3', 'G4 P0.5', 'G1 Z1.5', 'G1 Y800', 'M5', 'G0 Z15', 'M30');
  checkTiling(TL, text, Y600);
  const g = gOf(text, Y600);
  g.forEach((t) => assert.strictEqual(t.filter((l) => l === 'M3').length, 1));
  assert.deepStrictEqual(g[1].slice(g[1].indexOf('M3') - 2, g[1].indexOf('M3') + 3), ['G0 X0 Y100', 'G0 Z4', 'M3', 'G4 P0.5', 'G1 Z1.5 F1000']);
});

test('a speed change deep in a slot outside the tile does not bring the tool down that deep somewhere else', () => {
  const text = J('G21 G90', 'G0 Z15', 'M3 S9000', 'G0 X0 Y900', 'G0 Z2', 'G1 Z-6 F100', 'G1 Y1000 F900', 'M3 S12000', 'G4 P1', 'G1 Y900', 'G0 Z15', 'G0 X50 Y0', 'G0 Z2', 'G1 Z-1 F100', 'G1 Y300 F900', 'G0 Z15', 'M5', 'M30');
  const r = checkTiling(TL, text, Y600);
  assert.strictEqual(r.tiles[0].made.stats.min[2], -1);
  const g = gOf(text, Y600)[0]; assert.strictEqual(g[g.indexOf('M3 S12000') - 1], 'G0 Z2', 'changed above the material');
});

test('a router spindle that starts at the safe height starts there and runs before the tool goes down', () => {
  const text = J('G21 G90', 'G0 Z15', 'G0 X0 Y900', 'M3 S9000', 'G4 P3', 'G0 X0 Y0', 'G0 Z2', 'G1 Z-2 F100', 'G1 Y1000 F900', 'G0 Z15', 'M5', 'M30');
  checkTiling(TL, text, Y600);
  gOf(text, Y600).forEach((t) => { const on = t.indexOf('M3 S9000'); assert(on > 0 && t[on + 1] === 'G4 P3'); assert(on < t.findIndex((l) => /^G1 Z/.test(l))); });
  const g1 = gOf(text, Y600)[0]; assert(g1.indexOf('M3 S9000') < g1.findIndex((l) => /^G0 X/.test(l)), 'up at the safe height it starts where the tool is');
});

test('"rapid down to" is never below a height the program feeds down from', () => {
  const stay = ['G21 G90', 'G0 Z15', 'M3 S1000', 'G0 X0 Y0', 'G0 Z2', 'G1 Z-6 F100', 'G1 Y1000 F900', 'G0 Z-5.5', 'G0 X3 Y995', 'G1 Z-6 F100', 'G1 Y0 F900', 'G0 Z15', 'M5', 'M30'];
  let an = TL.analyze(J(...stay));
  assert.strictEqual(an.safeZ, 15); assert.strictEqual(an.plungeFrom, 2, 'not the rapid inside the slot at Z -5.5');
  checkTiling(TL, J(...stay), Y600);
  // the same with a ramp in
  const ramp = J(...stay.slice(0, 5), 'G1 Z0 F100', 'G1 Y20 Z-6', ...stay.slice(6));
  assert.strictEqual(TL.analyze(ramp).plungeFrom, 2); checkTiling(TL, ramp, Y600);
  // a peck that goes back down fast inside its own hole
  const peck = J('G21 G90', 'G0 Z15', 'G0 X0 Y0', 'G0 Z2', 'G1 Z-3 F100', 'G0 Z2', 'G0 Z-2.5', 'G1 Z-6', 'G0 Z15', 'G0 X0 Y900', 'G0 Z2', 'G1 Z-3 F100', 'G0 Z15', 'M30');
  assert.strictEqual(TL.analyze(peck).plungeFrom, 2); checkTiling(TL, peck, Y600);
  // rapids across only inside the cut: the safe height is where the program came down from
  an = TL.analyze(J('G21 G90', 'G0 X0 Y0', 'G0 Z5', 'G1 Z-1 F100', 'G1 Y900', 'G0 Z-0.5', 'G0 X3', 'G1 Z-1', 'G1 Y0', 'G0 Z5', 'M30'));
  assert.strictEqual(an.safeZ, 5); assert.strictEqual(an.plungeFrom, 5);
  // a cut that climbs above the height it started from
  an = TL.analyze(J('G21 G90', 'G0 Z15', 'G0 X0 Y0', 'G0 Z2.5', 'G1 Z1 F100', 'G1 Y900 Z3', 'G0 Z15', 'M30'));
  assert.strictEqual(an.plungeFrom, 15);
  // fed down from a height nobody knows: nothing lower than the safe height is taken
  an = TL.analyze(J('G21 G90', 'G0 X0 Y0', 'G1 Z-1 F100', 'G1 Y900', 'G0 Z5', 'G0 X50 Y0', 'G0 Z1', 'G1 Z-1', 'G1 Y900', 'G0 Z5', 'M30'));
  assert.strictEqual(an.plungeFrom, 5);
});

test('a program that never lifts asks for a safe height and keeps its first pass', () => {
  const text = J('G21 G90', 'M3 S1000', 'G1 Z-1 F100', 'G1 X0 Y0 F500', 'G1 Y1000', 'G1 X50', 'G1 Y0', 'G1 X0', 'G1 Z-2 F100', 'G1 Y1000 F500', 'G1 X50', 'G1 Y0', 'G1 X0', 'M5', 'M30');
  const an = TL.analyze(text);
  assert.strictEqual(an.feedTravel, false); assert.strictEqual(an.safeZ, null);
  assert(/Enter the safe height/.test(TL.plan(an, Y600).errors.join(' ')));
  const r = checkTiling(TL, text, Object.assign({ safeZ: 10, plungeFrom: 10 }, Y600));
  assert(/Z-1\b/.test(r.tiles[1].made.gcode) && /Z-2\b/.test(r.tiles[1].made.gcode), 'both passes are in tile 2');
  // the same, but it comes back up to the first depth: still in the material
  assert.strictEqual(TL.analyze(text.replace('M5\n', 'G1 Z-1\nG1 Y500\nM5\n')).feedTravel, false);
  // a slope: its highest point is a cut, not a height to travel at
  assert.strictEqual(TL.analyze(J('G21 G90', 'G1 Z-1 F100', 'G1 X0 Y0', 'G1 Y500 Z0', 'G1 Y1000 Z-1', 'M30')).safeZ, null);
  assert.strictEqual(TL.analyze(J('G21 G90', 'G0 X0 Y0', 'G0 Z2', 'G1 Y20 Z-6 F100', 'G1 Y1000', 'G0 Z2', 'M30')).safeZ, 2, 'a ramp in from a height it came to with a rapid is fine');
  // zero on the spoilboard: the first pass is above Z 0
  const up = TL.analyze(text.replace(/Z-1/g, 'Z10').replace(/Z-2/g, 'Z5'));
  assert.strictEqual(up.feedTravel, false); assert.strictEqual(up.safeZ, null);
});

test('a first move with X, Y and Z together still lifts first', () => {
  const text = J('G21 G90', 'M3 S1000', 'G0 X10 Y10 Z15', 'G1 Z-2 F100', 'G1 Y1000 F500', 'G0 Z15', 'M5', 'M30');
  checkTiling(TL, text, Y600);
  gOf(text, Y600).forEach((t) => assert(t.indexOf('G0 Z15') > 0 && t.indexOf('G0 Z15') < t.findIndex((l) => /^G0 X/.test(l)), t.join(' | ')));
});

test('a program that starts with one rapid and travels with feed moves is tiled', () => {
  const text = J('G21 G90', 'G0 X0 Y0', 'G0 Z15', 'M3 S1000', 'G1 Z5 F1000', 'G1 Z-2 F300', 'G1 Y1000 F900', 'G1 Z15 F1000', 'G1 X50', 'G1 Z-2 F300', 'G1 Y0 F900', 'G1 Z15', 'M5', 'M30');
  const r = checkTiling(TL, text, Y600);
  assert.strictEqual(r.an.safeZ, 15); assert.strictEqual(r.an.feedTravel, true);
  // two cutting heights with rapids all through: the upper one is a cut, not travel
  assert.strictEqual(TL.analyze(J('G21 G90', 'M4 S500', 'G0 X0 Y0 Z10', 'G1 Y100 F900', 'G0 Z5', 'G1 X50', 'G0 Z10', 'G0 X90', 'G1 Y0', 'M5')).feedTravel, false);
});

test('a tool that is left out leaves nothing behind: no length, no spindle on a line with G54, no lift', () => {
  const text = J('G21 G90', 'T1 M6', 'M3 S9000', 'G0 G43 H1 Z15', 'G0 X0 Y0', 'G1 Z-1 F100', 'G1 Y100 F500', 'G0 Z15', 'M5', 'G53 G0 Z0',
    'G17 T2 M6', 'G54 M3 S5000', 'G0 G43 H2 Z15', 'G0 X0 Y0', 'G1 Z-1 F100', 'G1 Y1000 F500', 'G0 Z15', 'M5', 'T3 M6', 'G55', 'G54 M3 S7000', 'G0 G43 H3 Z15', 'G0 X0 Y50', 'G1 Z-1 F100', 'G1 Y60', 'G0 Z15', 'M5', 'M30').replace('G55\n', '');
  checkTiling(TL, text, Y600);
  const t2 = gOf(text, Y600)[1];
  assert(!t2.some((l) => /H1|H3|S9000|S7000|T1|T3/.test(l)), t2.join(' | '));
  assert(t2.includes('G54'), 'the work offset on the same line is kept');
  assert(t2.includes('G43 H2'));
  assert(t2.indexOf('G0 Z15') > t2.indexOf('G43 H2'), 'no lift before the tool is there');
  // a length set with the first tool and used on: put back after the tool change
  const on = J('G21 G90', 'T1 M6', 'G43 H1', 'G0 Z15', 'G0 X0 Y900', 'G1 Z-1 F100', 'G1 Y1000', 'G0 Z15', 'T2 M6', 'G0 Z15', 'G0 X0 Y0', 'G1 Z-1 F100', 'G1 Y1000', 'G0 Z15', 'M30');
  checkTiling(TL, on, Y600);
  const o1 = gOf(on, Y600)[0]; assert.strictEqual(o1[o1.indexOf('T2 M6') + 1], 'G43 H1');
  assert(!gOf(on.replace('T2 M6', 'G49\nT2 M6'), Y600)[0].includes('G43 H1'), 'switched off before: not put back');
});

test('coolant is on at every cut that had it, also when it was switched on before or with a tool that is left out', () => {
  const before = J('G21 G90', 'M8', 'T1 M6', 'M3 S1000', 'G0 Z15', 'G0 X0 Y0', 'G1 Z-1 F100', 'G1 Y1000 F500', 'G0 Z15', 'M9', 'M5', 'M30');
  checkTiling(TL, before, Y600);
  gOf(before, Y600).forEach((t) => assert(t.indexOf('M8') > 0 && t.indexOf('M8') < t.findIndex((l) => /^G1 Z/.test(l))));
  const skipped = J('G21 G90', 'T1 M6', 'M3 S1000', 'M7', 'G0 Z15', 'G0 X0 Y900', 'G1 Z-1 F100', 'G1 Y1000 F500', 'G0 Z15', 'T2 M6', 'G0 Z15', 'G0 X0 Y0', 'G1 Z-1 F100', 'G1 Y1000 F500', 'G0 Z15', 'M9', 'M5', 'M30');
  checkTiling(TL, skipped, Y600);
  const t1 = gOf(skipped, Y600)[0]; assert.strictEqual(t1.filter((l) => l === 'M7').length, 1);
  const off = gOf(skipped.replace('T2 M6', 'M9\nT2 M6'), Y600)[0]; assert(!off.includes('M7'), 'switched off again before: not put back');
});

test('the last lift comes before a closing %, not after it', () => {
  const g = gOf(J('%', 'G21 G90', 'G0 Z15', 'G0 X0 Y0', 'G1 Z-2 F100', 'G1 Y1000 F500', '%'), Y600)[0];
  assert.deepStrictEqual(g.slice(-2), ['G0 Z15', '%']); assert.strictEqual(g[0], '%');
});

test('marks: a tile with nothing to cut still makes the marks for the next one, with the spindle on', () => {
  const text = J('G21 G90', 'T1 M6', 'M3 S9000', 'G0 Z15', 'G0 X10 Y10', 'G1 Z-5 F100', 'G0 Z15', 'G0 X10 Y1900', 'G1 Z-5 F100', 'G0 Z15', 'M5', 'M30');
  const s = { axis: 'y', tileLength: 600, marks: true, markA: 0, markB: 50, markZ: -1 };
  const r = tiles(text, s);
  assert.deepStrictEqual(plain(r.pl.tiles.map((t) => [t.empty, t.marksOnly])), [[false, false], [false, true], [false, true], [false, false]]);
  assert.deepStrictEqual(plain(r.out.map((t) => t.stats.marks)), [2, 2, 2, 0]);
  r.out.slice(0, 3).forEach((t, k) => {
    const T = run(t.gcode), cuts = T.points.filter((p) => !p.rapid && p.z < 0);
    assert.deepStrictEqual(T.errors, []); assert(cuts.length && cuts.every((p) => p.spindle === 3), 'spindle on in tile ' + (k + 1));
    assert(T.final.spindle === 0 && T.final.pos[2] === 15);
    // each mark is where the next tile says it is
    r.pl.tiles[k + 1].arrive.forEach((m) => assert(cuts.some((p) => Math.hypot(p.x - m[0], p.y - r.pl.step - m[1]) < 0.01), 'mark for tile ' + (k + 2)));
  });
  assert.deepStrictEqual(plain(tiles(text, { axis: 'y', tileLength: 600 }).pl.sections.map((x) => Object.keys(x).length)), [1, 0, 0, 1], 'without marks those tiles stay empty');
});

test('zero: always in mm, and in the work offset the program uses', () => {
  assert.strictEqual(TL.zeroCommand(null, 10, 10.5), 'G21 G10 L20 P0 X10 Y10.5');
  assert.strictEqual(TL.zeroCommand(54, 0, 0), 'G21 G54 G10 L20 P1 X0 Y0');
  assert.strictEqual(TL.zeroCommand(55, -1.25, 3), 'G21 G55 G10 L20 P2 X-1.25 Y3');
  assert.strictEqual(TL.zeroCommand(59, 1, 1), 'G21 G59 G10 L20 P6 X1 Y1');
  assert.strictEqual(TL.zeroCommand(59.3, 1, 1), 'G21 G59.3 G10 L20 P9 X1 Y1');
  assert.strictEqual(TL.zeroCommand('54; M3', 1, 1), 'G21 G10 L20 P0 X1 Y1', 'nonsense from saved settings is not sent');
  assert.strictEqual(TL.analyze('G21 G90 G55\nG0 X0 Y0\nG1 Y50 F100\n').wcs, 55);
  assert.strictEqual(TL.analyze('G21 G90\nG0 X0 Y0\nG1 Y50 F100\n').wcs, null);
  assert.strictEqual(TL.offsetMatches(55, 'G54'), false); assert.strictEqual(TL.offsetMatches(55, 'G55'), true);
  assert.strictEqual(TL.offsetMatches(null, 'G56'), true); assert.strictEqual(TL.offsetMatches(55, undefined), true);
});

test('marks and heights of another job are not used again; the rest of the settings is', () => {
  const s = () => TL.normalizeSettings({ axis: 'x', tileLength: 750, overlap: 20, safeZ: 12, plungeFrom: 2, plungeFeed: 300, marks: true, markA: 0, markB: 250, markZ: -0.3 });
  const gone = Object.assign(plain(s()), { safeZ: null, plungeFrom: null, plungeFeed: null, markA: null, markB: null, markZ: null });
  assert.deepStrictEqual(plain(TL.forProgram(s(), { path: 'a/x.nc', name: 'x.nc' }, { path: 'a/x.nc', name: 'x.nc' })), plain(s()));
  assert.deepStrictEqual(plain(TL.forProgram(s(), { path: 'Tiles/n/n.nc', name: 'n.nc' }, { path: null, name: 'n.nc' })), plain(s()), 'a program that is not stored goes by its name');
  assert.deepStrictEqual(plain(TL.forProgram(s(), { path: 'b/x.nc', name: 'x.nc' }, { path: 'a/x.nc', name: 'x.nc' })), gone);
  [undefined, null, 5, {}].forEach((j) => assert.deepStrictEqual(plain(TL.forProgram(s(), j, { path: 'a/x.nc', name: 'x.nc' })), gone));
});

// ---------- settings, names, machine ----------
test('settings: empty, old and nonsense saved settings load with safe defaults', () => {
  const d = { axis: 'y', tileLength: null, overlap: 0, safeZ: null, plungeFrom: null, plungeFeed: null, skipUnusedTools: true, marks: false, markA: null, markB: null, markZ: null, pins: false, markSize: null, bitSize: null, evenTiles: false, wholeParts: true, zero: null };
  assert.deepStrictEqual(plain(TL.normalizeSettings(undefined)), d);
  assert.deepStrictEqual(plain(TL.normalizeSettings({})), d);
  assert.deepStrictEqual(plain(TL.normalizeSettings('x')), d);
  assert.deepStrictEqual(plain(TL.normalizeSettings({ axis: 7, tileLength: 'abc', overlap: -5, safeZ: {}, marks: 'yes', skipUnusedTools: 0, session: { a: 1 } })), Object.assign({}, d, { skipUnusedTools: true }));
  assert.deepStrictEqual(plain(TL.normalizeSettings({ axis: 'x', tileLength: '750.5', overlap: 20, safeZ: 12, plungeFrom: 2, plungeFeed: 300, skipUnusedTools: false, marks: true, markA: 0, markB: '250', markZ: -0.3 })),
    { axis: 'x', tileLength: 750.5, overlap: 20, safeZ: 12, plungeFrom: 2, plungeFeed: 300, skipUnusedTools: false, marks: true, markA: 0, markB: 250, markZ: -0.3, pins: false, markSize: null, bitSize: null, evenTiles: false, wholeParts: true, zero: null }, 'settings of 0.2 load unchanged, with everything new at its off default');
  assert.deepStrictEqual(plain(TL.normalizeSettings({ pins: 1, markSize: 'x', bitSize: [], evenTiles: 'on' })), d);
  assert.deepStrictEqual(plain(TL.normalizeSettings({ pins: true, markSize: 8, bitSize: '6.35', evenTiles: true })), Object.assign({}, d, { pins: true, markSize: 8, bitSize: 6.35, evenTiles: true }));
});

test('names: tile file names keep the extension and do not pile up', () => {
  assert.strictEqual(TL.tileName('sign.nc', 0, 3), 'sign_tile1of3.nc');
  assert.strictEqual(TL.tileName('folder/My Sign.gcode', 2, 3), 'My Sign_tile3of3.gcode');
  assert.strictEqual(TL.tileName('sign_tile1of3.nc', 1, 4), 'sign_tile2of4.nc');
  assert.strictEqual(TL.tileName('noext', 0, 2), 'noext_tile1of2.nc');
  assert.strictEqual(TL.tileName('', 0, 2), 'program_tile1of2.nc');
});

test('machine: travel and laser mode are read from the firmware, and a tile that does not fit is named', () => {
  const fw = TL.parseFirmware({ settings: { 22: { value: '11' }, 23: { value: '0' }, 130: { value: '855' }, 131: { value: '1250' }, 32: { value: '0' } } });
  assert.deepStrictEqual(plain(fw.travel), [855, 1250]);
  assert.deepStrictEqual(plain(fw.range), [[-855, 0], [-1250, 0]]);
  assert.strictEqual(fw.laser, false);
  assert.deepStrictEqual(plain(TL.parseFirmware({ settings: { $22: 9, $23: 3, $130: 300, $131: '400', $32: 1 } })), { loaded: true, travel: [300, 400], range: [[0, 300], [0, 400]], laser: true });
  assert.deepStrictEqual(plain(TL.parseFirmware({ settings: { 22: { value: '1' }, 23: { value: '0' }, 130: { value: '855' }, 131: { value: '1250' } } }).range), [null, null], 'without "set origin" the range is not known');
  assert.deepStrictEqual(plain(TL.parseFirmware(null)), { loaded: false, travel: [null, null], range: [null, null], laser: false });
  assert.deepStrictEqual(plain(TL.vec('-850.5,-1240,-3')), [-850.5, -1240, -3]);
  assert.strictEqual(TL.vec('abc'), null);
  assert.deepStrictEqual(plain(TL.travelProblems([0, 0], [300, 800], [-850, -1240, 0], fw.range)), [], 'fits');
  assert.deepStrictEqual(plain(TL.travelProblems([-10, 0], [300, 800], [-850, -700, 0], fw.range)), ['X goes 5.0 mm past the low end of the travel', 'Y goes 100.0 mm past the high end of the travel'].map((s) => s.replace('.0', '')));
  assert.deepStrictEqual(plain(TL.travelProblems([0, 0], [300, 800], null, fw.range)), [], 'no position: nothing is claimed');
});

// ---------- drilling cycles ----------
test('drilling: every supported cycle, in mm and inches, is drilled by one tile only, also in the overlap', () => {
  for (const inch of [false, true]) for (const s of [{ axis: 'y', tileLength: 800 }, { axis: 'y', tileLength: 820, overlap: 20 }, { axis: 'x', tileLength: 130, overlap: 10 }]) {
    const text = P.drilling({ inch }), r = checkTiling(TL, text, s);
    const key = (p) => p.hole.map((v) => v.toFixed(1)).join();
    const want = new Set(r.O.points.filter((p) => p.hole).map(key)), got = {};
    assert.strictEqual(want.size, 18);
    r.tiles.forEach((t, k) => { const mine = new Set(); t.tFeed.forEach((p) => { for (const h of want) { const [x, y] = h.split(',').map(Number); if (Math.hypot(p.x - x, p.y - y) < 0.1) mine.add(h); } }); mine.forEach((h) => { got[h] = (got[h] || 0) + 1; }); });
    want.forEach((h) => assert.strictEqual(got[h], 1, 'hole ' + h + ' is drilled ' + got[h] + ' times'));
  }
});

test('drilling: the moves of a cycle are the ones the controller makes, and the heights are read from them', () => {
  const text = 'G21 G90\nM3 S1000\nG0 X0 Y0\nG0 Z10\nG99 G83 X5 Y1000 Z-5 R2 Q3 F100\nG80\nG0 Z10\nM5\nM30\n';
  const an = TL.analyze('G21 G90\nG0 Z10\nG0 X0 Y0\nG1 Z-1 F100\nG0 Z10\n' + text), all = 'G21 G90\nG0 Z10\nG0 X0 Y0\nG1 Z-1 F100\nG0 Z10\n' + text;
  assert.strictEqual(an.safeZ, 10); assert.strictEqual(an.zCutMin, -5);
  const pl = TL.plan(an, { axis: 'y', tileLength: 600 }), g = codeLines(TL.generate(all, an, pl, 1).gcode);
  const at = g.indexOf('G0 X5 Y400');
  assert(at > 0, g.join(' | '));
  assert.deepStrictEqual(g.slice(at + 1, at + 9), ['G1 Z2 F100', 'G1 Z-1', 'G0 Z2', 'G0 Z-0.5', 'G1 Z-4', 'G0 Z2', 'G0 Z-3.5', 'G1 Z-5']);
  assert(!/G83|P|Q/.test(g.join('')), 'no cycle words are left');
  assert.throws(() => TL.analyze('G21 G90 G0 Z5\nG0 X0 Y0\nG83 X1 Y1 Z-5 R2 F100\n'), /needs Q/);
  assert.throws(() => TL.analyze('G21 G90 G0 Z5\nG0 X0 Y0\nG81 X1 Y1 Z-5 R2 L3 F100\n'), /repeated/);
  assert.throws(() => TL.analyze('G21 G90 G0 Z5\nG0 X0 Y0\nG81 X1 Y1 Z-5 R2\n'), /without a feed/);
  assert.throws(() => TL.analyze('G21 G90 G0 Z5\nG0 X0 Y0\nG83 X1 Y1 Z-5 R2 Q0.0001 F100\n'), /too small/);
});

// ---------- lining up ----------
test('turn: a turned tile cuts what the program cuts once it is turned back, arcs, drilling and marks included', () => {
  const marks = { axis: 'y', tileLength: 800, overlap: 20, marks: true, markA: 10, markB: 290, markZ: -0.5 };
  checkTiling(TL, P.sign({ arcsInVerticalPlane: true, park: true }), marks, { turn: 0.02 });
  checkTiling(TL, P.sign(), Object.assign({}, marks, { axis: 'x', tileLength: 130, markA: 5, markB: 1900 }), { turn: -0.013 });
  checkTiling(TL, P.drilling(), Object.assign({}, marks, { markSize: 8, bitSize: 6, markA: -20, markB: 320 }), { turn: 0.03 });
  checkTiling(TL, P.incremental(), Object.assign({}, marks, { markB: 100 }), { turn: -0.05 });
  for (let seed = 1; seed <= 12; seed++) {
    const axis = seed % 2 ? 'y' : 'x', prog = P.random(seed + 7000, axis);
    try { checkTiling(TL, prog.text, Object.assign({}, marks, { axis, tileLength: 400 + seed * 9, markA: -30, markB: 330 }), { turn: (seed - 6.5) / 130 }); }
    catch (e) { e.message = 'seed ' + seed + ': ' + e.message; throw e; }
  }
});

test('turn: tile, zero and board agree: found marks and every cut land where the board really is', () => {
  // the board lies at a real place on the machine: turned by 0.7 degrees, with mark A at -500, -1200
  const text = P.sign(), an = TL.analyze(text), pl = TL.plan(an, { axis: 'y', tileLength: 800, overlap: 20, marks: true, markA: 10, markB: 290, markZ: -0.5 });
  const turn = 0.7 * Math.PI / 180, A0 = pl.tiles[0].marks[0], c = Math.cos(turn), s = Math.sin(turn);
  const board = (p) => [-500 + c * (p[0] - A0[0]) - s * (p[1] - A0[1]), -1200 + s * (p[0] - A0[0]) + c * (p[1] - A0[1])];   // program point -> machine
  const A = board(pl.tiles[0].marks[0]), B = board(pl.tiles[0].marks[1]);
  const L = TL.lineUp(pl.tiles[1].arrive, A, B);
  assert.strictEqual(L.error, null); near(L.turn, turn); near(L.stretch, 0);
  const T = run(TL.generate(text, an, pl, 1, L.turn).gcode), O = run(text), wco = [A[0] - pl.tiles[1].arrive[0][0], A[1] - pl.tiles[1].arrive[0][1]];
  const { grid } = require('./sim.cjs');
  const cuts = grid(O.points.filter((p) => !p.rapid).map((p) => { const q = board([p.x, p.y]); return { x: q[0], y: q[1] }; }), 0.5);
  let n = 0;
  T.points.filter((p) => !p.rapid && isFinite(p.x) && Math.hypot(p.x - 10, p.y - 790) > 1 && Math.hypot(p.x - 290, p.y - 790) > 1).forEach((p) => { const q = [p.x + wco[0], p.y + wco[1]]; const m = pl.tiles[1].marks.some((k) => { const b = board(k); return Math.hypot(b[0] - q[0], b[1] - q[1]) < 0.01; }); if (!m) { n++; assert(cuts.near(q[0], q[1], 0.07, () => true), 'cut at ' + q + ' is not on the board'); } });
  assert(n > 5000);
});

test('turn: the range of a turned arc is told right, so the travel check is right', () => {
  // the arc starts 1.5 degrees after the point furthest in X; turned back by 2.9 degrees it goes over that point
  const p = (d) => 'X' + (500 * Math.cos(d * Math.PI / 180)).toFixed(4) + ' Y' + (1000 + 500 * Math.sin(d * Math.PI / 180)).toFixed(4);
  const text = 'G21 G90\nG0 Z10\nM3 S1000\nG0 X0 Y0\nG1 Z-1 F100\nG0 Z10\nG0 ' + p(1.5) + '\nG1 Z-1\nG3 ' + p(60) + ' R500 F500\nG0 Z10\nM5\nM30\n';
  checkTiling(TL, text, { axis: 'y', tileLength: 900, marks: true, markA: 0, markB: 300, markZ: -0.5 }, { turn: -2.9 * Math.PI / 180 });
});

test('turn: positions that cannot be right are refused', () => {
  const arrive = [[10, 10], [290, 10]];
  assert(/280 mm apart/.test(TL.lineUp(arrive, [0, 0], [270, 0]).error));
  assert(/apart/.test(TL.lineUp(arrive, [0, 0], [0, 0]).error));
  assert(/apart/.test(TL.lineUp(arrive, [NaN, 0], [280, 0]).error));
  assert(/turned/.test(TL.lineUp(arrive, [0, 0], [280 * Math.cos(0.06), 280 * Math.sin(0.06)]).error));
  assert(/turned/.test(TL.lineUp(arrive, [280, 0], [0, 0]).error), 'A and B the wrong way round');
  assert.strictEqual(TL.lineUp(arrive, [5, 5], [285.3, 7]).error, null);
});

test('no turn: the tile is written exactly as without lining up', () => {
  const text = P.sign(), an = TL.analyze(text), pl = TL.plan(an, { axis: 'y', tileLength: 800, marks: true, markA: 0, markB: 300, markZ: -0.5 });
  assert.strictEqual(TL.generate(text, an, pl, 1, 0).gcode, TL.generate(text, an, pl, 1).gcode);
});

// ---------- holes and dowel pins ----------
const HOLES = { axis: 'y', tileLength: 800, overlap: 20, markA: -20, markB: 320, markZ: -6, markSize: 10, bitSize: 6 };
test('holes: marks of a given size are bored to that size, no deeper and no wider', () => {
  const r = checkTiling(TL, P.sign(), Object.assign({ marks: true }, HOLES));
  assert.deepStrictEqual(plain(r.pl.bore), { size: 10, bit: 6, r: 2, pitch: 1 });
  r.pl.tiles[0].marks.forEach((m) => {
    const at = r.tiles[0].T.points.filter((p) => !p.rapid && Math.hypot(p.x - m[0], p.y - m[1]) < 2.01);
    near(Math.min(...at.map((p) => p.z)), -6);
    assert(Math.abs(Math.max(...at.map((p) => Math.hypot(p.x - m[0], p.y - m[1]))) - 2) < 0.001, 'the bit goes round at 2 mm');
    const floor = at.filter((p) => p.z < -5.999).map((p) => Math.round(Math.atan2(p.y - m[1], p.x - m[0]) * 4 / Math.PI));
    assert(new Set(floor).size >= 8, 'once all the way round at the bottom');
    at.forEach((p) => assert.strictEqual(p.feed, r.pl.plungeFeed));
  });
  const g = codeLines(r.tiles[0].made.gcode), last = g.map((l) => l.startsWith('G1 X320')).lastIndexOf(true);
  assert.strictEqual(g[last + 1], 'G0 Z15', 'and out of the hole at once');
  // a program that is in the XZ plane when it first cuts
  const xz = 'G21 G90 G18\nG0 Z10\nM3 S1000\nG0 X0 Y0\nG1 Z-1 F100\nG1 Y1500 F500\nG2 X10 Z-1 I5 K0\nG0 Z10\nM5\nM30\n';
  const h = codeLines(checkTiling(TL, xz, Object.assign({ marks: true }, HOLES, { markZ: -1 })).tiles[0].made.gcode);
  assert(h.indexOf('G17') > 0 && h.indexOf('G17') < h.findIndex((l) => /^G3 /.test(l)) && h.lastIndexOf('G18') > h.map((l) => /^G3 /.test(l)).lastIndexOf(true), 'holes are round in XY, and the plane is put back');
  const same = checkTiling(TL, P.sign(), Object.assign({ marks: true }, HOLES, { markSize: 6 }));
  assert.strictEqual(same.pl.bore.r, 0, 'a hole as wide as the bit is one plunge');
});

test('pins: tile 1 also drills the two pin holes, and every later tile lands its holes on them', () => {
  const r = checkTiling(TL, P.sign(), Object.assign({ pins: true }, HOLES, { markZ: -21 }));
  assert.deepStrictEqual(plain(r.pl.tiles[0].marks), [[-20, 10], [320, 10], [-20, 790], [320, 790]]);
  assert.deepStrictEqual(r.tiles.map((t) => t.made.stats.marks), [4, 2, 0]);
  r.pl.tiles.slice(1).forEach((t) => assert.deepStrictEqual(plain(t.arrive), plain(r.pl.tiles[0].marks.slice(0, 2)), 'the holes come to the pins'));
  assert(/13 mm deeper than the deepest cut/.test(r.pl.warnings.join(' ')), r.pl.warnings.join(' '));
  assert.strictEqual(r.tiles[1].made.stats.min[2], -21);
});

test('holes: all are bored by the same tool, also in a tile that tool has nothing else to do in', () => {
  // T1 cuts only in tile 1; T2 cuts everywhere
  const text = ['G21 G90', 'T1 M6', 'M3 S9000', 'G0 Z10', 'G0 X0 Y0', 'G1 Z-2 F100', 'G1 X100 F500', 'G0 Z10', 'M5', 'T2 M6', 'M3 S18000', 'G0 Z10', 'G0 X0 Y0', 'G1 Z-2 F100', 'G1 Y2000 F900', 'G0 Z10', 'M5', 'M30'].join('\n');
  const r = checkTiling(TL, text, Object.assign({ pins: true }, HOLES, { markA: -30, markB: 140 }));
  [0, 1].forEach((k) => {
    const g = codeLines(r.tiles[k].made.gcode), hole = g.findIndex((l) => /^G3 /.test(l));
    assert(g.includes('T1 M6') && hole > g.indexOf('T1 M6') && hole < g.indexOf('T2 M6'), 'tile ' + (k + 1) + ' bores with tool 1');
    assert(g.indexOf('M3 S9000') < hole, 'with its spindle on');
  });
  assert(!codeLines(r.tiles[2].made.gcode).includes('T1 M6'), 'the last tile has no holes to make and leaves tool 1 out');
  checkTiling(TL, text, Object.assign({ marks: true, skipUnusedTools: false }, HOLES, { markA: -30, markB: 140, markZ: -2 }));
});

test('holes: refused or warned about when they cannot be right', () => {
  const an = TL.analyze(P.sign()), plan = (s, o) => TL.plan(an, Object.assign({ pins: true }, HOLES, { markZ: -21 }, s), o), err = (s, o) => plan(s, o).errors.join(' ');
  assert.strictEqual(err({}), '');
  assert(/hole size for the dowel pins/.test(err({ markSize: null })));
  assert(/diameter of the bit/.test(err({ bitSize: null })));
  assert.strictEqual(err({ bitSize: null }, { bitSize: 6 }), '', 'the bit from the tool library');
  assert(/6.35 mm bit cannot make a hole of 6 mm/.test(err({ bitSize: 6.35, markSize: 6 })));
  assert(/between 1 mm and 60 mm/.test(err({ markSize: 80 })));
  assert(/too close/.test(err({ markA: 0, markB: 5 })));
  assert(/laser mode/.test(TL.plan(TL.analyze(P.laser()), Object.assign({ pins: true }, HOLES), { laser: true }).errors.join(' ')));
  assert(/Hole A is where the program cuts/.test(plan({ markA: 5 }).warnings.join(' ')));
  assert(!/where the program cuts/.test(plan({}).warnings.join(' ')));
  assert(/deeper than the deepest cut/.test(TL.plan(an, Object.assign({ marks: true }, HOLES, { markZ: -21 })).errors.join(' ')), 'marks without pins still stay above the deepest cut');
});

// ---------- equal tiles, axis, units, tools ----------
test('equal tiles: all the same length in whole millimetres, never longer than asked, and nothing is left out', () => {
  const an = TL.analyze(P.sign());
  let pl = TL.plan(an, { axis: 'y', tileLength: 800, evenTiles: true });
  assert.deepStrictEqual([pl.n, pl.length, pl.step], [3, 667, 667]);
  pl = TL.plan(an, { axis: 'y', tileLength: 800, overlap: 20, evenTiles: true });
  assert.deepStrictEqual([pl.n, pl.length, pl.step], [3, 680, 660]);
  for (let L = 101; L < 2100; L += 37.3) for (const ov of [0, 7.5, 40]) {
    const q = TL.plan(an, { axis: 'y', tileLength: L, overlap: ov, evenTiles: true });
    if (!q.ok) continue;
    assert(q.length <= L + 1e-9 && q.tiles[q.n - 1].hi >= 2000 - 1e-6 && q.tiles[q.n - 1].lo < 2000, JSON.stringify([L, ov, q.n, q.length]));
    assert.strictEqual(q.n, TL.plan(an, { axis: 'y', tileLength: L, overlap: ov }).n, 'as many tiles as before');
  }
  checkTiling(TL, P.sign(), { axis: 'y', tileLength: 800, overlap: 20, evenTiles: true });
});

test('axis, tool library and units', () => {
  const an = TL.analyze(P.sign());                                // 300 x 2000
  assert.strictEqual(TL.chooseAxis(an, [855, 1250], 'x'), 'y', 'only Y is longer than the travel');
  assert.strictEqual(TL.chooseAxis(an, [200, 1250], 'x'), 'x', 'both are: as asked');
  assert.strictEqual(TL.chooseAxis(an, [null, null], 'x'), 'x', 'travel not known: as asked');
  const lib = [{ toolId: null, toolNumber: 1, diameter: 3 }, { toolId: 1, toolNumber: 9, diameter: 6 }, { toolId: 2, toolNumber: null, diameter: 0 }, null];
  assert.strictEqual(TL.toolDiameter(lib, 1), 6); assert.strictEqual(TL.toolDiameter(lib, 9), null, 'the number of a slot is not used when the tool has its own number');
  assert.strictEqual(TL.toolDiameter(lib, 2), null); assert.strictEqual(TL.toolDiameter('x', 1), null); assert.strictEqual(TL.toolDiameter(lib, null), null);
  assert.strictEqual(TL.analyze(P.twoTools()).cutTool, 1); assert.strictEqual(an.cutTool, null);
  assert.strictEqual(TL.len(25.4), '25.4 mm');
  try { TL.setInches(true); assert.strictEqual(TL.len(25.4), '1 in'); assert(/at least 0.3937 in/.test(TL.plan(an, { tileLength: 5 }).errors[0])); } finally { TL.setInches(false); }
  assert.notStrictEqual(TL.hash('a'), TL.hash('b')); assert.strictEqual(TL.hash('abc'), TL.hash('abc'));
});

// ---------- where X0 Y0 is ----------
const ALL = ['fl', 'fc', 'fr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
test('work zero: every side, corner and the centre of the area a tile cuts, along X and Y', () => {
  const an = TL.analyze(P.sign());                                // 300 x 2000 from 0,0
  const at = (zero, o) => plain(TL.plan(an, Object.assign({ axis: 'y', tileLength: 800, zero }, o)).zero);
  assert.deepStrictEqual(ALL.map((z) => at(z)), [[0, 0], [150, 0], [300, 0], [0, 400], [150, 400], [300, 400], [0, 800], [150, 800], [300, 800]]);
  assert.deepStrictEqual(ALL.map((z) => at(z, { axis: 'x', tileLength: 100 })), [[0, 0], [50, 0], [100, 0], [0, 1000], [50, 1000], [100, 1000], [0, 2000], [50, 2000], [100, 2000]]);
  assert.deepStrictEqual(at('bc', { evenTiles: true }), [150, 667], 'the length the tiles really have');
  for (const axis of ['x', 'y']) for (const zero of axis === 'x' ? ['mr'] : ['fc', 'br']) checkTiling(TL, P.sign(), { axis, tileLength: axis === 'x' ? 170 : 800, overlap: 20, zero });
});

test('work zero: a program with zero in the middle of the back is brought back onto the machine', () => {
  const moved = TL.generate(P.sign(), TL.analyze(P.sign()), TL.plan(TL.analyze(P.sign()), { axis: 'y', tileLength: 2000, zero: 'bc' }), 0).gcode;
  const an = TL.analyze(moved);
  assert.deepStrictEqual([plain(an.cutMin), plain(an.cutMax)], [[-150, -2000], [150, 0]], 'the test program is like that');
  let r = tiles(moved, { axis: 'y', tileLength: 800 });
  near(r.out[0].stats.min[1], -2000, 'its own zero is far behind tile 1');
  r = tiles(moved, { axis: 'y', tileLength: 800, zero: 'fl' });
  r.out.forEach((o) => assert(o.stats.min[0] >= -0.001 && o.stats.min[1] >= -0.001 && o.stats.max[0] <= 300.001 && o.stats.max[1] <= 800.001, JSON.stringify(o.stats)));
  ['fl', 'mc'].forEach((zero) => checkTiling(TL, moved, { axis: 'y', tileLength: 800, zero }));
});

test('work zero: with marks, pins, a turned board, inches, incremental moves, drilling cycles and a laser', () => {
  const marks = { axis: 'y', tileLength: 800, overlap: 20, marks: true, markA: 10, markB: 290, markZ: -0.5 };
  for (const zero of ['br']) {
    checkTiling(TL, P.sign(), Object.assign({ zero }, marks));
    checkTiling(TL, P.sign(), Object.assign({ zero }, marks), { turn: 0.02 });
    checkTiling(TL, P.incremental(), { axis: 'y', tileLength: 800, zero });
    checkTiling(TL, P.drilling(), { axis: 'y', tileLength: 800, overlap: 20, zero });
    checkTiling(TL, P.laser(), { axis: 'y', tileLength: 800, zero }, { planOpts: { laser: true } });
    checkTiling(TL, P.sign(), { axis: 'y', tileLength: 800, overlap: 20, pins: true, markA: -10, markB: 310, markZ: -12, markSize: 8, bitSize: 6, zero });
  }
  const an = TL.analyze(P.sign()), own = TL.plan(an, marks), pl = TL.plan(an, Object.assign({ zero: 'br' }, marks));
  pl.tiles.forEach((t, k) => t.arrive.forEach((m, j) => { near(m[0], own.tiles[k].arrive[j][0] - 300); near(m[1], own.tiles[k].arrive[j][1] - 800); }));
  assert.deepStrictEqual(plain(pl.tiles.map((t) => t.marks)), plain(own.tiles.map((t) => t.marks)), 'the marks are on the same place of the board');
});

test('work zero: off unless chosen, nonsense is ignored, and it belongs to one program', () => {
  const an = TL.analyze(P.sign()), old = { axis: 'y', tileLength: 800 };
  for (const zero of [undefined, null, '', 'xx', 5, {}, 'constructor', 'toString']) {
    const s = Object.assign({}, old, { zero }), pl = TL.plan(an, s);
    assert.strictEqual(TL.normalizeSettings(s).zero, null);
    assert.deepStrictEqual(plain(pl.zero), [0, 0]);
    assert.strictEqual(TL.generate(P.sign(), an, pl, 1).gcode, TL.generate(P.sign(), an, TL.plan(an, old), 1).gcode);
  }
  assert.strictEqual(TL.forProgram(TL.normalizeSettings({ zero: 'bl' }), { path: 'a.nc' }, { path: 'a.nc' }).zero, 'bl');
  assert.strictEqual(TL.forProgram(TL.normalizeSettings({ zero: 'bl' }), { path: 'a.nc' }, { path: 'b.nc' }).zero, null, 'another program starts with its own zero');
});

// ---------- whole parts ----------
test('whole parts: a disc that does not fit moves to the next tile, with everything inside it, and none is cut in two', () => {
  const r = checkWhole(TL, P.discs(), { axis: 'y', tileLength: 230 });
  assert.deepStrictEqual([r.pl.whole, r.pl.parts, r.pl.splitParts], [true, 108, 0], 'the hole goes with its disc');
  assert.strictEqual(r.pl.tiles.reduce((n, t) => n + t.parts, 0), 108);
  assert.deepStrictEqual(plain(r.pl.tiles.map((t) => [t.parts, t.late])), [[48, 0], [48, 12], [12, 12]]);
  const plainPlan = TL.plan(r.an, { axis: 'y', tileLength: 230 });
  assert(r.an.runs.some((x) => x.min[1] < plainPlan.tiles[1].lo - 1 && x.max[1] > plainPlan.tiles[1].lo + 1), 'without it discs are cut in two');
  checkWhole(TL, P.discs(), { axis: 'x', tileLength: 300, overlap: 15, zero: 'bc' });
});

test('whole parts: all kinds of programs, marks, pins, a turned board, inches and a laser', () => {
  const m = { axis: 'y', tileLength: 800, marks: true, markA: -20, markB: 320, markZ: -0.5 };
  checkWhole(TL, P.sign(), m); checkWhole(TL, P.showpiece(), Object.assign({}, m, { overlap: 20, zero: 'br' }));
  checkWhole(TL, P.showpiece(), { axis: 'y', tileLength: 700, pins: true, markA: -20, markB: 320, markZ: -20, markSize: 8, bitSize: 6 });
  checkWhole(TL, P.twoTools(), { axis: 'y', tileLength: 800 }); checkWhole(TL, P.drilling(), { axis: 'y', tileLength: 500, overlap: 20 });
  checkWhole(TL, P.incremental(), { axis: 'y', tileLength: 800 }, { planOpts: { grid: 25.4 / 16 } });
  checkWhole(TL, P.laser(), { axis: 'y', tileLength: 800 }, { planOpts: { laser: true } });
  const an = TL.analyze(P.showpiece()), pl = TL.plan(an, Object.assign({ wholeParts: true }, m)), t0 = run(TL.generate(P.showpiece(), an, pl, 1).gcode), t1 = run(TL.generate(P.showpiece(), an, pl, 1, 0.02).gcode), A = pl.tiles[1].arrive[0];
  assert.strictEqual(t0.points.length > 100, true);
  const end = (T) => [T.final.pos[0] - A[0], T.final.pos[1] - A[1]], e0 = end(t0), e1 = end(t1);
  near(Math.round((Math.cos(0.02) * e0[0] - Math.sin(0.02) * e0[1] - e1[0]) * 1000) / 1000, 0); near(Math.round((Math.sin(0.02) * e0[0] + Math.cos(0.02) * e0[1] - e1[1]) * 1000) / 1000, 0);
  for (let seed = 1; seed <= 8; seed++) checkWhole(TL, P.random(seed, seed % 2 ? 'y' : 'x').text, { axis: seed % 2 ? 'y' : 'x', tileLength: 160 + 40 * seed, overlap: (seed % 3) * 8 });
});

test('whole parts: what touches is one part, bit included, and the order in a place is kept', () => {
  const sq = (x, y, w, h, z) => 'G0 X' + x + ' Y' + y + '\nG1 Z' + z + ' F300\nG1 X' + (x + w) + ' F1000\nG1 Y' + (y + h) + '\nG1 X' + x + '\nG1 Y' + y + '\nG0 Z5\n';
  const two = 'G21 G90\nG0 Z5\n' + sq(0, 0, 50, 50, -2) + sq(55, 0, 50, 50, -2) + 'M30\n', an = TL.analyze(two);
  const parts = (d) => TL.findParts(an, 0, 60, { other: d, tools: {} }).parts.length;
  assert.deepStrictEqual([parts(3), parts(4.9), parts(6)], [2, 2, 1], 'cuts 5 mm apart touch with a 6 mm bit');
  assert.strictEqual(TL.findParts(an, 0, 60, { other: 6, tools: {} }).parts[0].split, true, 'together too long for a tile: split');
  // a shallow pocket that would move to tile 2 is under a long deep cut: it must not be cut after it
  const under = 'G21 G90\nG0 Z5\n' + sq(80, 0, 40, 10, -1) + 'G0 X0 Y5\nG1 Z-5 F300\nG1 X300 F1000\nG0 Z5\nM30\n', r = checkWhole(TL, under, { axis: 'x', tileLength: 100, bitSize: 3 });
  assert.strictEqual(r.pl.splitParts, 1);
});

test('whole parts: on unless switched off, tiles never longer than asked, and older tiles are planned as they were', () => {
  assert.strictEqual(TL.normalizeSettings({}).wholeParts, true); assert.strictEqual(TL.normalizeSettings({ wholeParts: false }).wholeParts, false);
  const an = TL.analyze(P.discs());
  for (let L = 60; L < 460; L += 23.7) for (const overlap of [0, 12]) { const pl = planReal(an, { axis: 'y', tileLength: L, overlap }); if (pl.ok) { pl.tiles.forEach((t) => assert(t.hi - t.lo <= L + 1e-6)); if (pl.whole) pl.tiles.slice(1).forEach((t) => near(t.shift, Math.round(t.shift), 'whole millimetres')); } }
  const one = planReal(an, { axis: 'y', tileLength: 500 }); assert.deepStrictEqual([one.n, one.whole], [1, false]);
});

test('check: finds a tile with a cut left out, too deep, too low, outside the tile, or with the spindle on', () => {
  const text = P.discs(), an = TL.analyze(text), pl = TL.plan(an, { axis: 'y', tileLength: 230, wholeParts: true }), codes = pl.tiles.map((t, k) => TL.generate(text, an, pl, k).gcode);
  assert.strictEqual(TL.audit(text, an, pl, codes).ok, true);
  const bad = (fn, re) => { const c = codes.slice(); c[1] = fn(c[1]); const a = TL.audit(text, an, pl, c); assert.strictEqual(a.ok, false); assert(a.checks.some((x) => !x.ok && re.test(x.text)), JSON.stringify(a.checks)); };
  bad((g) => g.replace(/^G2 .*\n/m, ''), /less than the program/); bad((g) => g.replace('Z-6', 'Z-9'), /Tile 2 would cut deeper/);
  bad((g) => g.replace('M5', 'G0 X900\nG0 Z1\nG0 X0\nG0 Z15\nM5'), /travel too low/); bad((g) => g.replace('M5', 'G0 Y900\nM5'), /outside the tile/); bad((g) => g.replace('M5\n', ''), /spindle or laser on/);
});

test('AI: only settings of the window are taken, never lower, faster, too long or nonsense', () => {
  const an = TL.analyze(P.sign()), s = { axis: 'y', tileLength: 800 }, o = { travel: [855, 1250] };
  const go = (setting, value) => TL.takeChanges(an, s, o, [{ setting, value, why: 'x' }]);
  [['tileLength', '1300'], ['tileLength', 'abc'], ['tileLength', '5'], ['safeZ', '14'], ['plungeFrom', '4'], ['plungeFeed', '900'], ['plungeFeed', '0'], ['axis', 'z'], ['zero', 'constructor'], ['wholeParts', 'maybe'], ['overlap', '-1'], ['overlap', '600'],
    ['markZ', '-50'], ['skip', '1'], ['__proto__', '1'], ['tileLength', '1e3'], ['session', '{}']].forEach(([k, v]) => { const r = go(k, v); assert.deepStrictEqual([r.taken.length, r.refused.length], [0, 1], k + ' ' + v); assert.deepStrictEqual(plain(r.settings), plain(TL.normalizeSettings(s))); });
  [['tileLength', '1000', 1000], ['safeZ', '20', 20], ['plungeFrom', '6', 6], ['plungeFeed', '150', 150], ['zero', 'bc', 'bc'], ['wholeParts', 'false', false], ['overlap', '10', 10]].forEach(([k, v, w]) => { const r = go(k, v); assert.strictEqual(r.settings[k], w); assert.strictEqual(r.taken.length, 1); });
  [null, 'x', {}, [null, 5, {}, { setting: 3 }]].forEach((c) => assert.strictEqual(TL.takeChanges(an, s, o, c).taken.length, 0));
  assert.strictEqual(go('tileLength', '800').taken.length, 0, 'no change is no change');
});

// ---------- the plugin files ----------
test('files: one version everywhere, and the manifest matches the code', () => {
  const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin', 'manifest.json'), 'utf8'));
  const INDEX = fs.readFileSync(path.join(ROOT, 'plugin', 'index.js'), 'utf8');
  const README = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const REGISTRY = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'registry-entry.json'), 'utf8'));
  const NOTES = fs.readFileSync(path.join(ROOT, 'latest_release.md'), 'utf8');
  assert(/^\d+\.\d+\.\d+(-beta\.\d+)?$/.test(MANIFEST.version));
  assert(README.includes('**Version ' + MANIFEST.version + '**'), 'README names the version');
  assert.strictEqual(REGISTRY.version, MANIFEST.version);
  assert.strictEqual(REGISTRY.id, MANIFEST.id);
  assert.deepStrictEqual(REGISTRY.platforms, MANIFEST.platforms);
  assert.strictEqual(MANIFEST.id, 'community.tiling');
  assert(HTML.includes("var PLUGIN_ID = '" + MANIFEST.id + "'"), 'the window uses the manifest id');
  assert(INDEX.includes("'" + MANIFEST.toolMenu[0].label + "'"));
  assert(!/(ctx|pluginContext)\.log\(/.test(INDEX), 'no logging through the plugin context: it crashes the packaged app');
  assert(fs.existsSync(path.join(ROOT, 'plugin', MANIFEST.icon)) && fs.existsSync(path.join(ROOT, 'plugin', MANIFEST.configUi)) && fs.existsSync(path.join(ROOT, 'plugin', MANIFEST.entry)));
  assert(NOTES.startsWith("## What's Changed\n"), 'release notes are in ncSender\'s format');
  NOTES.split('\n').filter((l) => l.startsWith('- ')).forEach((l) => assert(/^- \*\*[^*]+\*\*: .+\.$/.test(l), 'release note line: ' + l));
  assert(!/`/.test(NOTES), 'no backticks in the release notes');
  assert(NOTES.trim().endsWith('(https://raw.githubusercontent.com/Gedas-dev/ncsender-plugin-tiling/v' + MANIFEST.version + '/docs/window.gif)'), 'the animation is taken from this version\'s tag');
  [...README.matchAll(/\]\((docs\/[^)]+|plugin\/[^)]+|LICENSE)\)|src="([^"]+)"/g)].forEach((m) => assert(fs.existsSync(path.join(ROOT, m[1] || m[2])), 'README names a file that exists: ' + (m[1] || m[2])));
});

test('buttons: Close is at the top right, always there, and every button has the one standard size', () => {
  const style = /<style>[\s\S]*?<\/style>/.exec(HTML)[0];
  assert(/<div class="tl-head">[\s\S]*?<button type="button" class="tl-btn" id="tl-close">Close<\/button>\s*<\/div>/.test(HTML), 'Close is the last thing in the top bar');
  assert.strictEqual((HTML.match(/>Close<\/button>/g) || []).length, 1, 'and the only Close');
  assert(/#tl-root \.tl-head \{ position: sticky; top: 0;/.test(style), 'the top bar stays in view');
  assert(/\n  #tl-root \.tl-btn \{ padding: 10px 16px; font: inherit; font-size: \.92rem;/.test(style), 'the standard button, the same as in Shelly Dust & Vacuum');
  const rules = [...style.matchAll(/([^{}]*\.tl-btn[^{}]*|[^{}]*tl-close[^{}]*)\{([^}]*)\}/g)].filter((m) => m[1].trim() !== '#tl-root .tl-btn');
  // ncSender's rule for buttons in a plugin dialog is stronger than one class: without the id every button is painted in the accent colour
  style.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => /^ {2,4}[.#][^{]*\{/.test(l)).forEach((l) => l.slice(0, l.indexOf('{')).split(',').forEach((q) => assert(/#tl-root/.test(q), 'a rule without #tl-root: ' + q)));
  assert(rules.length >= 2);
  rules.forEach((m) => assert(!/padding|font-size|height|width/.test(m[2]), 'no button has a size of its own: ' + m[1].trim()));
});

test('files: the window only talks to ncSender, and sends one kind of machine command', () => {
  const ui = HTML.replace(/\/\* TL-CORE-START[\s\S]*?\/\* TL-CORE-END \*\//, '');
  const fetched = [...ui.matchAll(/(?:getJson|send)\((?:'(?:GET|POST|PUT)', )?'(\/api\/[^'?]+)/g)].map((m) => m[1]);
  fetched.forEach((u) => assert(/^\/api\/(server-state|settings$|tools$|firmware|plugins\/|gcode-files\/(file|file\/save|load)|send-command)/.test(u), u));
  const outside = [...new Set([...HTML.matchAll(/https?:\/\/[^'"\s)<]+/g)].map((m) => m[0]))];
  assert.deepStrictEqual(outside.filter((u) => u !== 'http://localhost:'), ['https://api.anthropic.com/v1/messages', 'https://api.openai.com/v1/responses', 'https://generativelanguage.googleapis.com/v1beta/models/'], 'the only other addresses are the three AIs');
  assert.strictEqual((ui.match(/x-api-key/g) || []).length, 1); assert(!/tl-key|keyName|readKey|recall/.test(/function settingsToSave[\s\S]*?\n  }/.exec(ui)[0]), 'the key is not saved in ncSender');
  const commands = [...ui.matchAll(/command: ([^,]+),/g)].map((m) => m[1]);
  assert.strictEqual(commands.length, 1, 'one place sends a command');
  const callers = [...ui.matchAll(/(?<!function )\bcommand\(([^)]*)/g)].map((m) => m[1]);
  assert.deepStrictEqual(callers, ['TL.zeroCommand(session.wcs, x, y'], 'and it only sets X/Y zero');
  assert(!/\bM3\b|\bM4\b|\$H|G0 |G1 /.test(ui.replace(/<style>[\s\S]*?<\/style>/, '').replace(/>[^<]*</g, '><')), 'the window itself never sends a spindle or motion command');
});

test('release: a push never replaces the files of a version that is already published', () => {
  const w = require('fs').readFileSync(require('path').join(__dirname, '..', '.github', 'workflows', 'release.yml'), 'utf8');
  const step = w.slice(w.indexOf('- name: Create or update release'), w.indexOf('- name: Announce on Discord'));
  const want = [/REBUILD: \$\{\{ github\.event_name == 'workflow_dispatch' && !inputs\.announce \}\}/, /if \[ "\$REBUILD" = "true" \]; then\s+gh release upload "\$TAG" dist\/\* --clobber/];
  if (!want.every((re) => re.test(step)) || step.split('--clobber').length !== 2) throw new Error('only Run workflow may build a published version again');
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', some FAILED' : ''));
