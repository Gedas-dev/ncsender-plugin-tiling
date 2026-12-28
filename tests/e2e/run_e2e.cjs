/* End-to-end checks of the real Tiling window against the simulated ncSender in sim.cjs.
   Needs Playwright with Chromium. Usage: node tests/e2e/run_e2e.cjs [screenshot-folder] */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const { Sender } = require('./sim.cjs');
const P = require('../programs.cjs');
const { run } = require('../sim.cjs');

const ROOT = path.join(__dirname, '..', '..');
const SHOTS = process.argv[2] || null;
const HTML = fs.readFileSync(path.join(ROOT, 'plugin', 'config.html'), 'utf8');
const sandbox = {};
vm.runInNewContext(/\/\* TL-CORE-START[\s\S]*?\/\* TL-CORE-END \*\//.exec(HTML)[0] + '\nthis.TL = TL;', sandbox);
const TL = sandbox.TL, planReal = TL.plan;
TL.plan = (an, s, o) => planReal(an, Object.assign({ wholeParts: false }, s), o);   // as the simulated ncSender's settings, see sim.cjs

let failed = 0, count = 0;
function check(name, cond, detail) {
  count++;
  if (!cond) failed++;
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || detail === undefined ? '' : '  -> ' + String(detail).slice(0, 300)));
}
async function open(browser, sender, size) {
  const page = await browser.newPage({ viewport: size || { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(sender.url);
  await page.waitForFunction(() => document.getElementById('tl-wait').hidden);
  return { page, errors };
}
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true });
}
const text = (page, sel) => page.$eval(sel, (e) => e.textContent);
const visible = (page, sel) => page.$eval(sel, (e) => !e.hidden && e.offsetParent !== null);
async function type(page, sel, value) { await page.fill(sel, String(value)); }
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

