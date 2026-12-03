/**
 * Brand assets, generated from the official artwork in crime-watch-logo/.
 * Run after the artwork changes: `npm run icons`. Outputs are committed.
 *
 *   src/assets/brand/crimewatch-logo.svg          header wordmark (light backgrounds)
 *   src/assets/brand/crimewatch-logo-on-dark.svg  wordmark for dark backgrounds
 *   src/assets/brand/crimewatch-footer.svg        footer wordmark (white with the red accent)
 *   public/favicon.svg                            scalable favicon
 *   public/favicon.ico                            16, 32 and 48 px for older browsers
 *   public/apple-touch-icon.png                   180 px, opaque (iOS adds its own mask)
 *   public/icons/icon-{192,512}.png               PWA icons, rounded tile
 *   public/icons/icon-maskable-512.png            PWA maskable icon, full bleed
 *   public/og.png, public/og-fil.png              1200×630 sharing images, per language
 *   public/og-home.png                            the homepage's sharing image: crime-watch-logo/og.png,
 *                                                 copied byte for byte (1200×600)
 *   src/assets/brand/bettergov-logo.svg           BetterGov.PH mark for the footer (white, on dark)
 *
 * The artwork is used as drawn: only its markup is tidied (XML prolog, ids
 * and the class stylesheet become plain fill attributes) so it renders the
 * same everywhere, including as an <img> with no CSS.
 */
import sharp from 'sharp';
import { resolve } from 'node:path';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ROOT } from './lib/io.ts';

const SRC = resolve(ROOT, 'crime-watch-logo');
const PUBLIC = resolve(ROOT, 'public');
const ASSETS = resolve(ROOT, 'src', 'assets', 'brand');
/** Brand blue, shared with the site's navy token and the manifest theme colour. */
const BLUE = '#0A44BD';

