// Draws an app's home-screen icons from its logo, into public/icons/ (committed: the build does not need this).
//   icon.svg, icon-192.png, icon-512.png: the logo as the page shows it (a rounded square);
//   maskable-512.png: a full square whose drawing stays inside the safe circle (Android shapes it);
//   apple-touch-icon.png (180 px): a full square, opaque (iOS rounds the corners itself).
// The logo is a 64×64 drawing on a background colour: { background: '#a3123a', glyph: '<rect …/>…' } (the SVG
// elements drawn over the background, in a 0 0 64 64 viewBox).
// The PNGs are drawn by Chrome, headless: set CHROME to its path when it is not in the usual place.
// Usage (from the app): node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons
//   where scripts/pwa.mjs exports `icon` ({ background, glyph }).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The four drawings of a logo, as SVG documents. */
export function iconSvgs({ background, glyph }) {
  const svg = (body, size = 64) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${body}</svg>`;
  // The glyph scaled around the centre: s = its share of the square.
  const inner = s => `<g transform="translate(${32 - 32 * s} ${32 - 32 * s}) scale(${s})">${glyph}</g>`;
  return {
    any: svg(`<rect width="64" height="64" rx="16" fill="${background}"/>${glyph}`),
    // Android's safe zone is the centred circle of 80 % of the width: the glyph, drawn within ~76 % of its square, shrinks to fit.
    maskable: svg(`<rect width="64" height="64" fill="${background}"/>${inner(0.72)}`),
    apple: svg(`<rect width="64" height="64" fill="${background}"/>${inner(0.86)}`),
  };
}

const CHROMES = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

function png(chrome, svgText, size, out, tmp) {
  const page = join(tmp, `icon-${size}.html`);
  writeFileSync(
    page,
    `<!DOCTYPE html><html><head><style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block;width:${size}px;height:${size}px}</style></head><body>${svgText}</body></html>`,
  );
  // Its own profile: no clash with a Chrome already open. Chrome may exit with an error after writing the file (macOS
  // display warnings): the file decides.
  rmSync(out, { force: true });
  spawnSync(
    chrome,
    [
      '--headless',
      `--user-data-dir=${join(tmp, `profile-${size}`)}`,
      '--no-first-run',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--default-background-color=00000000',
      `--window-size=${size},${size}`,
      `--screenshot=${out}`,
      pathToFileURL(page).href,
    ],
    { stdio: 'ignore', timeout: 60_000 },
  );
  if (!existsSync(out)) throw new Error(`Chrome did not write ${out}`);
}

/** Writes the icons of a logo into a folder. */
export function writeIcons(logo, outDir) {
  const chrome = CHROMES.find(p => existsSync(p));
  if (!chrome) throw new Error('Chrome not found: set CHROME to its path');
  mkdirSync(outDir, { recursive: true });
  const svgs = iconSvgs(logo);
  writeFileSync(join(outDir, 'icon.svg'), svgs.any + '\n');
  const tmp = mkdtempSync(join(tmpdir(), 'pwa-icons-'));
  try {
    png(chrome, svgs.any, 192, join(outDir, 'icon-192.png'), tmp);
    png(chrome, svgs.any, 512, join(outDir, 'icon-512.png'), tmp);
    png(chrome, svgs.maskable, 512, join(outDir, 'maskable-512.png'), tmp);
    png(chrome, svgs.apple, 180, join(outDir, 'apple-touch-icon.png'), tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// Run as a script (also through a linked package, whose path is a symlink).
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [config, outDir] = process.argv.slice(2);
  if (!config || !outDir) {
    console.error('Usage: node pwa-icons.mjs <config.mjs exporting icon> <out dir>');
    process.exit(1);
  }
  const { icon } = await import(pathToFileURL(resolve(config)).href);
  writeIcons(icon, resolve(outDir));
  console.log(`Icons written to ${outDir}`);
}
