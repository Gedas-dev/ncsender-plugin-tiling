/* Records docs/window.gif and docs/tiles.png from the real window against the simulated ncSender.
   Usage: node tests/e2e/record_gif.cjs  (needs Playwright with Chromium or Chrome, and ffmpeg) */
'use strict';
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const { Sender } = require('./sim.cjs');
const { kit } = require('./kit.cjs');
const P = require('../programs.cjs');
const docs = (f) => path.join(__dirname, '..', '..', 'docs', f);

(async () => {
  const s = await new Sender({ files: { 'long sign.nc': P.showpiece() } }).listen();
  s.loadStored('long sign.nc');
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const page = await browser.newPage({ viewport: { width: 1000, height: 1080 } });
  await page.goto(s.url);
  await page.waitForFunction(() => document.getElementById('tl-wait').hidden);
  const k = kit(page, { caption: 'bottom:18px' }); await k.setup();
  const type = async (sel, value) => {
    await k.click(sel, 0.1); await page.fill(sel, '');
    for (const ch of String(value)) { await page.type(sel, ch); await k.snap(0.22); }
    await k.hold(0.9);
  };
  await k.caption('The loaded program is longer than the machine'); await k.hold(2.6);
  await k.caption('Set how far the machine cuts in one go'); await type('#tl-length', '800'); await k.hold(1.8);
  await k.caption('Overlap: the strip between two tiles is cut twice'); await type('#tl-overlap', '20'); await k.hold(1.6);
  await k.caption('Heights are read from the program'); await k.click('#tl-heights summary', 0.4); await k.hold(2.0);
  await k.pointAt('#tl-heights-now'); await k.hold(2.0); await k.click('#tl-heights summary', 0.2);
  await k.caption('Registration marks help line up the next tile'); await k.click('#tl-align-marks', 0.4); await k.hold(1.2);
  await type('#tl-mark-a', '10'); await type('#tl-mark-b', '290'); await type('#tl-mark-z', '-0.5'); await k.hold(1.8);
  await k.caption('Create the tiles: tile 1 is loaded'); await k.click('#tl-create', 0.8);
  await page.waitForFunction(() => !document.getElementById('tl-run').hidden); await k.hold(3.0);
  await k.caption('Tile 1 is cut. Load tile 2'); await k.click('#tl-load-next', 0.8);
  await page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent)); await k.hold(1.6);
  await page.evaluate(() => ['demo-pointer', 'demo-cap'].forEach((id) => { document.getElementById(id).style.visibility = 'hidden'; }));
  await page.locator('.dlg').screenshot({ path: docs('tiles.png') });
  await page.evaluate(() => ['demo-pointer', 'demo-cap'].forEach((id) => { document.getElementById(id).style.visibility = ''; }));
  await k.caption('The steps say how far to move the material'); await k.pointAt('#tl-steps li'); await k.hold(3.2);
  await k.caption('Bit over mark A: set X/Y zero'); s.mpos = [-600, -1225, -20]; await k.click('#tl-zero', 1.4);
  await page.waitForFunction(() => /check that the bit is over mark B/.test(document.getElementById('tl-run-ok').textContent)); await k.hold(3.0);
  await k.caption('Any tile can be loaded again'); await k.click('button[data-tile="2"]', 0.8); await k.hold(2.6);
  await k.caption('Change the tiles at any time'); await k.click('#tl-again', 0.8); await k.hold(2.4);
  await k.caption('Tiles along X work the same way'); await k.click('#tl-axis-x', 0.4); await type('#tl-length', '150'); await k.hold(3.0);
  k.gif(process.argv[2] || docs('window.gif'), 760, 7);
  await browser.close(); s.stop();
})().catch((e) => { console.error(e); process.exit(1); });
