/* Proves that tiles made with whole parts together do what the program does, with the separate runner in sim.cjs and
   without the plugin's own idea of what a part is:
   - every cut of the program is in a tile, and no tile cuts where or deeper than the program does;
   - cuts between two rapids that a tile could hold and that touch nothing longer are in one tile, once;
   - in every place the tiles cut in the order of the program: never deeper before the program has been there higher;
   - nothing leaves the tile, a tile is never longer than asked, and rapids stay high. */
'use strict';
const assert = require('assert');
const { run, grid } = require('./sim.cjs');
function checkWhole(TL, text, settings, opts) {
  opts = opts || {};
  const an = TL.analyze(text), pl = TL.plan(an, Object.assign({}, settings, { wholeParts: true }), opts.planOpts);
  assert(pl.ok, pl.errors.join('; '));
  const a = pl.axis, O = run(text), made = pl.tiles.map((t, k) => TL.generate(text, an, pl, k));
  if (!pl.whole) return { an, pl, made };
  const fin = (p) => isFinite(p.x) && isFinite(p.y), same = (x, y) => (isFinite(x) || isFinite(y) ? Math.abs(x - y) <= 0.07 : true);
  const high = (p) => pl.safeZ !== null && an.feedTravel && p.z >= an.zTop - 1e-6;
  const cuts = O.points.filter((p) => !p.rapid && !p.fromUnknown && fin(p) && !high(p));
  const G = grid(cuts, 0.5), all = [];
  let end = -Infinity;
  pl.tiles.forEach((t, k) => {
    assert(t.hi - t.lo <= pl.length + 1e-6); assert(k === 0 || (t.lo > pl.tiles[k - 1].lo && (!pl.marks || t.lo <= pl.tiles[k - 1].hi + 1e-6)), 'tiles follow each other, and the marks of the next one can be reached');
    const T = run(made[k].gcode); assert.deepStrictEqual(T.errors, []);
    T.points.forEach((p) => { p.x += pl.zero[0] + (a === 0 ? t.shift : 0); p.y += pl.zero[1] + (a === 1 ? t.shift : 0); });
    const isMark = (p) => t.marks.some((m) => Math.hypot(p.x - m[0], p.y - m[1]) < 0.01 + (pl.bore ? pl.bore.r : 0));
    T.points.filter(fin).forEach((p) => {
      if (isMark(p)) return;
      const u = a === 0 ? p.x : p.y, over = 0.02 + (pl.bore && p.rapid ? pl.bore.r : 0);
      assert(u >= t.lo - over && u <= t.hi + over, 'leaves tile ' + (k + 1) + ' at line ' + p.line + ': ' + u + ' not in ' + t.lo + '..' + t.hi);
      if (p.rapid && !p.vertical && pl.safeZ !== null && p.z < pl.safeZ - 1e-6) assert(O.points.some((o) => o.rapid && Math.abs(o.z - p.z) < 0.07), 'a low rapid in tile ' + (k + 1));
      if (p.rapid || high(p)) return;
      assert(G.near(p.x, p.y, 0.07, (o) => !isFinite(o.z) || !isFinite(p.z) || o.z <= p.z + 0.07), 'tile ' + (k + 1) + ' cuts where the program does not, line ' + p.line);
      all.push(Object.assign({ tile: k }, p));
    });
    end = Math.max(end, t.hi);
  });
  const A = grid(all, 0.5);
  cuts.forEach((o) => assert(A.near(o.x, o.y, 0.15, (t) => same(t.z, o.z) || Math.abs(t.z - o.z) < 0.15), 'program line ' + o.line + ' at ' + [o.x, o.y, o.z] + ' is in no tile'));
  // In every place the tiles cut in the order of the program. A place is a point of the program and everything the program
  // cuts within reach of it; what a tile cuts there is looked up by the line of the program it came from.
  if (!opts.noOrder) {
    const list = cuts.filter((p, i) => i % 3 === 0), seenAt = new Map(), key = (p) => Math.floor(p.x / 4) + ',' + Math.floor(p.y / 4), moves = [];
    TL.walk(text, { line() {}, move(seg) { moves.push(seg.lineNo); } });
    const runOfLine = new Map(); moves.forEach((n, i) => { if (an.runOf[i] >= 0) runOfLine.set(n, an.runOf[i]); });
    list.forEach((p) => { const q = key(p); if (!seenAt.has(q)) seenAt.set(q, []); seenAt.get(q).push(p); });
    const tilesAt = (p, r) => { const o = pl.owner[r], u = a === 0 ? p.x : p.y; return o >= 0 ? [o] : pl.tiles.filter((t) => u >= t.cutLo - 1e-6 && u <= t.hi + 1e-6).map((t) => t.index); };
    list.forEach((p) => {
      const rp = runOfLine.get(p.line), cx = Math.floor(p.x / 4), cy = Math.floor(p.y / 4);
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const q of seenAt.get((cx + i) + ',' + (cy + j)) || []) {
        const rq = runOfLine.get(q.line);
        if (rq <= rp || Math.hypot(p.x - q.x, p.y - q.y) > 0.3) continue;          // q comes later, in the same place
        const P = tilesAt(p, rp), Q = tilesAt(p, rq);                                // both at this place
        assert(Math.min(...P) <= Math.min(...Q), 'line ' + q.line + ' is cut before line ' + p.line + ' in the same place');
      }
    });
  }
  // a chain of cuts between two rapids stays together when nothing longer than a tile touches it
  const tilesOf = pl.owner;
  assert.strictEqual(tilesOf.length, an.runs.length);
  tilesOf.forEach((k, r) => { if (k >= 0) assert(an.runs[r].min[a] >= pl.tiles[k].lo - 1e-6 && an.runs[r].max[a] <= pl.tiles[k].hi + 1e-6); else assert.strictEqual(k, -2); });
  const codes = made.map((m, k) => (pl.tiles[k].empty ? null : m.gcode)), audit = TL.audit(text, an, pl, codes);
  assert(audit.ok, JSON.stringify(audit.checks));
  return { an, pl, made, audit };
}
module.exports = { checkWhole };
