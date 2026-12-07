/* End-to-end checks of the real Tiling window against the simulated ncSender in sim.cjs.
   Needs Playwright with Chromium. Usage: node tests/e2e/run_e2e.cjs [screenshot-folder] */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { chromium } = require('playwright');
const { Sender } = require('./sim.cjs');
const P = require('../programs.cjs');
const { run } = require('../sim.cjs');

const ROOT = path.join(__dirname, '..', '..');
const SHOTS = process.argv[2] || null;
const HTML = fs.readFileSync(path.join(ROOT, 'plugin', 'config.html'), 'utf8');
const sandbox = {};
vm.runInNewContext(/\/\* TL-CORE-START[\s\S]*?\/\* TL-CORE-END \*\//.exec(HTML)[0] + '\nthis.TL = TL;', sandbox);
const TL = sandbox.TL;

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
  const browser = await chromium.launch();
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
  const drawn = await w.page.evaluate(() => { const c = document.getElementById('tl-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
  check('the preview is drawn', drawn > 5000, drawn);
  // X to the right and Y up, as in ncSender: a job that is long along Y is drawn tall, tile 1 at the bottom.
  const view = await w.page.evaluate(() => {
    const c = document.getElementById('tl-canvas'), g = c.getContext('2d');
    const px = (x, y) => Array.from(g.getImageData(Math.round(x), Math.round(y), 1, 1).data);
    const nearest = (p) => { const cols = { blue: [74, 144, 226], orange: [245, 166, 35], green: [67, 160, 71] }; let best = 'none', d = 1e9; if (p[3] < 10) return best; for (const k in cols) { const e = Math.abs(cols[k][0] - p[0]) + Math.abs(cols[k][1] - p[1]) + Math.abs(cols[k][2] - p[2]); if (e < d) { d = e; best = k; } } return best; };
    const x = c.width / 2 + 31, pad = 60, h = c.height - 2 * pad;
    return { w: c.width, h: c.height, bottom: nearest(px(x, pad + h * 0.87)), middle: nearest(px(x, pad + h * 0.53)), top: nearest(px(x, pad + h * 0.07)) };
  });
  check('the picture is upright: taller than wide for a job that is long along Y', view.h > view.w, JSON.stringify(view));
  check('Y points up: tile 1 is at the bottom, tile 3 at the top', view.bottom === 'blue' && view.middle === 'orange' && view.top === 'green', JSON.stringify(view));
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
  check('idle: one G10 L20 is sent for X and Y only', JSON.stringify(s.commands) === JSON.stringify(['G10 L20 P0 X10 Y10']), s.commands);
  check('the work offset now puts mark A under the bit', s.wco[0] === -510 && s.wco[1] === -710 && s.wco[2] === -60, s.wco);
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
  s.files['drill.nc'] = 'G21 G90\nG0 X0 Y0\nG81 X5 Y5 Z-5 R2 F100\n'; s.loadStored('drill.nc');
  w = await open(browser, s);
  check('drilling cycles: refused with the line number', /cannot be tiled\. Line 3: drilling cycles/.test(await text(w.page, '#tl-problem')), await text(w.page, '#tl-problem'));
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
  s.fail.firmware = false; s.fw['32'] = '1'; s.settings = {};
  w = await open(browser, s);
  check('laser mode: the heights are hidden', !(await visible(w.page, '#tl-heights-card')));
  await type(w.page, '#tl-length', '800');
  await w.page.check('#tl-align-marks');
  check('laser mode: marks are refused', /not made in laser mode/.test(await text(w.page, '#tl-errors')) && (await w.page.isDisabled('#tl-create')));
  await w.page.check('#tl-align-move');
  await w.page.click('#tl-axis-x');
  check('switching to X takes the X travel', (await w.page.inputValue('#tl-length')) === '830' && /One tile|fits in one tile/.test((await text(w.page, '#tl-summary')) + (await text(w.page, '#tl-warnings'))));
  await w.page.close();
  s.fw['32'] = '0'; s.settings = {}; s.wco = [-840, -700, -60]; s.update = { hasUpdate: true, currentVersion: '0.1.0', latestVersion: '0.2.0', releaseNotes: "## What's Changed\n### New Features\n- **Tiles**: something new." };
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
    await w.page.click('#tl-close-2');
    const closed = await w.page.waitForFunction(() => window.__closed === 1, null, { timeout: 3000 }).then(() => true, () => false);
    check(tag + ': Close asks ncSender to close the window', closed && w.errors.length === 0, w.errors);
    await w.page.close();
    s.stop();
  }

  await browser.close();
  console.log('\n' + (count - failed) + ' of ' + count + ' window checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
