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
  const s = await new Sender({ files: { 'long sign.nc': P.showpiece() }, tools: [{ toolId: 1, toolNumber: null, diameter: 6 }], whole: true, settings: {} }).listen();
  s.loadStored('long sign.nc');
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.goto(s.url);
  await page.waitForFunction(() => document.getElementById('tl-wait').hidden);
  const k = kit(page, { caption: 'bottom:22px' }); await k.setup();
  const type = async (sel, value) => {
    await k.click(sel, 0.1); await page.fill(sel, '');
    for (const ch of String(value)) { await page.type(sel, ch); await k.snap(0.22); }
    await k.hold(0.8);
  };
  const ready = (n) => page.waitForFunction((t) => document.getElementById('tl-steps-title').textContent.startsWith('Tile ' + t), n);
  await k.caption('The loaded program is longer than the machine'); await k.hold(2.4);
  await k.caption('Set how far the machine cuts in one go'); await type('#tl-length', '800'); await k.hold(1.2);
  await k.caption('Overlap: the strip between two tiles is cut twice'); await type('#tl-overlap', '20'); await k.hold(1.0);
  await k.caption('Zoom and drag the picture');
  await k.pointAt('#tl-canvas'); const box = await page.locator('#tl-canvas').boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -160); await k.watch(0.15); } await k.hold(1.2);
  await k.click('#tl-fit', 0.3); await k.hold(0.6);
  await k.caption('X0 Y0 on any corner, side or the centre'); await k.click('[data-zero=br]', 0.3); await k.hold(1.2); await k.click('[data-zero=bc]', 0.3); await k.hold(1.0); await k.click('[data-zero=fl]', 0.3); await k.hold(1.0);
  await k.caption('A part that does not fit moves to the next tile'); await k.pointAt('#tl-whole'); await k.hold(2.4);
  await k.caption('The tiles are checked against the program'); await k.click('#tl-check', 1.0); await page.waitForFunction(() => /Every cut/.test(document.getElementById('tl-check-out').textContent)); await k.hold(2.4);
  await k.caption('Claude, ChatGPT or Gemini can look too, free'); await k.click('[data-ai=chatgpt]', 0.3); await k.hold(0.8); await k.click('[data-ai=gemini]', 0.3); await k.hold(0.8); await k.click('[data-ai=claude]', 0.3); await k.click('#tl-ask', 0.8); await page.waitForSelector('#tl-copy'); await k.pointAt('#tl-copy'); await k.hold(1.6); await k.pointAt('#tl-paste'); await k.hold(1.2);
  await k.caption('Or split at the tile edges'); await k.click('#tl-whole', 0.4); await k.hold(1.0);
  await k.caption('Tiles of the same length, if you want them'); await k.click('#tl-even', 0.4); await k.hold(1.4); await k.click('#tl-even', 0.2);
  await k.caption('Dowel pins: holes that sit on pins in the spoilboard'); await k.click('#tl-align-pins', 0.4); await type('#tl-mark-z', '-21'); await type('#tl-mark-size', '8'); await k.hold(1.4);
  await page.fill('#tl-mark-size', '');
  await k.caption('Or two marks to line up on'); await k.click('#tl-align-marks', 0.4);
  await type('#tl-mark-a', '10'); await type('#tl-mark-b', '290'); await type('#tl-mark-z', '-0.5'); await k.hold(1.2);
  await k.caption('Heights are read from the program'); await k.click('#tl-heights summary', 0.4); await page.locator('#tl-feed').scrollIntoViewIfNeeded(); await k.hold(1.8);
  await k.caption('Create the tiles: tile 1 is loaded'); await k.click('#tl-create', 0.8); await ready(1); await k.hold(2.4);
  await k.caption('Tile 1 is cut. Load tile 2'); await k.click('#tl-load-next', 0.8); await ready(2); await k.hold(1.2);
  await k.caption('The steps say how far to move the board'); await k.pointAt('#tl-steps li'); await k.hold(2.4);
  const turn = 0.8 * Math.PI / 180;
  await k.caption('Bit over mark A: use this position'); s.mpos = [-600, -1225, -20]; await k.watch(0.8); await k.click('#tl-take-a', 0.6); await k.hold(1.0);
  await k.caption('Bit over mark B: the board is a little turned'); s.mpos = [-600 + 280 * Math.cos(turn), -1225 + 280 * Math.sin(turn), -20]; await k.watch(0.8); await k.click('#tl-take-b', 0.6); await k.hold(1.8);
  await page.evaluate(() => ['demo-pointer', 'demo-cap'].forEach((id) => { document.getElementById(id).style.visibility = 'hidden'; }));
  await page.locator('.plugin-dialog-container').screenshot({ path: docs('tiles.png') });
  await page.evaluate(() => ['demo-pointer', 'demo-cap'].forEach((id) => { document.getElementById(id).style.visibility = ''; }));
  await k.caption('Line up: the tile is moved and turned to match'); await k.click('#tl-lineup', 1.4);
  await page.waitForFunction(() => /is lined up/.test(document.getElementById('tl-run-ok').textContent)); await k.hold(3.0);
  await k.caption('Any tile can be loaded again'); await k.click('button[data-tile="2"]', 0.8); await ready(3); await k.hold(1.8);
  await k.caption('Change the tiles at any time'); await k.click('#tl-again', 0.8); await k.hold(1.8);
  await k.caption('Tiles along X work the same way'); await k.click('#tl-axis-x', 0.4); await type('#tl-length', '150'); await k.hold(2.4);
  k.gif(process.argv[2] || docs('window.gif'), 800, 7);
  await browser.close(); s.stop();
})().catch((e) => { console.error(e); process.exit(1); });
