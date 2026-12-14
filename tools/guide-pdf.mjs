// Builds the downloadable guide PDF from the same text the app shows in its Guide dialog.
//
//   node tools/guide-pdf.mjs           write the PDF (needs Playwright with Chromium)
//   node tools/guide-pdf.mjs --check   fail if the guide text changed since the PDF was made
//
// Run it after editing the guide text, and commit the PDF and its .sha256 file.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = {
  data: 'js/guide-data.js',
  module: 'js/shop-guide.js',
  out: 'Tapeline-Guide.pdf',
};

const guide = (await import(path.join(ROOT, CONFIG.data))).default;
const { guideDocument } = await import(path.join(ROOT, CONFIG.module));
const html = guideDocument(guide);
const hash = createHash('sha256').update(html).digest('hex');
const pdfPath = path.join(ROOT, CONFIG.out);
const hashPath = pdfPath.replace(/\.pdf$/, '.sha256');

if (process.argv.includes('--check')) {
  let saved = '';
  try { saved = readFileSync(hashPath, 'utf8').trim(); } catch { /* missing */ }
  if (saved !== hash) {
    console.error(`${CONFIG.out} is out of date with the guide text. Run: node tools/guide-pdf.mjs`);
    process.exit(1);
  }
  console.log(`${CONFIG.out} matches the guide text.`);
} else {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true });
  await browser.close();
  writeFileSync(pdfPath, pdf);
  writeFileSync(hashPath, hash + '\n');
  console.log(`Wrote ${CONFIG.out} (${pdf.length} bytes).`);
}