(async () => {
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));   // its own Chromium, or else the installed Chrome
  const SIGN = P.sign();
  let s, w;

  // 1. A stored program: settings, preview, create three tiles, the first one is loaded.
  s = await new Sender({ files: { 'signs/sign.nc': SIGN } }).listen();
  s.loadStored('signs/sign.nc');
  w = await open(browser, s);
  check('setup view opens on the loaded program', await visible(w.page, '#tl-setup') && (await text(w.page, '#tl-file')) === 'sign.nc');
  check('size and line count are shown', /300 × 2000 mm/.test(await text(w.page, '#tl-meta')), await text(w.page, '#tl-meta'));
  check('tile length defaults to the Y travel less 20 mm', (await w.page.inputValue('#tl-length')) === '1230');
  check('the travel is named in the hint', /Your Y travel is 1250 mm/.test(await text(w.page, '#tl-length-hint')));
  check('two tiles with the default length', /2 tiles along Y/.test(await text(w.page, '#tl-summary')));
  await type(w.page, '#tl-length', '800');
  check('three tiles of 800', /3 tiles along Y, the material moves 800 mm/.test(await text(w.page, '#tl-summary')) && (await text(w.page, '#tl-create')) === 'Create 3 tiles');
  await w.page.click('#tl-heights summary');
  check('heights read from the program are offered', (await w.page.getAttribute('#tl-safe', 'placeholder')) === '15' && (await w.page.getAttribute('#tl-from', 'placeholder')) === '5' && (await w.page.getAttribute('#tl-feed', 'placeholder')) === '200');
  await shot(w.page, '1-setup');
  await w.page.waitForTimeout(100);
  const drawn = await w.page.evaluate(() => { const c = document.getElementById('tl-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
  check('the preview is drawn', drawn > 5000, drawn);
  // X to the right and Y up, as in ncSender: tile 1 at the bottom, tile 3 at the top.
  const look = (points) => w.page.evaluate((pts) => {
    const c = document.getElementById('tl-canvas'), g = c.getContext('2d'), d = c.width / c.clientWidth, [s, ox, oy] = JSON.parse(c.dataset.map);
    const cols = { blue: [74, 144, 226], orange: [245, 166, 35], green: [67, 160, 71] };
    return pts.map(([x, y]) => { const p = g.getImageData(Math.round((ox + x * s) * d), Math.round((oy - y * s) * d), 1, 1).data; let best = 'none', m = 1e9; if (p[3] < 10) return best; for (const k in cols) { const e = Math.abs(cols[k][0] - p[0]) + Math.abs(cols[k][1] - p[1]) + Math.abs(cols[k][2] - p[2]); if (e < m) { m = e; best = k; } } return best; });
  }, points);
  await w.page.waitForTimeout(100);
  check('each tile has its colour where it is on the board', (await look([[170, 300], [130, 1300], [170, 1900], [500, 1000]])).join() === 'blue,orange,green,none', await look([[170, 300], [130, 1300], [170, 1900], [500, 1000]]));
  const map = () => w.page.$eval('#tl-canvas', (c) => JSON.parse(c.dataset.map)), fitted = await map();
  check('Y points up and X to the right', fitted[0] > 0 && await w.page.$eval('#tl-canvas', (c, m) => { const y = m[2] - 2000 * m[0]; return y > 0 && m[2] < c.clientHeight && m[2] > y; }, fitted));
  const at = await (await w.page.$('#tl-canvas')).boundingBox(), px = [at.x + at.width / 2 + 30, at.y + at.height / 2 - 40];
  await w.page.mouse.move(px[0], px[1]); await w.page.mouse.wheel(0, -600); await w.page.waitForTimeout(120);
  const zoomed = await map(), under = (m) => [(px[0] - at.x - m[1]) / m[0], (m[2] - (px[1] - at.y)) / m[0]];
  check('the wheel zooms in, and the place under the pointer stays there', zoomed[0] > fitted[0] * 1.5 && under(fitted).every((v, k) => Math.abs(v - under(zoomed)[k]) < 1 / fitted[0]), JSON.stringify([fitted, zoomed]));
  await w.page.mouse.down(); await w.page.mouse.move(px[0] + 50, px[1] + 20); await w.page.mouse.up(); await w.page.waitForTimeout(120);
  const moved = await map();
  check('dragging moves the picture with the pointer', Math.abs(moved[1] - zoomed[1] - 50) < 1 && Math.abs(moved[2] - zoomed[2] - 20) < 1, JSON.stringify([zoomed, moved]));
  await w.page.click('#tl-fit'); await w.page.waitForTimeout(120);
  check('Fit shows the whole job again', JSON.stringify(await map()) === JSON.stringify(fitted));
  check('the numbers of the job are shown', (await text(w.page, '#tl-stat-n')) === '3' && (await text(w.page, '#tl-stat-step')) === '800 mm' && /300 × 2000 mm/.test(await text(w.page, '#tl-stat-size')) && /750 mm longer than the Y travel/.test(await text(w.page, '#tl-over')), await text(w.page, '#tl-stat-size'));
  // ncSender paints every button in a plugin dialog in the accent colour unless the window is stronger
  const paint = await w.page.evaluate(() => Object.fromEntries(['tl-close', 'tl-fit', 'tl-axis-x', 'tl-axis-y', 'tl-create'].map((i) => [i, getComputedStyle(document.getElementById(i)).backgroundColor])));
  check('only the main action and the chosen axis are in the accent colour', paint['tl-create'] === 'rgb(64, 144, 247)' && paint['tl-axis-y'] === 'rgb(64, 144, 247)' && ['tl-close', 'tl-fit', 'tl-axis-x'].every((i) => paint[i] !== 'rgb(64, 144, 247)'), JSON.stringify(paint));
  check('there is one top bar, not two', await w.page.$eval('.plugin-dialog-header', (e) => getComputedStyle(e).display === 'none'));
  await w.page.click('button[data-step=length][data-dir="1"]');
  check('+ makes the tiles 10 mm longer', (await w.page.inputValue('#tl-length')) === '810');
  await type(w.page, '#tl-length', '803'); await w.page.click('button[data-step=length][data-dir="-1"]');
  check('- goes to the next whole step', (await w.page.inputValue('#tl-length')) === '800');
  await w.page.check('#tl-even');
  check('equal tiles', /moves 667 mm/.test(await text(w.page, '#tl-summary')), await text(w.page, '#tl-summary'));
  await w.page.uncheck('#tl-even');
  await type(w.page, '#tl-length', '1300');
  check('tiles longer than the travel are warned about', /longer than your Y travel/.test(await text(w.page, '#tl-warnings')));
  await type(w.page, '#tl-length', 'abc');
  check('a tile length that is not a number is refused', (await w.page.isDisabled('#tl-create')) && /Tile length is not a number/.test(await text(w.page, '#tl-errors')));
  await type(w.page, '#tl-length', '2500');
  check('one tile: nothing to create', (await w.page.isDisabled('#tl-create')) && /fits in one tile/.test(await text(w.page, '#tl-warnings')));
  await type(w.page, '#tl-length', '800');
  await type(w.page, '#tl-safe', '-2');
  check('a safe height below the cuts is refused', (await w.page.isDisabled('#tl-create')) && /safe height must be above/.test(await text(w.page, '#tl-errors')));
  await type(w.page, '#tl-safe', '');
  await w.page.click('#tl-create');
  await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  check('three tile files are saved in a folder of their own', JSON.stringify(s.saves) === JSON.stringify(['Tiles/sign/sign_tile1of3.nc', 'Tiles/sign/sign_tile2of3.nc', 'Tiles/sign/sign_tile3of3.nc']), s.saves);
  const an = TL.analyze(SIGN), pl = TL.plan(an, { axis: 'y', tileLength: 800 });
  check('the saved files are exactly what the core makes', [0, 1, 2].every((k) => s.files['Tiles/sign/' + TL.tileName('sign.nc', k, 3)] === TL.generate(SIGN, an, pl, k).gcode));
  check('every saved tile runs without errors', [0, 1, 2].every((k) => run(s.files['Tiles/sign/' + TL.tileName('sign.nc', k, 3)]).errors.length === 0));
  check('tile 1 is loaded', JSON.stringify(s.loads) === JSON.stringify(['Tiles/sign/sign_tile1of3.nc']) && s.job.filename === 'sign_tile1of3.nc');
  check('settings and the tile list are stored', s.settings.tileLength === 800 && s.settings.session && s.settings.session.tiles.length === 3 && s.settings.session.current === 0);
  check('no machine command was sent', s.commands.length === 0, s.commands);
  check('run view: tile 1 is marked as loaded', /Tile 1 of 3 is loaded/.test(await text(w.page, '#tl-steps-title')) && /Loaded now/.test(await text(w.page, '#tl-run-tiles')));
  check('run view: the next button is tile 2', (await text(w.page, '#tl-load-next')) === 'Load tile 2');
  await shot(w.page, '2-run-tile1');
  check('no page errors (create)', w.errors.length === 0, w.errors);
  await w.page.close();

  // 2. Opened again after tile 1: load tile 2, the steps say how far to move.
  w = await open(browser, s);
  check('opening with a tile loaded goes to the tile list', await visible(w.page, '#tl-run'));
  await w.page.click('#tl-load-next');
  await w.page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  check('tile 2 is loaded', s.loads[s.loads.length - 1] === 'Tiles/sign/sign_tile2of3.nc' && s.settings.session.current === 1);
  check('the steps say 800 mm towards Y minus and to leave zero', /800 mm towards Y minus/.test(await text(w.page, '#tl-steps')) && /Leave work zero where it is/.test(await text(w.page, '#tl-steps')));
  check('no zero button without marks', !(await visible(w.page, '#tl-zero-row')));
  check('"Tile 2 is loaded" is confirmed', /Tile 2 is loaded/.test(await text(w.page, '#tl-run-ok')));
  await shot(w.page, '3-run-tile2');
  await w.page.click('button[data-tile="2"]');
  await w.page.waitForFunction(() => /Tile 3 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  check('last tile: no next button, and it says so', !(await visible(w.page, '#tl-load-next')) && /This is the last tile/.test(await text(w.page, '#tl-steps')));
  // a job is running: nothing is loaded
  s.job.status = 'running';
  const before = s.loads.length;
  await w.page.click('button[data-tile="0"]');
  await w.page.waitForFunction(() => !document.getElementById('tl-run-bad').hidden);
  check('a running job: the tile is not loaded and the reason is given', s.loads.length === before && /job is running or paused/.test(await text(w.page, '#tl-run-bad')));
  s.job.status = null;
  // back to the settings: the original is loaded again
  await w.page.click('#tl-again');
  await w.page.waitForFunction(() => !document.getElementById('tl-setup').hidden);
  check('"Change the tiles" loads the original program again', s.job.filename === 'sign.nc' && (await w.page.inputValue('#tl-length')) === '800');
  check('"Back to the tiles" is offered', await visible(w.page, '#tl-resume'));
  check('no page errors (run)', w.errors.length === 0, w.errors);
  await w.page.close();
  s.stop();

  // 3. Registration marks: the fields, the tiles, and setting zero from mark A.
  s = await new Sender({ files: { 'sign.nc': SIGN } }).listen();
  s.loadStored('sign.nc');
  w = await open(browser, s);
  await type(w.page, '#tl-length', '800');
  await type(w.page, '#tl-overlap', '20');
  await w.page.check('#tl-align-marks');
  check('mark positions are filled in from the program', (await w.page.inputValue('#tl-mark-a')) === '0' && (await w.page.inputValue('#tl-mark-b')) === '300');
  check('mark size is not needed, and no bit is asked for', !(await visible(w.page, '#tl-bit-row')));
  check('without a mark depth nothing is created', (await w.page.isDisabled('#tl-create')) && /Z height of the bottom/.test(await text(w.page, '#tl-errors')));
  await type(w.page, '#tl-mark-z', '-20');
  check('a mark deeper than the program is refused', /cannot be deeper than the deepest cut/.test(await text(w.page, '#tl-errors')));
  await type(w.page, '#tl-mark-z', '-0,5');
  check('a comma works as the decimal point', !(await w.page.isDisabled('#tl-create')));
  await type(w.page, '#tl-mark-a', '10'); await type(w.page, '#tl-mark-b', '290');
  await shot(w.page, '4-setup-marks');
  await w.page.click('#tl-create');
  await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  check('tile 1 cuts both marks', /G0 X10 Y790\nG0 Z5\nG1 Z-0\.5 F200/.test(s.files['Tiles/sign/sign_tile1of3.nc']) && /G0 X290\nG0 Z5\nG1 Z-0\.5 F200/.test(s.files['Tiles/sign/sign_tile1of3.nc']));
  check('tile 1 says it cuts the marks', /cuts the two registration marks/.test(await text(w.page, '#tl-steps')));
  await w.page.click('#tl-load-next');
  await w.page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  check('tile 2: the zero button is shown with where mark A is', (await visible(w.page, '#tl-zero-row')) && /Mark A becomes X 10, Y 10/.test(await text(w.page, '#tl-steps')) && /mark B should now be at X 290, Y 10/.test(await text(w.page, '#tl-steps')));
  await shot(w.page, '5-run-marks');
  s.status = 'Run';
  await w.page.click('#tl-zero');
  await w.page.waitForFunction(() => !document.getElementById('tl-run-bad').hidden);
  check('machine not idle: zero is not changed', s.commands.length === 0 && /not idle \(Run\)/.test(await text(w.page, '#tl-run-bad')));
  s.status = 'Idle'; s.job.status = 'paused';
  await w.page.click('#tl-zero');
  await w.page.waitForFunction(() => /job is running or paused/.test(document.getElementById('tl-run-bad').textContent));
  check('job paused: zero is not changed', s.commands.length === 0);
  s.job.status = null; s.mpos = [-500, -700, -20];
  await w.page.click('#tl-zero');
  await w.page.waitForFunction(() => !document.getElementById('tl-run-ok').hidden || !document.getElementById('tl-run-warn').hidden);
  check('idle: one G10 L20 is sent for X and Y only', JSON.stringify(s.commands) === JSON.stringify(['G21 G10 L20 P0 X10 Y10']), s.commands);
  check('the work offset now puts mark A under the bit', s.wco[0] === -510 && s.wco[1] === -710 && s.wco[2] === -60, s.wco);
  // Line up: the board lies 1 degree turned. Mark A is found at -510, -1100; the bit then goes to B.
  s.commands = []; s.mpos = [-510, -1100, -20];
  const c1 = Math.cos(Math.PI / 180), s1 = Math.sin(Math.PI / 180);
  check('Line up waits for both marks', await w.page.isDisabled('#tl-lineup'));
  await w.page.click('#tl-take-a'); await w.page.waitForFunction(() => document.getElementById('tl-spot-a').className.includes('done'));
  check('the position of A is taken and kept, still not enough', await w.page.isDisabled('#tl-lineup') && JSON.stringify(s.settings.session.found.a) === '[-510,-1100]' && s.commands.length === 0);
  s.mpos = [-510 + 280 * c1, -1100 + 280 * s1, -20];
  await w.page.close(); w = await open(browser, s);              // the window may be closed in between, to probe with ncSender's own dialog
  check('closed and opened again: the position of A is still there', await w.page.$eval('#tl-spot-a', (e) => e.className.includes('done')));
  await w.page.click('#tl-take-b'); await w.page.waitForFunction(() => !document.getElementById('tl-lineup').disabled);
  check('the turn of the board is told', /turned 1° and the marks are exactly as far apart/.test(await text(w.page, '#tl-lineup-result')), await text(w.page, '#tl-lineup-result'));
  await shot(w.page, '5b-line-up');
  const straight = s.files['Tiles/sign/sign_tile2of3.nc'];
  s.status = 'Jog'; await w.page.click('#tl-lineup'); await w.page.waitForFunction(() => /not idle \(Jog\)/.test(document.getElementById('tl-run-bad').textContent));
  check('machine moving: nothing is written or sent', s.files['Tiles/sign/sign_tile2of3.nc'] === straight && s.commands.length === 0);
  s.status = 'Idle'; await w.page.click('#tl-lineup'); await w.page.waitForFunction(() => !document.getElementById('tl-run-ok').hidden, null, { timeout: 9000 });
  const m2 = { axis: 'y', tileLength: 800, overlap: 20, marks: true, markA: 10, markB: 290, markZ: -0.5 }, an2 = TL.analyze(SIGN), pl2 = TL.plan(an2, m2), turned = s.files['Tiles/sign/sign_tile2of3.nc'];
  check('the tile is written again, turned by one degree, and loaded', turned !== straight && /Turned 1 degrees about mark A/.test(turned) && run(turned).errors.length === 0 && s.loads[s.loads.length - 1] === 'Tiles/sign/sign_tile2of3.nc' && s.current === turned);
  check('and it is what the core makes for this board', turned === TL.generate(SIGN, an2, pl2, 1, TL.lineUp(pl2.tiles[1].arrive, [-510, -1100], s.mpos).turn).gcode);
  check('one zero is sent, from where the bit stands, over mark B', s.commands.length === 1 && /^G21 G10 L20 P0 X289\.957\d* Y14\.886\d*$/.test(s.commands[0]), s.commands);
  check('so mark A reads X 10, Y 10 where it was found', Math.abs(-510 - s.wco[0] - 10) < 1e-3 && Math.abs(-1100 - s.wco[1] - 10) < 1e-3, s.wco);
  check('the list and the message say so', /turned 1°/.test(await text(w.page, '#tl-run-tiles')) && /Tile 2 is lined up: turned 1°/.test(await text(w.page, '#tl-run-ok')));
  await w.page.waitForFunction(() => !document.getElementById('tl-run-pic').hidden);
  await shot(w.page, '5c-lined-up');
  // marks that cannot be right, and a program that was changed
  s.mpos = [-400, -1100, -20]; await w.page.click('#tl-take-b'); await w.page.waitForFunction(() => /apart, but the marks are/.test(document.getElementById('tl-lineup-result').textContent));
  check('two positions that are not as far apart as the marks: refused', await w.page.isDisabled('#tl-lineup'));
  s.mpos = [-230, -1100, -20]; await w.page.click('#tl-take-b'); await w.page.waitForFunction(() => !document.getElementById('tl-lineup').disabled);
  s.files['sign.nc'] = SIGN.replace('X300', 'X301'); s.commands = [];
  await w.page.close(); w = await open(browser, s);
  await w.page.click('#tl-lineup'); await w.page.waitForFunction(() => /has changed since the tiles were made/.test(document.getElementById('tl-run-bad').textContent));
  check('the program was changed: the tile is not written and no zero is sent', s.files['Tiles/sign/sign_tile2of3.nc'] === turned && s.commands.length === 0 && !(await visible(w.page, '#tl-run-pic')));
  s.files['sign.nc'] = SIGN; s.reply = { status: 'error', message: 'error:9' };
  await w.page.click('#tl-lineup'); await w.page.waitForFunction(() => /its zero is not set yet.*error:9/.test(document.getElementById('tl-run-bad').textContent));
  check('the zero is refused after the tile was written: told, with what to do', /Press Line up again/.test(await text(w.page, '#tl-run-bad')));
  s.reply = null;
  await w.page.click('button[data-tile="2"]'); await w.page.waitForFunction(() => /Tile 3 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  check('another tile: the positions of the last one are gone', s.settings.session.found === null && await w.page.isDisabled('#tl-lineup') && !(await w.page.$('.tl-spot.done')));
  check('no page errors (marks)', w.errors.length === 0, w.errors);
  await w.page.close();
  s.stop();

  // 4. A program made by another plugin (not stored): a copy is kept so the tiles can be made again.
  s = await new Sender({}).listen();
  s.loadTemp('nested.gcode', SIGN, 'parts/part.nc');
  w = await open(browser, s);
  await type(w.page, '#tl-length', '800');
  await w.page.click('#tl-create');
  await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  check('a copy of an unsaved program is stored with its tiles', s.files['Tiles/nested/nested.gcode'] === SIGN && s.saves.length === 4, s.saves);
  await w.page.click('#tl-again');
  await w.page.waitForFunction(() => !document.getElementById('tl-setup').hidden);
  check('and it is what "Change the tiles" loads', s.job.filename === 'nested.gcode' && s.loads[s.loads.length - 1] === 'Tiles/nested/nested.gcode');
  check('no page errors (unsaved program)', w.errors.length === 0, w.errors);
  await w.page.close();
  s.stop();

  // 5. Nothing loaded, a program that cannot be tiled, a job running, ncSender not answering.
  s = await new Sender({}).listen();
  w = await open(browser, s);
  check('no program: says to load one', /No program is loaded/.test(await text(w.page, '#tl-problem')) && !(await visible(w.page, '#tl-setup')));
  await w.page.close();
  s.files['drill.nc'] = 'G21 G90\nG0 X0 Y0\nG84 X5 Y5 Z-5 R2 F100\n'; s.loadStored('drill.nc');
  w = await open(browser, s);
  check('tapping: refused with the line number', /cannot be tiled\. Line 3: this drilling or tapping cycle/.test(await text(w.page, '#tl-problem')), await text(w.page, '#tl-problem'));
  check('no page errors (refused program)', w.errors.length === 0, w.errors);
  await w.page.close();
  s.files['sign.nc'] = SIGN; s.loadStored('sign.nc'); s.job.status = 'running';
  w = await open(browser, s);
  await type(w.page, '#tl-length', '800');
  await w.page.click('#tl-create');
  await w.page.waitForFunction(() => /job is running or paused/.test(document.getElementById('tl-errors').textContent));
  check('a running job: no tiles are created or loaded', s.saves.length === 0 && s.loads.length === 0);
  s.job.status = null; s.fail.save = true;
  await w.page.click('#tl-create');
  await w.page.waitForFunction(() => /were not created/.test(document.getElementById('tl-errors').textContent));
  check('a failed save is reported and nothing is loaded', /disk full/.test(await text(w.page, '#tl-errors')) && s.loads.length === 0 && !s.settings.session);
  check('no page errors (failures)', w.errors.length === 0, w.errors);
  await w.page.close();
  s.fail.state = true;
  w = await open(browser, s);
  check('ncSender not answering: says so', /couldn't be reached/.test(await text(w.page, '#tl-problem')));
  await w.page.close();
  s.stop();

  // 6. Saved settings from nonsense, a firmware that does not answer, laser mode, a tile that does not fit, an update.
  s = await new Sender({ files: { 'sign.nc': SIGN }, settings: { axis: 5, tileLength: 'x', overlap: -3, marks: 'yes', session: { tiles: 'no' }, safeZ: [] } }).listen();
  s.loadStored('sign.nc'); s.fail.firmware = true;
  w = await open(browser, s);
  check('nonsense settings and no firmware: the window opens with defaults', (await visible(w.page, '#tl-setup')) && (await w.page.inputValue('#tl-length')) === '600' && (await w.page.inputValue('#tl-overlap')) === '0' && !(await w.page.isChecked('#tl-align-marks')));
  check('no page errors (nonsense settings)', w.errors.length === 0, w.errors);
  await w.page.close();
  s.fail.firmware = false; s.fw['32'] = '1'; s.settings = {}; s.files['engrave.nc'] = P.laser(); s.loadStored('engrave.nc');
  w = await open(browser, s);
  check('laser mode: the heights are hidden', !(await visible(w.page, '#tl-heights-card')));
  await type(w.page, '#tl-length', '800');
  await w.page.check('#tl-align-marks');
  check('laser mode: marks are refused', /not made in laser mode/.test(await text(w.page, '#tl-errors')) && (await w.page.isDisabled('#tl-create')));
  await w.page.check('#tl-align-move');
  await w.page.click('#tl-axis-x');
  check('switching to X takes the X travel', (await w.page.inputValue('#tl-length')) === '830' && /One tile|fits in one tile/.test((await text(w.page, '#tl-summary')) + (await text(w.page, '#tl-warnings'))));
  await w.page.close();
  s.loadStored('sign.nc'); s.fw['32'] = '0'; s.settings = {}; s.wco = [-840, -700, -60]; s.update = { hasUpdate: true, currentVersion: '0.1.0', latestVersion: '0.2.0', releaseNotes: "## What's Changed\n### New Features\n- **Tiles**: something new." };
  w = await open(browser, s);
  await type(w.page, '#tl-length', '800');
  await w.page.click('#tl-create');
  await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  check('a tile that does not fit the travel with this zero is named', /does not fit the machine: Y goes 100 mm past the high end/.test(await text(w.page, '#tl-run-warn')), await text(w.page, '#tl-run-warn'));
  await w.page.waitForFunction(() => !document.getElementById('tl-upd').hidden);
  check('an update is offered', /Version 0.2.0 of Tiling is ready/.test(await text(w.page, '#tl-upd-text')));
  await shot(w.page, '6-does-not-fit');
  check('no page errors (fit, update)', w.errors.length === 0, w.errors);
  await w.page.close();
  s.stop();

  // 7. Screen sizes: nothing scrolls sideways, every button can be reached.
  for (const size of [{ width: 3840, height: 2160 }, { width: 1024, height: 768 }, { width: 844, height: 390 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    s = await new Sender({ files: { 'sign.nc': SIGN } }).listen();
    s.loadStored('sign.nc');
    w = await open(browser, s, size);
    const tag = size.width + 'x' + size.height;
    await type(w.page, '#tl-length', '800');
    await w.page.check('#tl-align-marks'); await type(w.page, '#tl-mark-z', '-0.5');
    await w.page.click('#tl-heights summary');
    check(tag + ': setup does not scroll sideways', await noSideScroll(w.page));
    await shot(w.page, '7-setup-' + tag);
    await w.page.click('#tl-create');
    await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
    await w.page.click('#tl-load-next');
    await w.page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
    check(tag + ': the tile list does not scroll sideways', await noSideScroll(w.page));
    await shot(w.page, '7-run-' + tag);
    await w.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    check(tag + ': Close is in view and every button has the standard size', await w.page.evaluate(() => {
      const b = document.getElementById('tl-close').getBoundingClientRect(), at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return at && at.id === 'tl-close' && [...document.querySelectorAll('#tl-root button')].filter((x) => x.offsetParent && x.offsetHeight < 44).length === 0;
    }));
    await w.page.click('#tl-close');
    const closed = await w.page.waitForFunction(() => window.__closed === 1, null, { timeout: 3000 }).then(() => true, () => false);
    check(tag + ': Close asks ncSender to close the window', closed && w.errors.length === 0, w.errors);
    await w.page.close();
    s.stop();
  }

  // 8. Bugs fixed in 0.2.0, in the real window.
  const LINE = (head) => head + '\nG0 Z15\nM3 S9000\nG0 X0 Y0\nG1 Z-1 F100\nG1 Y2000 F500\nG0 Z15\nM5\nM30\n';
  const marks = { axis: 'y', tileLength: 800, marks: true, markA: 0, markB: 100, markZ: -0.5, job: { path: 'a.nc', name: 'a.nc' } };
  const toTile2 = async () => {
    await w.page.click('#tl-create'); await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
    await w.page.click('#tl-load-next'); await w.page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  };
  const zero = async (sel) => { await w.page.click('#tl-zero'); await w.page.waitForFunction((q) => !document.querySelector(q).hidden, sel, { timeout: 9000 }); return text(w.page, sel); };
  // an inch program left the controller in inches, and the program ends in G54 but works in G55
  s = await new Sender({ files: { 'a.nc': LINE('G20 G90 G55').replace(/Z15/g, 'Z0.6').replace('Y2000', 'Y78') }, settings: marks }).listen();
  s.loadStored('a.nc'); s.wco = [-600, -900, -60]; w = await open(browser, s); await toTile2();
  check('G55 program: the first step names G55 only where it matters, and no travel claim is made from G54', !(await visible(w.page, '#tl-run-warn')));
  s.inch = true; s.mpos = [-500, -1230, -20];
  const said = await zero('#tl-run-ok');
  check('zero after an inch program in G55: mm, and into G55', JSON.stringify(s.commands) === JSON.stringify(['G21 G55 G10 L20 P2 X0 Y0']) && s.wco[0] === -500 && s.wco[1] === -1230 && /zero is set/.test(said), s.commands);
  // refused and skipped commands are answered with 200
  s.reply = { status: 'error', message: 'error:9' };
  check('a zero the controller refuses is told, not called set', /Zero was not changed.*error:9/.test(await zero('#tl-run-bad')));
  s.reply = { status: 'skipped', reason: 'plugin' };
  await w.page.click('#tl-zero'); await w.page.waitForFunction(() => /\(plugin\)/.test(document.getElementById('tl-run-bad').textContent));
  check('a zero that ncSender skips is told too', !(await visible(w.page, '#tl-run-ok')));
  s.reply = null; s.frozen = true; s.mpos = [-400, -600, -20];
  check('a zero that ncSender does not show is not called set', /does not show it yet/.test(await zero('#tl-run-warn')) && !(await visible(w.page, '#tl-run-ok')));
  check('no page errors (zero)', w.errors.length === 0, w.errors);
  await w.page.close(); s.stop();
  // nothing can be changed while the tiles are made
  s = await new Sender({ files: { 'a.nc': LINE('G21 G90') }, settings: { axis: 'y', tileLength: 800 } }).listen();
  s.loadStored('a.nc'); s.saveMs = 300; w = await open(browser, s);
  await w.page.click('#tl-create'); await w.page.waitForTimeout(200);
  check('while the tiles are made every field and button of the settings is locked, Close is not', await w.page.evaluate(() => [...document.querySelectorAll('#tl-setup input, #tl-setup button')].every((x) => x.disabled) && !document.getElementById('tl-close').disabled));
  await w.page.evaluate(() => { const o = document.getElementById('tl-overlap'); o.value = '100'; o.dispatchEvent(new Event('input')); });
  await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  check('a change that comes in anyway does not reach the saved step', s.settings.session.step === 800 && s.settings.overlap === 0 && /moved 800 mm/.test(s.files['Tiles/a/a_tile2of3.nc']), JSON.stringify(s.settings));
  await w.page.click('#tl-again'); await w.page.waitForFunction(() => !document.getElementById('tl-setup').hidden);
  check('afterwards the settings can be changed again', await w.page.isEnabled('#tl-length') && await w.page.isEnabled('#tl-axis-x'));
  s.fail.save = true; await w.page.click('#tl-create'); await w.page.waitForFunction(() => /were not created/.test(document.getElementById('tl-errors').textContent));
  check('also after a failed save', await w.page.isEnabled('#tl-length') && await w.page.isEnabled('#tl-create'));
  await w.page.close(); s.stop();
  // marks of the last job
  s = await new Sender({ files: { 'b.nc': LINE('G21 G90') }, settings: Object.assign({ safeZ: 40 }, marks) }).listen();
  s.loadStored('b.nc'); w = await open(browser, s);
  check('another program: no marks or heights of the last one, and the depth is asked again', (await w.page.inputValue('#tl-mark-z')) === '' && (await w.page.inputValue('#tl-safe')) === '' && (await w.page.inputValue('#tl-length')) === '800' && await w.page.isDisabled('#tl-create'));
  await w.page.close(); s.stop();
  // a tile with nothing to cut between two others, with marks
  s = await new Sender({ files: { 'a.nc': 'G21 G90\nG0 Z15\nM3 S9000\nG0 X10 Y10\nG1 Z-5 F100\nG0 Z15\nG0 X10 Y1700\nG1 Z-5 F100\nG0 Z15\nM5\nM30\n' }, settings: marks }).listen();
  s.loadStored('a.nc'); w = await open(browser, s);
  check('a tile with only marks is named', /Tile 2: .*only the marks for the next tile/.test(await text(w.page, '#tl-tile-list')), await text(w.page, '#tl-tile-list'));
  check('the heights that will be used are shown', /lift to Z 15, rapid down to Z 15, then down at 100 mm\/min/.test(await text(w.page, '#tl-heights-now')), await text(w.page, '#tl-heights-now'));
  await shot(w.page, '8-marks-only');
  await toTile2();
  check('it is saved, loaded and explained', /only makes the two registration marks/.test(await text(w.page, '#tl-steps')) && await visible(w.page, '#tl-zero-row') && Object.keys(s.files).length === 4);
  await w.page.close(); s.stop();
  // tiles that an earlier version made
  s = await new Sender({ files: { 'a.nc': LINE('G21 G90'), 'Tiles/a/a_tile1of2.nc': 'G21', 'Tiles/a/a_tile2of2.nc': 'G21' }, settings: { axis: 'y', tileLength: 1000, session: { source: 'a.nc', sourcePath: 'a.nc', folder: 'Tiles/a', axis: 1, step: 1000, length: 1000, marks: true, wcs: '55</b><i>', tiles: [{ path: 'Tiles/a/a_tile1of2.nc', lo: 0, hi: 1000, arrive: [] }, { path: 'Tiles/a/a_tile2of2.nc', lo: 1000, hi: 2000, arrive: [['M3', 1], [2, 3]] }], current: 0 } } }).listen();
  s.loadStored('Tiles/a/a_tile2of2.nc'); w = await open(browser, s);
  check('tiles of an earlier version: says to make them again', /made by an earlier version/.test(await text(w.page, '#tl-run-warn')));
  check('nonsense in a saved tile list is not shown or sent', !(await visible(w.page, '#tl-zero-row')) && w.errors.length === 0 && !(await w.page.$('#tl-steps i')));
  await w.page.click('#tl-again'); await w.page.waitForFunction(() => !document.getElementById('tl-setup').hidden);
  await w.page.click('#tl-create'); await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  check('made again: the warning is gone', !(await visible(w.page, '#tl-run-warn')), await text(w.page, '#tl-run-warn'));
  await w.page.close(); s.stop();
  // a router job with the controller in laser mode
  s = await new Sender({ files: { 'sign.nc': SIGN }, fw: { 32: '1' } }).listen(); s.loadStored('sign.nc'); w = await open(browser, s);
  await type(w.page, '#tl-length', '800');
  check('laser mode with a router job: refused, with the setting to change', await w.page.isDisabled('#tl-create') && /set \$32 to 0/.test(await text(w.page, '#tl-errors')));
  await shot(w.page, '9-laser-router');
  await w.page.close(); s.stop();

  // 9. New in 0.3.0: dowel pins, holes for a probe, inches, the axis, the jog buttons, tiles of 0.2.
  s = await new Sender({ files: { 'two.nc': P.twoTools(), 'wide.nc': SIGN.replace(/X/g, 'Q').replace(/Y/g, 'X').replace(/Q/g, 'Y').replace(/I(-?\d+) J(-?\d+)/g, 'I$2 J$1') }, tools: [{ toolId: 1, toolNumber: null, diameter: 6 }], jog: true }).listen();
  s.loadStored('two.nc'); w = await open(browser, s);
  await type(w.page, '#tl-length', '800'); await type(w.page, '#tl-overlap', '20'); await w.page.check('#tl-align-pins');
  check('pins: the size is asked, the bit comes from the tool library', /hole size for the dowel pins/.test(await text(w.page, '#tl-errors')) || /Z height of the bottom of the pin holes/.test(await text(w.page, '#tl-errors')), await text(w.page, '#tl-errors'));
  await type(w.page, '#tl-mark-z', '-21'); await type(w.page, '#tl-mark-size', '8');
  check('pins: places outside the job are filled in, and the bit is shown', (await w.page.inputValue('#tl-mark-a')) === '-5' && (await w.page.inputValue('#tl-mark-b')) === '165' && (await w.page.getAttribute('#tl-bit', 'placeholder')) === '6', await w.page.inputValue('#tl-mark-a') + ' ' + await w.page.inputValue('#tl-mark-b'));
  check('pins: how far below the program the holes go is told', /17 mm deeper than the deepest cut/.test(await text(w.page, '#tl-warnings')) && await w.page.isEnabled('#tl-create'), await text(w.page, '#tl-warnings') + await text(w.page, '#tl-errors'));
  await w.page.$eval('.tl-side', (e) => { e.scrollTop = 260; }); await shot(w.page, '10-pins');
  await type(w.page, '#tl-mark-size', '5');
  check('pins: a hole smaller than the bit is refused', /6 mm bit cannot make a hole of 5 mm/.test(await text(w.page, '#tl-errors')) && await w.page.isDisabled('#tl-create'));
  await type(w.page, '#tl-mark-size', '8');
  await w.page.click('#tl-create'); await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  check('pins: tile 1 drills four holes and says so', (s.files['Tiles/two/two_tile1of3.nc'].match(/^G3 .*Z-21 /gm) || []).length === 4 && /two pin holes into the spoilboard/.test(await text(w.page, '#tl-steps')));
  await w.page.click('#tl-load-next'); await w.page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  check('pins: tile 2 goes on the pins, zero stays, no marks to take', /sit on the pins/.test(await text(w.page, '#tl-steps')) && /Leave work zero where it is/.test(await text(w.page, '#tl-steps')) && !(await visible(w.page, '#tl-zero-row')));
  check('no page errors (pins)', w.errors.length === 0, w.errors);
  await shot(w.page, '10-pins-run');
  await w.page.close();
  // the axis that is too long is found; holes for a probe; the jog buttons of ncSender
  s.loadStored('wide.nc'); w = await open(browser, s);
  check('a job that is long along X is split along X', /2000 × 300 mm/.test(await text(w.page, '#tl-meta')) && await w.page.$eval('#tl-axis-x', (e) => e.className === 'on') && (await w.page.inputValue('#tl-length')) === '830', await text(w.page, '#tl-meta'));
  await w.page.check('#tl-align-marks'); await type(w.page, '#tl-mark-z', '-5'); await type(w.page, '#tl-mark-size', '10'); await type(w.page, '#tl-bit', '6');
  check('marks with a size are holes', await visible(w.page, '#tl-bit-row') && await w.page.isEnabled('#tl-create'), await text(w.page, '#tl-errors'));
  await w.page.click('#tl-create'); await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  await w.page.click('#tl-load-next'); await w.page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  check('with holes the 3D probe is explained, and ncSender\'s jog buttons are in the window', /ncSender's own Center probe/.test(await text(w.page, '#tl-lineup-hint')) && await visible(w.page, '#tl-jog') && (await w.page.$$('nc-jog-control')).length === 1);
  s.mpos = [-333, -900, -20]; await w.page.waitForFunction(() => /X507/.test(document.getElementById('tl-dro').textContent));
  check('the position is live', true);
  await shot(w.page, '11-holes-run');
  check('no page errors (holes)', w.errors.length === 0, w.errors);
  await w.page.close(); s.stop();
  // drilling cycles are tiled
  s = await new Sender({ files: { 'drill.nc': P.drilling() } }).listen(); s.loadStored('drill.nc'); w = await open(browser, s);
  await type(w.page, '#tl-length', '800'); await w.page.click('#tl-create'); await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  check('a drilling program is tiled, as moves', s.saves.length === 3 && s.saves.every((f) => run(s.files[f]).errors.length === 0 && !/G8[1-9]/.test(s.files[f])));
  await w.page.close(); s.stop();
  // 10. New in 0.4.0: where X0 Y0 is. A program with its zero in the middle of the back, longer than the travel.
  const BACK = 'G21 G90\nG0 Z15\nM3 S18000\nG0 X-150 Y-2000\nG0 Z5\nG1 Z-2 F300\nG1 Y0 F1500\nG1 X150\nG1 Y-2000\nG1 X-150\nG0 Z15\nM5\nM30\n';
  s = await new Sender({ files: { 'back.nc': BACK, 'a.nc': LINE('G21 G90') } }).listen(); s.loadStored('back.nc'); w = await open(browser, s);
  await type(w.page, '#tl-length', '800');
  check('zero: the program\'s own to start with, and what that means is told', (await text(w.page, '#tl-zero-name')) === "The program's own zero" && /X -150 to 150 mm, Y -2000 to -1200 mm/.test(await text(w.page, '#tl-zero-hint')) && !(await visible(w.page, '#tl-zero-own')) && !(await w.page.$('#tl-zero-grid .on')), await text(w.page, '#tl-zero-hint'));
  const reach = { bl: '0 to 300 mm, Y -800 to 0', bc: '-150 to 150 mm, Y -800 to 0', br: '-300 to 0 mm, Y -800 to 0', ml: '0 to 300 mm, Y -400 to 400', mc: '-150 to 150 mm, Y -400 to 400', mr: '-300 to 0 mm, Y -400 to 400', fc: '-150 to 150 mm, Y 0 to 800', fr: '-300 to 0 mm, Y 0 to 800', fl: '0 to 300 mm, Y 0 to 800' };
  for (const z of Object.keys(reach)) {
    await w.page.click('[data-zero=' + z + ']');
    check('zero ' + z + ': chosen, named, and the reach follows', (await text(w.page, '#tl-zero-hint')).includes('X ' + reach[z] + ' mm') && (await w.page.$$('#tl-zero-grid .on')).length === 1 && await w.page.getAttribute('[data-zero=' + z + ']', 'aria-pressed') === 'true' && (await text(w.page, '#tl-zero-name')).toLowerCase() === (await w.page.getAttribute('[data-zero=' + z + ']', 'aria-label')).toLowerCase(), await text(w.page, '#tl-zero-hint'));
  }
  await w.page.click('#tl-zero-own'); check('zero: back to the program\'s own', !(await w.page.$('#tl-zero-grid .on')) && /Y -2000 to -1200/.test(await text(w.page, '#tl-zero-hint')));
  await w.page.click('[data-zero=fl]'); await w.page.waitForTimeout(100); await shot(w.page, '12-zero');
  await w.page.click('#tl-create'); await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  check('zero: the tiles are written from it, and the steps say where to set it', s.saves.length === 3 && s.settings.zero === 'fl' && s.settings.session.zero === 'fl' && s.settings.session.tiles.every((t) => Math.abs(t.min[0]) < 1e-4 && Math.abs(t.min[1]) < 1e-4) && /Set X0 Y0 at the front left corner of the area this tile cuts/.test(await text(w.page, '#tl-steps')) && /X 0 to 300 mm and Y 0 to 800 mm/.test(await text(w.page, '#tl-steps')), await text(w.page, '#tl-steps'));
  await w.page.waitForTimeout(150); await shot(w.page, '12-zero-run');
  await w.page.click('#tl-again'); await w.page.waitForFunction(() => !document.getElementById('tl-setup').hidden);
  check('zero: kept for this program', await w.page.$eval('[data-zero=fl]', (e) => e.className === 'on'));
  check('zero: no machine command was sent, no page errors', s.commands.length === 0 && w.errors.length === 0, w.errors);
  await w.page.close();
  s.loadStored('a.nc'); w = await open(browser, s);
  check('zero: another program starts with its own', !(await w.page.$('#tl-zero-grid .on')));
  await w.page.close();
  for (const size of [{ width: 1920, height: 1080 }, { width: 1024, height: 768 }, { width: 800, height: 480 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    w = await open(browser, s, size); await w.page.click('[data-zero=br]');
    const cut = await w.page.evaluate(() => { const g = document.getElementById('tl-zero-grid').getBoundingClientRect(), c = document.querySelector('#tl-setup .tl-zero').parentNode.getBoundingClientRect(), t = document.querySelector('#tl-setup .tl-zero-text').getBoundingClientRect(); return g.width >= 132 && g.height >= 132 && g.right <= t.left + 1 && t.right <= c.right && t.width > 60; });
    check('zero: fits at ' + size.width + ' x ' + size.height, cut && await noSideScroll(w.page) && w.errors.length === 0); await shot(w.page, '13-zero-' + size.width);
    await w.page.close();
  }
  s.stop();
  // the marks follow the zero that was chosen, also when the tile is read and written again to turn it
  s = await new Sender({ files: { 'sign.nc': SIGN } }).listen(); s.loadStored('sign.nc'); w = await open(browser, s);
  await type(w.page, '#tl-length', '800'); await w.page.click('[data-zero=br]'); await w.page.check('#tl-align-marks'); await type(w.page, '#tl-mark-a', '10'); await type(w.page, '#tl-mark-b', '290'); await type(w.page, '#tl-mark-z', '-0.5');
  await w.page.click('#tl-create'); await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden); await w.page.close();
  w = await open(browser, s); await w.page.click('#tl-load-next'); await w.page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  check('zero with marks: mark A is told from the chosen zero', /Mark A becomes X -290, Y -800/.test(await text(w.page, '#tl-spot-a-text')), await text(w.page, '#tl-spot-a-text'));
  s.mpos = [-600, -900, -20]; await w.page.click('#tl-take-a'); await w.page.waitForFunction(() => document.getElementById('tl-spot-a').className.includes('done'));
  s.mpos = [-600 + 280 * Math.cos(0.01), -900 + 280 * Math.sin(0.01), -20]; await w.page.click('#tl-take-b'); await w.page.waitForFunction(() => !document.getElementById('tl-lineup').disabled);
  s.mpos = [-600, -900, -20]; await w.page.click('#tl-lineup'); await w.page.waitForFunction(() => !document.getElementById('tl-run-ok').hidden || !document.getElementById('tl-run-warn').hidden || !document.getElementById('tl-run-bad').hidden);
  const zp = TL.plan(TL.analyze(SIGN), s.settings.session.made_from.settings);
  check('zero with marks: the turned tile and the zero line match', /G10 L20 P\d X-290 Y-800$/.test(s.commands.join()) && s.files['Tiles/sign/sign_tile2of3.nc'] === TL.generate(SIGN, TL.analyze(SIGN), zp, 1, TL.lineUp(zp.tiles[1].arrive, s.settings.session.found.a, s.settings.session.found.b).turn).gcode, s.commands);
  check('zero with marks: no page errors', w.errors.length === 0, w.errors);
  await w.page.close(); s.stop();
  // 11. New in 0.5.0: whole parts, the check, and Claude (a stand-in answers for api.anthropic.com).
  const DISCS = P.discs();
  s = await new Sender({ files: { 'discs.nc': DISCS }, whole: true, settings: {}, fw: { 131: '260' }, tools: [{ toolId: 1, toolNumber: null, diameter: 6 }] }).listen(); s.loadStored('discs.nc'); w = await open(browser, s);
  const asked = []; let answer = null;
  await w.page.route('https://api.anthropic.com/**', async (route) => {
    const q = route.request(); if (q.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    asked.push({ headers: q.headers(), body: JSON.parse(q.postData()) }); const a = answer(); if (a === 'drop') return route.abort(); if (a.wait) await new Promise((r) => setTimeout(r, a.wait));
    return route.fulfill({ status: a.status || 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: a.raw !== undefined ? a.raw : JSON.stringify(a.body) }).catch(() => {});
  });
  const reply = (o, stop) => ({ body: { stop_reason: stop || 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(Object.assign({ verdict: 'good', summary: 'Looks fine.', findings: [], changes: [] }, o)) }] } });
  const out = () => text(w.page, '#tl-check-out'), done = (re) => w.page.waitForFunction((r) => new RegExp(r).test(document.getElementById('tl-check-out').textContent), re);
  await type(w.page, '#tl-length', '230');
  check('whole parts: on by itself, and what moved is told', await w.page.isChecked('#tl-whole') && /108 parts are cut whole, 24 moved to the next tile because they did not fit/.test(await text(w.page, '#tl-summary')) && /move 200 mm/.test(await text(w.page, '#tl-tile-list')) && await w.page.isDisabled('#tl-even'), await text(w.page, '#tl-summary') + await text(w.page, '#tl-tile-list'));
  await w.page.waitForTimeout(120); await shot(w.page, '14-whole');
  await w.page.click('#tl-check'); await done('Every cut');
  check('check: all good, without a key and without the internet', (await w.page.$$('#tl-check-out li.ok')).length === 8 && !(await w.page.$('#tl-check-out li.problem')) && asked.length === 0, await out());
  // The free way: no key, the person carries the question and the answer
  await w.page.context().route(/^https:\/\/(claude\.ai|chatgpt\.com|gemini\.google\.com)\//, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'chat' }));
  await w.page.click('#tl-ask'); await w.page.waitForSelector('#tl-copy');
  check('free: two steps, no key and nothing sent', (await w.page.$$('.tl-steps2 li')).length === 2 && asked.length === 0 && (await w.page.getAttribute('#tl-copy', 'href')) === 'https://claude.ai/new' && /Every cut of the program/.test(await out()));
  await w.page.evaluate(() => { window.__copied = ''; document.addEventListener('copy', () => { window.__copied = document.activeElement.value || ''; }); Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); });
  await w.page.$eval('#tl-check-card', (e) => e.scrollIntoView()); await shot(w.page, '17-free');
  const [chat] = await Promise.all([w.page.context().waitForEvent('page'), w.page.click('#tl-copy')]);
  check('free: the chat opens, the question is copied, also without https', chat.url() === 'https://claude.ai/new' && await w.page.waitForFunction(() => /^Copied/.test(document.getElementById('tl-copied').textContent)).then(() => true)); await chat.close();
  const q17 = await w.page.evaluate(() => window.__copied);
  check('free: the question has the plan, not the program, its name or comments', /Answer with one JSON code block/.test(q17) && JSON.parse(q17.split('THE PLAN TO CHECK:\n')[1]).tiles.length === 3 && !/discs|Tiling: tile/.test(q17) && q17.length < 14000, q17.length);
  await w.page.evaluate(() => { document.execCommand = () => false; }); const [chat2] = await Promise.all([w.page.context().waitForEvent('page'), w.page.click('#tl-copy')]); await chat2.close(); await w.page.waitForSelector('#tl-question');
  check('free: when copying is not possible the text is there to select', (await w.page.inputValue('#tl-question')) === q17);
  for (const [t, re] of [[q17, /That is the question/], ['Sure, it looks fine!', /No answer was found/], ['{"verdict":"good", "summ', /No answer was found/], ['{"a":1}', /could not be read/], ['{oops}', /could not be read/], ['', /^$/]]) { await w.page.fill('#tl-paste', t); check('free: a wrong paste is told: ' + t.slice(0, 20), re.test(await text(w.page, '#tl-paste-bad')) && !(await w.page.$('#tl-ai-said'))); }
  await w.page.fill('#tl-paste', 'Here it is:\n```json\n{“verdict”:"look","summary":"Use <i>longer</i> tiles.","findings":[{"level":"warning","text":"Few parts in tile 3."}],"changes":[{"setting":"tileLength","value":250,"why":"Fits."},{"setting":"safeZ","value":"1","why":"Faster."},]}\n```\nHope it helps!');
  check('free: the answer is read, with the same guards as with a key', /Claude: Use <i>longer<\/i> tiles/.test(await out()) && /Tile length: 230 mm to 250 mm/.test(await out()) && /Not used: Safe height/.test(await out()) && !!(await w.page.$('#tl-use')) && asked.length === 0, await out());
  await shot(w.page, '17-free-answer');
  await w.page.$eval('#tl-key-box', (e) => { e.open = true; });
  await w.page.fill('#tl-key', ' sk-ant-test-1234 '); await w.page.click('#tl-key-save');
  check('Claude: the key is kept in the browser, not in ncSender, and not shown', !JSON.stringify([s.settings, s.puts]).includes('sk-ant') && (await w.page.getAttribute('#tl-key', 'placeholder')) === 'Saved, ends in 1234' && (await w.page.inputValue('#tl-key')) === '');
  answer = () => reply({ verdict: 'look', summary: 'A <b>longer</b> tile saves a move.', findings: [{ level: 'warning', text: 'The last tile holds few parts.' }], changes: [{ setting: 'tileLength', value: '250', why: 'Your travel allows it.' }, { setting: 'safeZ', value: '1', why: 'Faster.' }, { setting: 'zero', value: 'fl', why: 'Easy to reach.' }] });
  await w.page.click('#tl-ask'); await done('longer');
  const sent = asked[0];
  check('Claude: the request is what the API wants', sent.headers['x-api-key'] === 'sk-ant-test-1234' && sent.headers['anthropic-version'] === '2026-10-21' && sent.headers['anthropic-dangerous-direct-browser-access'] === 'true' && sent.body.model === 'claude-haiku-5-5' && !('effort' in sent.body.output_config) && sent.body.output_config.format.type === 'json_schema', JSON.stringify(sent.headers));
  const data = JSON.parse(sent.body.messages[0].content);
  check('Claude: is told the numbers, not the whole program, its name or its comments', data.tiles.length === 3 && data.tiles[1].movedHereBecauseTheyDidNotFit === 12 && data.check.every((c) => c.ok !== false) && !/discs|Tiling: tile/.test(sent.body.messages[0].content) && sent.body.messages[0].content.length < DISCS.length / 2, sent.body.messages[0].content.length);
  check('Claude: the answer is shown as text, a lower safe height is turned down', !(await w.page.$('#tl-ai-said b + b')) && /Tile length: 230 mm to 250 mm/.test(await out()) && /Not used: Safe height \(Z\) 1/.test(await out()) && (await w.page.inputValue('#tl-length')) === '230', await out());
  await w.page.$eval('#tl-check-card', (e) => e.scrollIntoView()); await shot(w.page, '14-claude');
  await w.page.click('#tl-use'); await done('settings are changed');
  check('Claude: Use these settings fills them in, checks again and saves nothing', (await w.page.inputValue('#tl-length')) === '250' && await w.page.$eval('[data-zero=fl]', (e) => e.className === 'on') && s.saves.length === 0 && s.commands.length === 0);
  await w.page.click('#tl-undo'); await done('as they were'); check('Claude: Undo', (await w.page.inputValue('#tl-length')) === '230' && !(await w.page.$('#tl-zero-grid .on')));
  for (const [name, a, re] of [['a wrong key', () => ({ status: 401, body: { error: { message: 'x' } } }), 'key was not accepted'], ['too many requests', () => ({ status: 429, body: {} }), 'Too many requests'], ['overloaded', () => ({ status: 529, raw: 'x' }), 'busy'], ['a refused request', () => ({ status: 400, body: { error: { message: 'credit <i>low' } } }), '400: credit <i>low'],
    ['no internet', () => 'drop', "couldn't be reached"], ['a cut-off answer', () => reply({}, 'max_tokens'), 'complete answer'], ['a refusal', () => reply({}, 'refusal'), 'complete answer'], ['an answer that is not JSON', () => ({ body: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] } }), 'could not be read'], ['an empty answer', () => ({ raw: '' }), 'complete answer'], ['nonsense in the lists', () => reply({ findings: [null, 5, {}], changes: [null, { setting: 'markZ', value: '-99', why: '' }] }), 'Looks fine']]) {
    answer = a; await w.page.click('#tl-ask'); await done(re); check('Claude: ' + name + ' is told, and the check stays', /Every cut of the program is in a tile/.test(await out()) && !(await w.page.$('#tl-use')) && await w.page.isEnabled('#tl-ask'));
  }
  // ChatGPT and Gemini: their own keys, requests and answers
  const others = [];
  for (const host of ['https://api.openai.com/**', 'https://generativelanguage.googleapis.com/**']) await w.page.route(host, async (route) => {
    const q = route.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }; if (q.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    others.push({ url: q.url(), headers: q.headers(), body: JSON.parse(q.postData()) }); const a = answer();
    return route.fulfill({ status: a.status || 200, headers: Object.assign({ 'content-type': 'application/json' }, cors), body: JSON.stringify(a.body) });
  });
  const aiText = (o) => JSON.stringify(Object.assign({ verdict: 'good', summary: 'Hello from the other one.', findings: [], changes: [{ setting: 'overlap', value: '10', why: 'x' }] }, o)), before3 = asked.length;
  await w.page.click('[data-ai=chatgpt]');
  check('ChatGPT: chosen, without a key of its own yet', (await text(w.page, '#tl-ask')) === 'Check with ChatGPT' && (await w.page.getAttribute('#tl-key-link', 'href')) === 'https://platform.openai.com/api-keys' && /Create new secret key/.test(await text(w.page, '.tl-how')) && (await w.page.getAttribute('#tl-key', 'placeholder')) === 'sk-…' && (await w.page.getAttribute('#tl-model', 'placeholder')) === 'gpt-6-luna');
  await w.page.click('#tl-ask'); await w.page.waitForSelector('#tl-copy'); check('ChatGPT: the key of Claude is not used for it, the free way is shown', (await w.page.getAttribute('#tl-copy', 'href')) === 'https://chatgpt.com' && others.length === 0); await w.page.$eval('#tl-key-box', (e) => { e.open = true; });
  await w.page.fill('#tl-key', 'sk-openai-5678'); await w.page.click('#tl-key-save');
  answer = () => ({ body: { status: 'completed', output: [{ type: 'reasoning', summary: [] }, { type: 'message', content: [{ type: 'output_text', text: aiText() }] }] } });
  await w.page.click('#tl-ask'); await done('Hello from'); let o1 = others[0];
  check('ChatGPT: the request and the answer', o1.url === 'https://api.openai.com/v1/responses' && o1.headers.authorization === 'Bearer sk-openai-5678' && !o1.headers['x-api-key'] && o1.body.model === 'gpt-6-luna' && o1.body.store === false && o1.body.text.format.strict === true && /ChatGPT: Hello/.test(await out()) && /Overlap: 0 mm to 10 mm/.test(await out()) && /ChatGPT can be wrong/.test(await out()), await out());
  answer = () => ({ body: { status: 'incomplete', output: [] } }); await w.page.click('#tl-ask'); await done('ChatGPT did not give a complete answer');
  answer = () => ({ body: { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] } }); await w.page.click('#tl-ask'); await done('is looking'); await done('ChatGPT did not give a complete answer');
  answer = () => ({ status: 404, body: { error: { message: 'x' } } }); await w.page.click('#tl-ask'); await done('does not know the model gpt-6-luna');
  await w.page.click('[data-ai=gemini]'); check('Gemini: the last answer goes away with the choice', (await out()) === '' && (await text(w.page, '#tl-ask')) === 'Check with Gemini');
  await w.page.$eval('#tl-key-box', (e) => { e.open = true; }); await w.page.fill('#tl-key', 'AIza-9999'); await w.page.fill('#tl-model', 'gemini-x/../y'); await w.page.click('#tl-key-save');
  answer = () => ({ body: { candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true, text: 'hm' }, { text: aiText() }] } }] } });
  await w.page.click('#tl-ask'); await done('Hello from'); o1 = others[others.length - 1];
  check('Gemini: the request, another model and the answer', o1.url === 'https://generativelanguage.googleapis.com/v1beta/models/gemini-x%2F..%2Fy:generateContent' && o1.headers['x-goog-api-key'] === 'AIza-9999' && !o1.headers.authorization && !!o1.body.generationConfig.responseJsonSchema && /Gemini: Hello/.test(await out()), o1.url);
  await w.page.$eval('#tl-key-box', (e) => { e.open = true; }); await w.page.fill('#tl-model', ''); await w.page.click('#tl-key-save');
  for (const [a, re] of [[() => ({ body: { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: aiText() }] } }] } }), 'Gemini did not give a complete answer'], [() => ({ body: { promptFeedback: {} } }), 'Gemini did not give a complete answer'], [() => ({ status: 400, body: { error: { message: 'API key not valid.' } } }), 'key was not accepted'], [() => ({ status: 429, body: {} }), 'credit of your account']]) { answer = a; await w.page.click('#tl-ask'); await done(re); }
  await w.page.$eval('#tl-key-box', (e) => { e.open = true; e.scrollIntoView(); }); await shot(w.page, '16-key');
  check('Gemini: the link to its own key page opens outside the window', (await w.page.$eval('#tl-key-link', (e) => [e.href, e.target, e.rel, e.textContent].join())) === 'https://aistudio.google.com/apikey,_blank,noopener noreferrer,aistudio.google.com/apikey');
  check('Gemini: an empty model is the suggested one again', /models\/gemini-3.1-flash-lite:/.test(others[others.length - 1].url));
  await w.page.$eval('#tl-check-card', (e) => e.scrollIntoView()); await shot(w.page, '16-gemini');
  check('AI: three keys, each only in the browser and only for its own company', asked.length === before3 && !/sk-openai|AIza|sk-ant/.test(JSON.stringify([s.settings, s.puts])) && !others.some((q) => /sk-ant/.test(JSON.stringify(q))) && await w.page.evaluate(() => localStorage.getItem('community.tiling.claude-key') === 'sk-ant-test-1234' && localStorage.getItem('community.tiling.ai') === 'gemini'));
  await w.page.$eval('#tl-key-box', (e) => { e.open = true; }); await w.page.click('#tl-key-forget'); await w.page.click('[data-ai=chatgpt]'); await w.page.click('#tl-key-forget'); await w.page.click('[data-ai=claude]'); check('Claude: its key of 0.5.0 is still there, and its own link', (await w.page.getAttribute('#tl-key-link', 'href')) === 'https://platform.claude.com/settings/keys' && /1234/.test(await w.page.getAttribute('#tl-key', 'placeholder')));
  await w.page.$eval('#tl-key-box', (e) => { e.open = false; });
  answer = () => Object.assign(reply({ summary: 'Too late.' }), { wait: 700 });
  await w.page.click('#tl-ask'); await done('looking at'); await type(w.page, '#tl-length', '240'); await w.page.waitForTimeout(1100);
  check('Claude: an answer about other settings is not shown', (await out()) === '', await out());
  await w.page.click('#tl-key-box summary'); await w.page.click('#tl-key-forget'); check('Claude: the key can be forgotten', await w.page.evaluate(() => Object.keys(localStorage).filter((k) => /key$/.test(k)).length) === 0 && !(await w.page.isVisible('#tl-key-forget')));
  await type(w.page, '#tl-length', '230'); await w.page.check('#tl-align-marks'); await type(w.page, '#tl-mark-a', '-420'); await type(w.page, '#tl-mark-b', '420'); await type(w.page, '#tl-mark-z', '-0.5');
  await w.page.click('#tl-create'); await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  await w.page.close(); w = await open(browser, s); await w.page.click('#tl-load-next'); await w.page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  check('whole parts: the steps name the move of this tile', /200 mm towards Y minus/.test(await text(w.page, '#tl-steps')), await text(w.page, '#tl-steps')); await w.page.waitForTimeout(250); await shot(w.page, '14-whole-run');
  s.mpos = [-600, -400, -20]; await w.page.click('#tl-take-a'); await w.page.waitForFunction(() => document.getElementById('tl-spot-a').className.includes('done'));
  s.mpos = [240 - 0, -400, -20]; await w.page.click('#tl-take-b'); await w.page.waitForFunction(() => !document.getElementById('tl-lineup').disabled);
  await w.page.click('#tl-lineup'); for (let i = 0; i < 60 && !s.commands.length && !(await visible(w.page, '#tl-run-bad')); i++) await w.page.waitForTimeout(100); await w.page.waitForTimeout(900);
  check('whole parts: a tile read back and written again is planned the same', s.settings.session.tiles[1].turned === 0 && s.commands.length === 1 && w.errors.length === 0, JSON.stringify([s.commands, s.settings.session.tiles[1], await text(w.page, '#tl-run-bad'), w.errors]));
  await w.page.close(); s.stop();
  for (const size of [{ width: 390, height: 844 }, { width: 320, height: 640 }, { width: 800, height: 480 }, { width: 1920, height: 1080 }]) {
    s = await new Sender({ files: { 'discs.nc': DISCS }, whole: true, settings: {}, fw: { 131: '260' } }).listen(); s.loadStored('discs.nc'); w = await open(browser, s, size);
    await type(w.page, '#tl-length', '230'); await w.page.click('#tl-key-box summary'); await w.page.click('#tl-check'); await w.page.waitForFunction(() => /Every cut/.test(document.getElementById('tl-check-out').textContent)); await w.page.$eval('#tl-check-card', (e) => e.scrollIntoView());
    check('check card fits at ' + size.width + ' x ' + size.height, await noSideScroll(w.page) && await w.page.evaluate(() => { const c = document.getElementById('tl-check-card').getBoundingClientRect(); return [...document.querySelectorAll('#tl-check-card *')].every((e) => e.getBoundingClientRect().right <= c.right + 1); }) && w.errors.length === 0); await shot(w.page, '15-check-' + size.width);
    await w.page.close(); s.stop();
  }
  // inches
  s = await new Sender({ files: { 'a.nc': LINE('G21 G90') }, units: 'imperial' }).listen(); s.loadStored('a.nc'); w = await open(browser, s);
  check('inches: fields, hints and numbers', (await w.page.inputValue('#tl-length')) === '48' && /Y travel is 49.21 in/.test(await text(w.page, '#tl-length-hint')) && (await text(w.page, '#tl-stat-step')) === '48 in' && (await text(w.page, '#tl-setup .tl-unit')) === 'in', await w.page.inputValue('#tl-length') + await text(w.page, '#tl-length-hint'));
  await type(w.page, '#tl-length', '31.5'); await w.page.click('#tl-create'); await w.page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  check('inches: kept in mm, and the tile is cut at 31.5 in', Math.abs(s.settings.tileLength - 800.1) < 1e-6 && /G1 Y800\.1 F500/.test(s.files['Tiles/a/a_tile1of3.nc']));
  await w.page.click('#tl-load-next'); await w.page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  check('inches: the step', /31.5 in towards Y minus/.test(await text(w.page, '#tl-steps')) && w.errors.length === 0, w.errors);
  await w.page.close(); s.stop();
  // tiles of 0.2: still good, set zero as before, but they cannot be turned
  s = await new Sender({ files: { 'a.nc': LINE('G21 G90'), 'Tiles/a/a_tile1of2.nc': 'G21', 'Tiles/a/a_tile2of2.nc': 'G21' }, settings: { axis: 'y', tileLength: 1000, session: { source: 'a.nc', sourcePath: 'a.nc', folder: 'Tiles/a', axis: 1, step: 1000, length: 1000, made: 2, marks: true, wcs: null, tiles: [{ path: 'Tiles/a/a_tile1of2.nc', lo: 0, hi: 1000, arrive: [] }, { path: 'Tiles/a/a_tile2of2.nc', lo: 1000, hi: 2000, arrive: [[0, 0], [100, 0]] }], current: 1, found: { tile: 1, a: ['x'], b: [1, 2], at: Date.now() } } } }).listen();
  s.fail.settings = s.fail.tools = true;
  s.loadStored('Tiles/a/a_tile2of2.nc'); w = await open(browser, s);
  check('tiles of 0.2: no warning, nonsense in saved positions is dropped', !(await visible(w.page, '#tl-run-warn')) && !(await w.page.$('.tl-spot.done')));
  s.mpos = [-600, -900, 0]; await w.page.click('#tl-take-a'); await w.page.waitForFunction(() => document.getElementById('tl-spot-a').className.includes('done'));
  s.mpos = [-500, -900, 0]; await w.page.click('#tl-take-b'); await w.page.waitForFunction(() => !document.getElementById('tl-lineup').disabled);
  await w.page.click('#tl-lineup'); await w.page.waitForFunction(() => /made by an earlier version.*create them again/.test(document.getElementById('tl-run-bad').textContent));
  check('tiles of 0.2: Line up says to create them again, the file is untouched', s.files['Tiles/a/a_tile2of2.nc'] === 'G21' && s.commands.length === 0);
  s.mpos = [-600, -900, 0]; await w.page.click('#tl-zero'); await w.page.waitForFunction(() => !document.getElementById('tl-run-ok').hidden || !document.getElementById('tl-run-warn').hidden);
  check('tiles of 0.2: zero from mark A still works', s.commands.join() === 'G21 G10 L20 P0 X0 Y0' && w.errors.length === 0, s.commands);
  // time passes: nothing is asked again and again after the window is gone
  await w.page.evaluate(() => { window.__n = 0; const f = window.fetch; window.fetch = function () { window.__n++; return f.apply(this, arguments); }; document.querySelector('.plugin-dialog-content').innerHTML = ''; });
  await w.page.waitForTimeout(1500); const n1 = await w.page.evaluate(() => window.__n); await w.page.waitForTimeout(1500);
  check('after the window is closed ncSender is left alone', (await w.page.evaluate(() => window.__n)) === n1 && w.errors.length === 0, w.errors);
  await w.page.close(); s.stop();

  await browser.close();
  console.log('\n' + (count - failed) + ' of ' + count + ' window checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
