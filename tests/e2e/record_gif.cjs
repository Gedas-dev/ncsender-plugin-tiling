/* Records docs/window.gif from the real window against the simulated ncSender.
   Usage: node tests/e2e/record_gif.cjs  (needs Playwright with Chromium, and Python with Pillow) */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { Sender } = require('./sim.cjs');
const P = require('../programs.cjs');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'docs', 'window.gif');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tiling-gif-'));
  const frames = [];
  const s = await new Sender({ files: { 'long sign.nc': P.sign() } }).listen();
  s.loadStored('long sign.nc');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 1040 } });
  await page.goto(s.url);
  await page.waitForFunction(() => document.getElementById('tl-wait').hidden);
  const grab = async (ms) => {
    const file = path.join(tmp, 'f' + String(frames.length).padStart(3, '0') + '.png');
    await page.screenshot({ path: file });
    frames.push({ file, ms });
  };
  const typeSlow = async (sel, value) => {
    await page.fill(sel, '');
    for (const ch of String(value)) { await page.type(sel, ch); await grab(220); }
  };
  await grab(1600);
  await typeSlow('#tl-length', '800'); await grab(1200);
  await typeSlow('#tl-overlap', '20'); await grab(900);
  await page.check('#tl-align-marks'); await grab(900);
  await typeSlow('#tl-mark-a', '10'); await typeSlow('#tl-mark-b', '290'); await typeSlow('#tl-mark-z', '-0.5'); await grab(1800);
  await page.hover('#tl-create'); await grab(500);
  await page.click('#tl-create');
  await page.waitForFunction(() => !document.getElementById('tl-run').hidden);
  await grab(2600);
  await page.hover('#tl-load-next'); await grab(500);
  await page.click('#tl-load-next');
  await page.waitForFunction(() => /Tile 2 of 3 is loaded/.test(document.getElementById('tl-steps-title').textContent));
  await grab(1800);
  await page.hover('#tl-zero'); await grab(500);
  await page.click('#tl-zero');
  await page.waitForFunction(() => !document.getElementById('tl-run-ok').hidden && /mark B/.test(document.getElementById('tl-run-ok').textContent));
  await grab(4000);
  await browser.close();
  s.stop();
  fs.writeFileSync(path.join(tmp, 'frames.json'), JSON.stringify(frames));
  const py = [
    'import json, sys',
    'from PIL import Image',
    'frames = json.load(open(sys.argv[1]))',
    'ims = []',
    'for f in frames:',
    '    im = Image.open(f["file"]).convert("RGB")',
    '    im = im.resize((760, round(im.height * 760 / im.width)), Image.LANCZOS)',
    '    ims.append(im.quantize(colors=160, method=Image.MAXCOVERAGE, dither=Image.NONE))',
    'ims[0].save(sys.argv[2], save_all=True, append_images=ims[1:], duration=[f["ms"] for f in frames], loop=0, optimize=True, disposal=1)'
  ].join('\n');
  execFileSync('python3', ['-c', py, path.join(tmp, 'frames.json'), OUT]);
  console.log(frames.length + ' frames -> ' + OUT + ' ' + (fs.statSync(OUT).size / 1e6).toFixed(2) + ' MB');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
