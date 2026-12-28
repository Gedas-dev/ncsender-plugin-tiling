/* Tiles a program with the plugin's core and proves, with the separate runner in sim.cjs,
   that the tiles together do what the program does:
   - every cut of the program inside a tile is in that tile, in the same order, with the same
     feed, spindle state and speed;
   - a tile never cuts deeper than the program does at that place;
   - nothing in a tile moves outside the tile;
   - every rapid is at the safe height, straight down to the "rapid down to" height, or a rapid
     the program itself makes, and neither height is below a height the program feeds down from;
   - coolant, tool length and work offset are the program's at every cut;
   - a spindle or laser that starts close to the work, and every wait there, is followed by a cut;
   - a hole of a drilling cycle is drilled by one tile only, also in the overlap;
   - all of this also when the tile is turned to match the board (opts.turn, radians);
   - no line of a tile is one grbl would refuse. */
'use strict';
const assert = require('assert');
const { run, grid } = require('./sim.cjs');

const TOL = 0.07;

function checkTiling(TL, text, settings, opts) {
  opts = opts || {};
  const an = TL.analyze(text);
  const pl = TL.plan(an, settings, opts.planOpts);
  assert(pl.ok, 'plan: ' + pl.errors.join('; '));
  const O = run(text);
  assert.deepStrictEqual(O.errors, [], 'the test program itself must run');
  const a = pl.axis;
  const u = (p) => (a === 0 ? p.x : p.y);
  // worked out here from the program itself, not taken from the plugin
  const downFrom = Math.max(-Infinity, ...new Set(O.points.filter((p) => !p.rapid && isFinite(p.x) && isFinite(p.y) && p.z1 < p.z0).map((p) => p.z0)));
  const firstFeed = O.points.findIndex((p) => !p.rapid);
  const hasRapidXY = O.points.some((p, i) => p.rapid && !p.vertical && i > firstFeed);
  const standing = (R, shiftBack) => R.events.filter((e) => (e.kind === 'spindle-on' || (e.kind === 'dwell' && e.spindle)) && isFinite(e.pos[0]) && isFinite(e.pos[1]) && (pl.safeZ === null || e.pos[2] < pl.safeZ - 1e-6))
    .filter((e) => { const next = R.points.slice(e.at).find((p) => !p.vertical); return !next || next.rapid; });
  const oStands = standing(O).length > 0;
  const feedTravel = (p) => !p.rapid && !hasRapidXY && !p.vertical && isFinite(p.z) && an.zTop > an.zLow + 1e-6 && p.z >= an.zTop - 1e-6;
  const oFeed = O.points.filter((p) => !p.rapid && !p.fromUnknown && isFinite(p.x) && isFinite(p.y));
  // (points on the way down from a height that is not known yet, right after a tool change, have no Z to compare)
  const oCut = oFeed.filter((p) => !feedTravel(p) && (isFinite(p.z) || !an.hasZ));
  const oRapid = O.points.filter((p) => p.rapid && isFinite(p.x) && isFinite(p.y));
  const oFeedGrid = grid(oFeed, 0.5), oRapidGrid = grid(oRapid, 0.5);
  const sameZ = (z1, z2, tol) => (isFinite(z1) && isFinite(z2) ? Math.abs(z1 - z2) <= tol : !isFinite(z1) && !isFinite(z2));
  const sameNum = (p, q) => (p === q) || (typeof p === 'number' && typeof q === 'number' && Math.abs(p - q) <= 1e-3 * Math.max(1, Math.abs(p)));
  const tiles = [];
  const allTileFeed = [];

  for (let k = 0; k < pl.n; k++) {
    const made = TL.generate(text, an, pl, k, k ? opts.turn : 0);
    const T = run(made.gcode);
    const where = ' (tile ' + (k + 1) + ' of ' + pl.n + ')';
    assert.deepStrictEqual(T.errors, [], 'tile runs without errors' + where);
    const tile = pl.tiles[k];
    const marks = tile.marks || [];
    const isMark = (p) => marks.some((m) => Math.hypot(p.x - m[0], p.y - m[1]) < 0.01 + (pl.bore ? pl.bore.r : 0));
    const from = k === 0 ? -Infinity : tile.lo + pl.overlap / 2, to = k === pl.n - 1 ? Infinity : pl.tiles[k + 1].lo + pl.overlap / 2;
    const notMine = (o) => o.hole && !(o.hole[a] >= from - 1e-6 && o.hole[a] < to - 1e-6);
    // where the file says it goes is where the window says it goes
    const seen = [[Infinity, Infinity], [-Infinity, -Infinity]];
    for (const p of T.points) if (isFinite(p.x) && isFinite(p.y)) [p.x, p.y].forEach((v, i) => { seen[0][i] = Math.min(seen[0][i], v); seen[1][i] = Math.max(seen[1][i], v); });
    [0, 1].forEach((i) => { if (isFinite(seen[0][i])) assert(Math.abs(seen[0][i] - made.stats.min[i]) < 0.02 && Math.abs(seen[1][i] - made.stats.max[i]) < 0.02, 'the range of the tile is told right' + where + ': ' + JSON.stringify([seen, made.stats.min, made.stats.max])); });
    // a turned tile is turned back about mark A
    if (k && opts.turn) for (const p of T.points) {
      const c = Math.cos(-opts.turn), s = Math.sin(-opts.turn), A = tile.arrive[0], dx = p.x - A[0], dy = p.y - A[1];
      p.x = A[0] + c * dx - s * dy; p.y = A[1] + s * dx + c * dy;
    }
    // back to the program's own coordinates
    for (const p of T.points) { p.x += pl.zero[0] + (a === 0 ? tile.shift : 0); p.y += pl.zero[1] + (a === 1 ? tile.shift : 0); }

    // nothing leaves the tile
    for (const p of T.points) {
      if (!isFinite(u(p)) || isMark(p)) continue;
      // (travel at the safe height to the side of a hole on the edge reaches over it by the radius)
      const over = 0.01 + (pl.bore && p.rapid && p.z >= pl.safeZ - 1e-6 ? pl.bore.r : 0);
      assert(u(p) >= tile.lo - over && u(p) <= tile.hi + over, 'a move leaves the tile at line ' + p.line + ': ' + u(p).toFixed(4) + where);
    }

    // every cut of the program inside the tile is there, in order, with the same feed and spindle
    const tFeed = T.points.filter((p) => !p.rapid && isFinite(p.x) && isFinite(p.y));
    const margin = 0.08;
    let tp = 0, checked = 0;
    for (const o of oCut) {
      if (u(o) < tile.lo + margin || u(o) > tile.hi - margin) continue;
      if (opts.skipSection && opts.skipSection(o, k)) continue;
      if (notMine(o)) continue;
      let j = tp;
      while (j < tFeed.length) {
        const t = tFeed[j];
        if (Math.hypot(t.x - o.x, t.y - o.y) <= TOL && sameZ(t.z, o.z, TOL) && sameNum(t.feed, o.feed) && t.spindle === o.spindle && sameNum(t.s, o.s) && t.flood === o.flood && t.mist === o.mist && t.len === o.len && t.wcs === o.wcs) break;
        j++;
      }
      assert(j < tFeed.length, 'program line ' + o.line + ' at ' + [o.x, o.y, o.z].map((v) => v.toFixed(3)).join(', ') + ' (F' + o.feed + ', S' + o.s + ') is missing from the tile, out of order, or has another feed, spindle, coolant, tool length or work offset' + where);
      tp = j; checked++;
    }

    // never deeper than the program at that place
    for (const t of tFeed) {
      if (isMark(t)) { assert(t.z >= pl.markZ - 2e-4, 'a mark is too deep' + where); continue; }
      const ok = oFeedGrid.near(t.x, t.y, TOL, (o) => (isFinite(o.z) && isFinite(t.z) ? o.z <= t.z + TOL : !isFinite(o.z) && !isFinite(t.z)));
      assert(ok, 'tile line ' + t.line + ' cuts at ' + [t.x, t.y, t.z].map((v) => v.toFixed(3)).join(', ') + ' where the program does not' + where);
    }

    // rapids are high, or straight down to the "rapid down to" height, or the program's own
    for (const t of T.points) {
      if (!t.rapid || !isFinite(t.x) || !isFinite(t.y) || !isFinite(t.z)) continue;
      if (pl.safeZ === null) continue;
      if (t.z >= pl.safeZ - 1e-6 && (t.vertical || t.z >= downFrom - 1e-6)) continue;
      if (t.vertical && pl.rapidDown) continue;                  // a laser goes down with a rapid, as its program does
      if (t.vertical && (t.up || (t.z >= pl.plungeFrom - 1e-6 && t.z >= downFrom - 1e-6))) continue;
      const own = oRapidGrid.near(t.x, t.y, TOL, (o) => sameZ(o.z, t.z, TOL));
      assert(own, 'tile line ' + t.line + ' rapids at Z ' + t.z.toFixed(3) + ' at ' + t.x.toFixed(3) + ', ' + t.y.toFixed(3) + where);
    }

    if (!oStands) assert.deepStrictEqual(standing(T).map((e) => e.text + ' at ' + e.pos), [], 'the spindle or laser starts, or waits, where nothing is cut' + where);

    // the tile ends the way the program does
    const oEnd = O.events.some((e) => e.kind === 'end'), tEnd = T.events.some((e) => e.kind === 'end');
    assert.strictEqual(tEnd, oEnd, 'program end is kept' + where);
    assert.strictEqual(T.final.spindle, O.final.spindle, 'the spindle is left as the program leaves it' + where);
    if (isFinite(O.final.pos[2]) && pl.safeZ !== null && !tile.empty) {
      assert(isFinite(T.final.pos[2]) && T.final.pos[2] >= Math.min(O.final.pos[2], pl.safeZ) - 1e-6, 'the tool is left low at the end: Z ' + T.final.pos[2] + where);
    }
    tiles.push({ made, T, checked, tFeed });
    for (const t of tFeed) allTileFeed.push(t);
  }

  // together the tiles leave no cut out, also right at the tile edges
  const allGrid = grid(allTileFeed, 0.5);
  for (const o of oCut) {
    if (opts.skipSection && opts.skipSection(o, -1)) continue;
    assert(allGrid.near(o.x, o.y, 0.15, (t) => sameZ(t.z, o.z, 0.15)), 'program line ' + o.line + ' at ' + [o.x, o.y, o.z].map((v) => v.toFixed(3)).join(', ') + ' is in no tile');
  }
  return { an, pl, tiles, O };
}

module.exports = { checkTiling };
