// Detailing export and print-menu test: node tests/export-browser.mjs [module]   (needs Playwright; a development tool only)
//  - every module with a detailing drawing, every mode, first preset: Detailing view, then Export PDF and DXF;
//    files go to tests/shots/exports/ (check them with python3 -I tools/check_exports.py tests/shots/exports);
//  - the print menu with each part on and off: the report holds exactly the chosen figures.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, normalize } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain', '.csv': 'text/csv' };
const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(root, p));
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch (e) { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/';
let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); }
catch (e) { console.log('Playwright is not installed.'); server.close(); process.exit(2); }

const registry = await import(new URL('../js/core/registry.js', import.meta.url));
const ONLY = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '';
const fs = await import('node:fs');
const outDir = join(root, 'tests', 'shots', 'exports');
fs.mkdirSync(outDir, { recursive: true });
const fails = [];
let checks = 0, files = 0;
const ok = (cond, msg) => { checks++; if (!cond) fails.push(msg); };
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const open = async (hash) => {
  await page.goto(base + '#' + hash);
  await page.waitForFunction((h) => window.__sadc && window.__sadc.def && h.startsWith(window.__sadc.def.id) && window.__sadc.view(), hash);
};
const MODULES = registry.MODULES.filter((m) => registry.isBuilt(m.id)).map((m) => m.id);
for (const id of MODULES.filter((m) => (!ONLY || m.includes(ONLY)))) {
  await open(id);
  const isDet = await page.evaluate(() => !!document.querySelector('.vz-bar .seg button') && [...document.querySelectorAll('.vz-bar .seg button')].some((b) => b.textContent === 'Detailing'));
  if (!isDet) continue;
  const modes = await page.evaluate(() => window.__sadc.def.modes.map((m) => m.id));
  for (const mode of modes) {
    await open(id + '/' + mode);
    const presets = await page.evaluate(() => window.__sadc.view().debug.presets().map((p) => p.id));
    for (const pid of presets.slice(0, 1)) {
      errors.length = 0;
      await page.evaluate((pid) => { const vw = window.__sadc.view(); vw.debug.loadPreset(vw.debug.presets().find((x) => x.id === pid)); }, pid);
      const tag = id + '/' + mode + ' [' + pid + ']: ';
      const det = page.locator('.vz-bar .seg button', { hasText: /^Detailing$/ });
      if (!(await det.count())) continue;
      await det.click();
      const pdfBtn = page.locator('.dt-export button', { hasText: 'PDF' });
      ok(await pdfBtn.count() === 1, tag + 'no export row');
      if (!(await pdfBtn.count()) || await pdfBtn.isDisabled()) { console.log('  (no detail) ' + tag); continue; }
      for (const fmt of ['PDF', 'DXF']) {
        const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.locator('.dt-export button', { hasText: fmt }).click()]);
        const name = (id + '-' + mode + '-' + pid).replace(/[^\w.-]+/g, '-') + '.' + fmt.toLowerCase();
        ok(dl.suggestedFilename() === id.replace('/', '-') + '-' + mode + '-detailing.' + fmt.toLowerCase(), tag + 'file name ' + dl.suggestedFilename());
        await dl.saveAs(join(outDir, name));
        const size = fs.statSync(join(outDir, name)).size;
        ok(size > 2000, tag + fmt + ' too small (' + size + ' bytes)');
        files++;
      }
      ok(errors.length === 0, tag + 'console errors: ' + errors.slice(0, 3).join(' | '));
    }
  }
}

// ---- print menu: each combination of parts
await page.emulateMedia({ media: 'print' });
for (const hash of ['rc/beam-flexure/singly', 'found/isolated/design', 'steel/compression/buckling', 'shared/load-combos/strength', 'matrix/beam']) {
  if (ONLY && !hash.includes(ONLY)) continue;
  await open(hash);
  for (const want of [{ diagram: true, '3d': true, stress: true, detail: true }, { diagram: false, '3d': false, stress: false, detail: false }, { diagram: true, '3d': false, stress: true, detail: false }]) {
    await page.evaluate(() => { window.print = () => {}; [...document.querySelectorAll('.row .btn')].find((b) => b.textContent === 'Print report').click(); });
    const av = await page.evaluate((want) => {
      const out = {};
      document.querySelectorAll('.prmenu input[data-part]').forEach((i) => { out[i.dataset.part] = !i.disabled; if (!i.disabled) i.checked = !!want[i.dataset.part]; });
      return out;
    }, want);
    await page.evaluate(() => document.querySelector('.prmenu .btn.pri').click());
    await page.waitForFunction(() => !document.querySelector('.prmenu'), null, { timeout: 20000 });
    const rp = await page.evaluate(() => {
      const r = document.getElementById('report'), hs = [...r.querySelectorAll('h2')].map((x) => x.textContent);
      const img = [...r.querySelectorAll('.rp-viz img')].map((i) => i.src.length);
      return { hs, img, det: !!r.querySelector('.rp-dt svg'), legend: !!r.querySelector('.rp-legend') };
    });
    const tag = 'print ' + hash + ' ' + JSON.stringify(want) + ': ';
    const exp = (k) => !!want[k] && av[k];
    ok(rp.hs.includes('Diagram') === exp('diagram') || (hash.startsWith('matrix') && !rp.hs.includes('Diagram')), tag + 'diagram heading');
    if (hash.startsWith('matrix')) ok(rp.hs.includes('Diagrams') === !!want.diagram, tag + 'matrix diagrams section');
    ok(rp.hs.includes('Detailing') === exp('detail'), tag + 'detailing');
    ok(rp.hs.includes('3D view') === exp('3d'), tag + '3D');
    ok(rp.hs.includes('Stress') === exp('stress'), tag + 'stress');
    ok(rp.img.every((n) => n > 5000), tag + 'blank 3D image');
    if (exp('stress')) ok(rp.legend, tag + 'stress legend missing');
    ok(rp.hs.includes('Worked solution') || rp.hs.includes('Inputs'), tag + 'solution missing');
    console.log('  ' + tag + 'available ' + JSON.stringify(av) + ' headings ' + rp.hs.filter((x) => /Diagram|Detailing|3D|Stress/.test(x)).join(', '));
  }
}
await page.emulateMedia({ media: 'screen' });
await browser.close();
server.close();
console.log(files + ' export files, ' + checks + ' checks, ' + fails.length + ' failed');
fails.slice(0, 40).forEach((f) => console.log('  FAIL ' + f));
process.exit(fails.length ? 1 : 0);
