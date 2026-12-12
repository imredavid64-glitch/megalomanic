/**
 * Generate icon assets from SVG.
 * Requires: npm i -D sharp @vscode/iconv
 * Run: node scripts/gen-icons.mjs
 */
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

const svgPath = path.join('electron', 'assets', 'icon.svg');
const outDir = path.join('electron', 'assets');

if (!fs.existsSync(svgPath)) {
  console.error('SVG not found:', svgPath);
  process.exit(1);
}

// Try using ImageMagick (magick) or Inkscape
const tryCommands = [
  // ImageMagick
  (size, out) => spawnSync('magick', [svgPath, '-resize', `${size}x${size}`, out], { encoding: 'utf8' }),
  // Inkscape
  (size, out) => spawnSync('inkscape', [svgPath, '-w', size, '-h', size, '-o', out], { encoding: 'utf8' }),
  // rsvg-convert
  (size, out) => spawnSync('rsvg-convert', ['-w', size, '-h', size, '-o', out, svgPath], { encoding: 'utf8' }),
];

function convert(size, out) {
  for (const cmd of tryCommands) {
    const result = cmd(size, out);
    if (result.status === 0 && fs.existsSync(out)) {
      console.log(`Generated ${out} (${size}x${size})`);
      return true;
    }
  }
  console.warn(`Failed to generate ${size}x${size} - no converter found (install ImageMagick, Inkscape, or librsvg)`);
  return false;
}

// PNG sizes needed
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
for (const size of sizes) {
  convert(size, path.join(outDir, `icon-${size}.png`));
}

// ICO (Windows) - combine multiple sizes
const icoPath = path.join(outDir, 'icon.ico');
const pngFiles = sizes.map(s => path.join(outDir, `icon-${s}.png`)).filter(f => fs.existsSync(f));
if (pngFiles.length > 0) {
  const result = spawnSync('magick', [...pngFiles, icoPath], { encoding: 'utf8' });
  if (result.status === 0) console.log('Generated icon.ico');
  else console.warn('Could not generate icon.ico (need ImageMagick)');
}

// ICNS (macOS) - use iconutil
const iconsetDir = path.join(outDir, 'icon.iconset');
if (!fs.existsSync(iconsetDir)) fs.mkdirSync(iconsetDir);
const icnsMapping = [
  [16, 'icon_16x16.png'],
  [32, 'icon_16x16@2x.png'],
  [32, 'icon_32x32.png'],
  [64, 'icon_32x32@2x.png'],
  [128, 'icon_128x128.png'],
  [256, 'icon_128x128@2x.png'],
  [256, 'icon_256x256.png'],
  [512, 'icon_256x256@2x.png'],
  [512, 'icon_512x512.png'],
  [1024, 'icon_512x512@2x.png'],
];
for (const [size, name] of icnsMapping) {
  const src = path.join(outDir, `icon-${size}.png`);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(iconsetDir, name));
  }
}
if (fs.existsSync(iconsetDir)) {
  const result = spawnSync('iconutil', ['-c', 'icns', iconsetDir, '-o', path.join(outDir, 'icon.icns')], { encoding: 'utf8' });
  if (result.status === 0) console.log('Generated icon.icns');
  else console.warn('Could not generate icon.icns (need iconutil on macOS)');
  // Cleanup
  fs.rmSync(iconsetDir, { recursive: true, force: true });
}

console.log('Done. Check electron/assets/ for generated files.');