/** Inline the artwork's class styles as fill attributes and drop editor metadata. */
export function tidySvg(svg: string): string {
  const fills = new Map<string, string>();
  for (const m of svg.matchAll(/\.([\w-]+)\{fill:(#[0-9a-f]{3,8});?\}/gi)) fills.set(m[1]!, m[2]!.toUpperCase());
  return svg
    .replace(/<\?xml[^>]*\?>/, '')
    .replace(/<defs>\s*<style>[\s\S]*?<\/style>\s*<\/defs>/, '')
    .replace(/\s+id="Layer_1"/, '')
    .replace(/ class="([\w-]+)"/g, (_, c: string) => (fills.has(c) ? ` fill="${fills.get(c)}"` : ''))
    .trim() + '\n';
}

const viewBox = (svg: string) => {
  const m = /viewBox="([\d.\s-]+)"/.exec(svg);
  if (!m) throw new Error('Artwork has no viewBox');
  const [, , w, h] = m[1]!.trim().split(/\s+/).map(Number);
  return { w: w!, h: h! };
};
const inner = (svg: string) => svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

/**
 * The favicon artwork is a blue tile with the magnifier cut out of it, so the
 * cut-out shows whatever is behind it (dark browser tabs turn it dark). A
 * white rounded square, inset so the blue tile's edge always covers it, fills
 * the cut-out with white while the corners stay transparent.
 */
function solidFavicon(tidy: string): string {
  const { w } = viewBox(tidy);
  const inset = w * 0.016;
  const r = w * 0.127;
  return tidy.replace(/(<svg[^>]*>)/, `$1<rect x="${inset.toFixed(2)}" y="${inset.toFixed(2)}" width="${(w - 2 * inset).toFixed(2)}" height="${(w - 2 * inset).toFixed(2)}" rx="${r.toFixed(2)}" fill="#FFFFFF"/>`);
}

/** The tile at `size` px, scaled by `scale` and centred on `background` (or transparent). */
function tile(fav: string, size: number, scale = 1, background?: string): string {
  const { w } = viewBox(fav);
  const s = (size * scale) / w;
  const off = (size - w * s) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${
    background ? `<rect width="${size}" height="${size}" fill="${background}"/>` : ''
  }<g transform="translate(${off} ${off}) scale(${s})">${inner(fav)}</g></svg>`;
}

/** An ICO file holding PNG images (supported by every browser that reads .ico). */
function ico(pngs: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length;
  const entries = pngs.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...pngs.map(p => p.data)]);
}

const OG_COPY = {
  en: {
    lines: ['Public safety statistics for the Philippines,', 'every figure traced to an official source.'],
    footer: 'INDEPENDENT · OPEN SOURCE · NONPARTISAN',
  },
  fil: {
    lines: ['Estadistika ng kaligtasang pampubliko sa Pilipinas,', 'bawat numero ay may opisyal na pinagmulan.'],
    footer: 'INDEPENDIYENTE · OPEN SOURCE · WALANG KINIKILINGAN',
  },
} as const;

/** Sharing image: the on-dark wordmark on brand blue, with a one-line promise. */
function og(logoOnDark: string, copy: (typeof OG_COPY)[keyof typeof OG_COPY]): string {
  const { w, h } = viewBox(logoOnDark);
  const logoW = 600;
  const s = logoW / w;
  const text = (y: number, t: string) =>
    `<text x="80" y="${y}" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="36" fill="#FFFFFF" fill-opacity="0.9">${t}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="${BLUE}"/>
  <g transform="translate(80 84) scale(${s})">${inner(logoOnDark)}</g>
  ${text(84 + h * s + 92, copy.lines[0])}
  ${text(84 + h * s + 140, copy.lines[1])}
  <text x="80" y="562" font-family="Consolas, Menlo, monospace" font-size="22" letter-spacing="3" fill="#FFFFFF" fill-opacity="0.75">${copy.footer}</text>
</svg>`;
}

/**
 * The artwork's viewBox cropped to its visible content, so the mark lines up
 * with neighbouring text instead of carrying the export's empty margins.
 * The drawing and its proportions are unchanged: only the frame moves.
 */
async function cropToContent(svg: string): Promise<string> {
  const { w, h } = viewBox(svg);
  const scale = 2400 / w;
  const { data, info } = await sharp(Buffer.from(svg), { density: 72 * scale })
    .resize(Math.round(w * scale), Math.round(h * scale))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let [x0, y0, x1, y1] = [info.width, info.height, -1, -1];
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++)
      if (data[(y * info.width + x) * 4 + 3]! > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) throw new Error('Artwork is empty');
  const k = w / info.width;
  const [vx, vy, vw, vh] = [x0 * k, y0 * k, (x1 + 1 - x0) * k, (y1 + 1 - y0) * k].map(n => Math.round(n * 100) / 100);
  return svg.replace(/viewBox="[^"]*"/, `viewBox="${vx} ${vy} ${vw} ${vh}"`);
}

async function main() {
  mkdirSync(ASSETS, { recursive: true });
  mkdirSync(resolve(PUBLIC, 'icons'), { recursive: true });

  const logo = tidySvg(readFileSync(resolve(SRC, 'crimewatch-logo-light-background.svg'), 'utf8'));
  const logoOnDark = tidySvg(readFileSync(resolve(SRC, 'crimewatch-logo-dark-background.svg'), 'utf8'));
  const fav = solidFavicon(tidySvg(readFileSync(resolve(SRC, 'favicon.svg'), 'utf8')));

  writeFileSync(resolve(ASSETS, 'crimewatch-logo.svg'), logo);
  writeFileSync(resolve(ASSETS, 'crimewatch-logo-on-dark.svg'), logoOnDark);
  writeFileSync(resolve(ASSETS, 'crimewatch-footer.svg'), tidySvg(readFileSync(resolve(SRC, 'crimewatch-footer.svg'), 'utf8')));
  writeFileSync(resolve(PUBLIC, 'favicon.svg'), fav);
  const bettergov = await cropToContent(tidySvg(readFileSync(resolve(SRC, 'bettergov-logo.svg'), 'utf8').replace(/\s+id="Design"/, '')));
  writeFileSync(resolve(ASSETS, 'bettergov-logo.svg'), bettergov);

  const png = (svg: string) => sharp(Buffer.from(svg)).png({ compressionLevel: 9 });

  const icoPngs = await Promise.all([16, 32, 48].map(async size => ({ size, data: await png(tile(fav, size)).toBuffer() })));
  writeFileSync(resolve(PUBLIC, 'favicon.ico'), ico(icoPngs));

  // iOS fills transparency with black and rounds the corners itself, so the
  // touch icon is a full-bleed blue square with the tile drawn over it.
  await png(tile(fav, 180, 1, BLUE)).toFile(resolve(PUBLIC, 'apple-touch-icon.png'));
  await png(tile(fav, 192)).toFile(resolve(PUBLIC, 'icons', 'icon-192.png'));
  await png(tile(fav, 512)).toFile(resolve(PUBLIC, 'icons', 'icon-512.png'));
  // Maskable: launchers may crop to a circle of 80% diameter, so the
  // magnifier sits well inside it on a full-bleed background.
  await png(tile(fav, 512, 0.78, BLUE)).toFile(resolve(PUBLIC, 'icons', 'icon-maskable-512.png'));

  await png(og(logoOnDark, OG_COPY.en)).toFile(resolve(PUBLIC, 'og.png'));
  await png(og(logoOnDark, OG_COPY.fil)).toFile(resolve(PUBLIC, 'og-fil.png'));
  // The homepage's own sharing image, supplied as finished artwork.
  copyFileSync(resolve(ROOT, 'crime-watch-logo', 'og.png'), resolve(PUBLIC, 'og-home.png'));
  console.log('Brand assets written to src/assets/brand and public/');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
