/**
 * Site audit: checks every page in the built site (`dist/`) for problems a
 * reader would hit — broken internal links and anchors, missing assets,
 * pages with no content, unrendered template text, duplicate ids and broken
 * ARIA references — and checks the published data files against the
 * manifest and the sitemap.
 *
 *   npm run build && npm run audit:site            # internal checks
 *   npm run audit:site -- --external               # also request each external link
 *
 * Errors exit with code 1. A JSON report is written to
 * test-results/site-audit.json.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { AUTHOR, PUBLISHER } from '../src/lib/brand.ts';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const SITE_ORIGINS = [...new Set(['https://crimewatch.bettergov.ph', 'https://crimewatchph.vercel.app', process.env.SITE_URL].filter(Boolean) as string[])];
const CHECK_EXTERNAL = process.argv.includes('--external');
/** Visible text shorter than this inside <main> means a page rendered blank. */
const MIN_MAIN_TEXT = 120;

type Level = 'error' | 'warning';
interface Issue {
  level: Level;
  check: string;
  page: string;
  detail: string;
}
const issues: Issue[] = [];
const add = (level: Level, check: string, page: string, detail: string) => issues.push({ level, check, page, detail });

// ——— Files ———

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
const toUrlPath = (file: string) => '/' + relative(DIST, file).split(sep).join('/');
const pageUrl = (file: string) => toUrlPath(file).replace(/index\.html$/, '');

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e] ?? m;
  });

/** The file an internal URL path is served from, or null. */
function resolve(urlPath: string): string | null {
  let p = decodeURI(urlPath);
  if (p.endsWith('/')) p += 'index.html';
  const file = join(DIST, ...p.split('/').filter(Boolean));
  if (existsSync(file) && statSync(file).isFile()) return file;
  // Astro serves /404.html for unknown paths; a link must never rely on that.
  return null;
}

const htmlCache = new Map<string, string>();
const read = (file: string) => {
  let s = htmlCache.get(file);
  if (s === undefined) {
    s = readFileSync(file, 'utf8');
    htmlCache.set(file, s);
  }
  return s;
};
const idCache = new Map<string, Set<string>>();
function idsOf(file: string): Set<string> {
  let ids = idCache.get(file);
  if (!ids) {
    ids = new Set([...read(file).matchAll(/\sid="([^"]+)"/g)].map(m => decode(m[1]!)));
    idCache.set(file, ids);
  }
  return ids;
}

function visibleText(html: string): string {
  return decode(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<template\b[\s\S]*?<\/template>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

// ——— Page checks ———

const external = new Map<string, Set<string>>();
/** Text that means a value or template failed to render. */
const BAD_TEXT: [RegExp, string][] = [
  [/\bundefined\b/, '"undefined"'],
  [/\bNaN\b/, '"NaN"'],
  [/\[object Object\]/, '"[object Object]"'],
  [/\bInfinity\b/, '"Infinity"'],
  [/Invalid Date/, '"Invalid Date"'],
  [/\bnull\b/, '"null"'],
  [/\{[a-zA-Z]\w*\}/, 'an unfilled {placeholder}'],
];

function checkLink(page: string, file: string, raw: string, attr: string) {
  const href = decode(raw.trim());
  if (!href || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('data:') || href.startsWith('blob:')) return;
  if (href.startsWith('javascript:')) return add('error', 'link', page, `javascript: URL in ${attr}`);
  let target = href;
  for (const origin of SITE_ORIGINS) if (target.startsWith(origin + '/') || target === origin) target = target.slice(origin.length) || '/';
  if (/^https?:\/\//.test(target)) {
    if (!external.has(target)) external.set(target, new Set());
    external.get(target)!.add(page);
    return;
  }
  if (target.startsWith('//')) return add('warning', 'link', page, `protocol-relative URL ${href}`);
  const [beforeHash, hash] = target.split('#', 2) as [string, string | undefined];
  const pathPart = beforeHash.split('?')[0]!;
  let destFile: string | null = file;
  if (pathPart) {
    const abs = pathPart.startsWith('/') ? pathPart : posix.join(posix.dirname(page.endsWith('/') ? page + 'index.html' : page), pathPart);
    destFile = resolve(abs);
    if (!destFile) return add('error', 'broken-link', page, `${attr}="${href}" does not exist`);
    if (/\.html$/.test(destFile) && !abs.endsWith('/') && !abs.endsWith('.html')) add('warning', 'link', page, `${href} lacks its trailing slash (redirects)`);
  }
  if (hash && destFile.endsWith('.html') && !idsOf(destFile).has(decodeURIComponent(hash))) {
    add('error', 'broken-anchor', page, `${href}: no element with id "${hash}"`);
  }
}

/** Remove every element marked lang="en" (text deliberately kept in English), including nested same-name tags. */
export function stripEnglish(html: string): string {
  let out = html;
  for (;;) {
    const open = /<([a-z][a-z0-9]*)\b[^>]*\slang="en(?:-[A-Z]{2})?"[^>]*>/i.exec(out);
    if (!open) return out;
    const tag = open[1]!.toLowerCase();
    const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
    re.lastIndex = open.index + open[0].length;
    let depth = 1;
    let end = out.length;
    for (let m = re.exec(out); m; m = re.exec(out)) {
      depth += m[1] ? -1 : 1;
      if (depth === 0) {
        end = m.index + m[0].length;
        break;
      }
    }
    out = out.slice(0, open.index) + ' ' + out.slice(end);
  }
}

/**
 * Words that mark an English sentence and almost never occur in the proper
 * names a Filipino page keeps in English (agencies, laws, table titles).
 */
const ENGLISH_MARKERS = /(?<![\w’'-])(is|are|was|were|has|have|this|that|these|those|which|will|can|not|you|your|we|our|it|its|be|been|there|their|they|when|where|how|what|would|should|than|but|does|did|shown|figures|published)(?![\w’'-])/gi;

/** A /fil/ page: declared Filipino, and no English prose left outside elements marked lang="en". */
function checkFilipino(page: string, html: string) {
  if (!/<html[^>]*\slang="fil-PH"/.test(html)) add('error', 'language', page, '/fil/ page is not declared lang="fil-PH"');
  const body = /<body\b[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '';
  const text = visibleText(stripEnglish(body.replace(/<code\b[\s\S]*?<\/code>/gi, ' ')));
  const hits = [...text.matchAll(ENGLISH_MARKERS)];
  if (hits.length >= 2) {
    const samples = hits.slice(0, 3).map(m => `“…${text.slice(Math.max(0, m.index! - 40), m.index! + 40)}…”`);
    add('error', 'untranslated', page, `${hits.length} English words outside lang="en": ${samples.join(' ')}`);
  }
}

type Node = Record<string, unknown>;
const isType = (n: unknown, type: string): n is Node => !!n && typeof n === 'object' && (n as Node)['@type'] === type;

/**
 * Author and publisher metadata on every page: one <meta name="author">, a
 * WebSite node whose author is a Person and whose publisher is the
 * organisation, never the other way round. The author's name is metadata
 * only: it must not appear anywhere in the page body (text or attributes).
 */
/** Width and height of a PNG from its header, cached per file. */
const pngSizes = new Map<string, [number, number] | null>();
function pngSize(file: string): [number, number] | null {
  if (!pngSizes.has(file)) {
    const b = existsSync(file) ? readFileSync(file) : null;
    pngSizes.set(file, b && b.length > 24 && b.readUInt32BE(12) === 0x49484452 ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null);
  }
  return pngSizes.get(file)!;
}

/**
 * Link previews (Open Graph and Twitter/X cards) on every page: title,
 * description, page URL and image present; URLs absolute, on the site's
 * own origin, and https; the image exists in the build, is the size the
 * tags declare, and is the same image for both card formats.
 */
function checkSocial(page: string, html: string) {
  const meta = (attr: 'property' | 'name', key: string) => {
    // Keys contain only letters, ':' and '_', none of them special in a regular expression.
    const m = new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`).exec(html);
    return m ? decode(m[1]!) : null;
  };
  const required: [string, string | null][] = [
    ['og:title', meta('property', 'og:title')],
    ['og:description', meta('property', 'og:description')],
    ['og:url', meta('property', 'og:url')],
    ['og:image', meta('property', 'og:image')],
    ['og:image:alt', meta('property', 'og:image:alt')],
    ['twitter:card', meta('name', 'twitter:card')],
    ['twitter:title', meta('name', 'twitter:title')],
    ['twitter:description', meta('name', 'twitter:description')],
    ['twitter:image', meta('name', 'twitter:image')],
  ];
  for (const [k, v] of required) if (!v) add('error', 'social', page, `missing ${k}`);
  const image = meta('property', 'og:image');
  const url = meta('property', 'og:url');
  for (const [k, v] of [['og:url', url], ['og:image', image], ['twitter:image', meta('name', 'twitter:image')]] as const) {
    if (v && !/^https:\/\//.test(v)) add('error', 'social', page, `${k} is not an absolute https URL: ${v}`);
    if (v && !SITE_ORIGINS.some(o => v.startsWith(o + '/'))) add('error', 'social', page, `${k} points off the site: ${v}`);
  }
  if (image && meta('name', 'twitter:image') !== image) add('error', 'social', page, 'twitter:image differs from og:image');
  if (image) {
    const origin = SITE_ORIGINS.find(o => image.startsWith(o + '/'));
    const file = origin ? join(DIST, ...image.slice(origin.length).split('/')) : '';
    const size = file ? pngSize(file) : null;
    if (!size) add('error', 'social', page, `sharing image not found in the build: ${image}`);
    else if (String(size[0]) !== meta('property', 'og:image:width') || String(size[1]) !== meta('property', 'og:image:height'))
      add('error', 'social', page, `sharing image is ${size[0]}×${size[1]} but the tags say ${meta('property', 'og:image:width')}×${meta('property', 'og:image:height')}`);
  }
}

function checkAuthorship(page: string, html: string, ld: Node[]) {
  const metas = [...html.matchAll(/<meta name="author" content="([^"]*)"/g)].map(m => decode(m[1]!));
  if (metas.length !== 1 || metas[0] !== AUTHOR.name) add('error', 'metadata', page, `expected one <meta name="author" content="${AUTHOR.name}">, found ${JSON.stringify(metas)}`);
  const site = ld.find(n => isType(n, 'WebSite'));
  if (!site) return add('error', 'json-ld', page, 'no schema.org WebSite node');
  if (!isType(site.author, 'Person') || site.author.name !== AUTHOR.name) add('error', 'json-ld', page, 'WebSite.author is not the author as a schema.org Person');
  if (!isType(site.publisher, 'Organization') || site.publisher.name !== PUBLISHER.name) add('error', 'json-ld', page, 'WebSite.publisher is not the publishing organisation');
  for (const n of ld) {
    for (const role of ['publisher', 'creator']) {
      const v = n[role];
      if (isType(v, 'Person')) add('error', 'json-ld', page, `${String(n['@type'])}.${role} is a Person; the publisher and creator are organisations`);
    }
  }
  const body = /<body\b[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '';
  if (body.replace(/<script\b[\s\S]*?<\/script>/gi, '').includes(AUTHOR.name)) add('error', 'metadata', page, "the author's name appears in the page body");
}

function checkPage(file: string) {
  const page = pageUrl(file);
  const html = read(file);
  const is404 = page === '/404.html';

  if (!/<html[^>]*\slang="[a-z]{2,3}(-[A-Z]{2})?"/.test(html)) add('error', 'document', page, 'missing <html lang>');
  const title = /<title>([\s\S]*?)<\/title>/.exec(html)?.[1]?.trim();
  if (!title) add('error', 'document', page, 'missing or empty <title>');
  if (!/<meta name="description" content="[^"]{20,}"/.test(html)) add('error', 'document', page, 'missing or short meta description');
  // The consent gate's <noscript> notice has its own h1: it is shown only
  // when scripts are off, and then the page's own content is hidden.
  const h1 = (html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '').match(/<h1[\s>]/g) ?? []).length;
  if (h1 !== 1) add('error', 'document', page, `${h1} <h1> elements (expected 1)`);

  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/.exec(html)?.[1];
  if (main === undefined) add('error', 'blank', page, 'no <main> element');
  else {
    const text = visibleText(main);
    if (text.length < MIN_MAIN_TEXT) add('error', 'blank', page, `only ${text.length} characters of visible text in <main>`);
    // Code samples (field names, JSON) may legitimately say "null".
    const prose = visibleText(main.replace(/<code\b[\s\S]*?<\/code>/gi, ' '));
    for (const [re, what] of BAD_TEXT) {
      const m = re.exec(prose);
      if (m) add('error', 'render', page, `visible text contains ${what}: "…${prose.slice(Math.max(0, m.index - 50), m.index + 50)}…"`);
    }
  }

  // Ids and the attributes that point at them.
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]!);
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) add('error', 'duplicate-id', page, `id "${id}" is used more than once`);
    seen.add(id);
  }
  for (const m of html.matchAll(/\s(aria-labelledby|aria-describedby|aria-controls|for|list)="([^"]+)"/g)) {
    for (const ref of m[2]!.split(/\s+/)) if (!seen.has(ref)) add('error', 'aria-ref', page, `${m[1]}="${ref}" points at no element`);
  }

  if (page.startsWith('/fil/')) checkFilipino(page, html);

  for (const m of html.matchAll(/<img\b[^>]*>/g)) if (!/\salt(?:=|[\s/>])/.test(m[0])) add('error', 'image', page, `<img> without alt: ${m[0].slice(0, 80)}`); // a bare or empty alt marks a decorative image

  // A link that opens a new tab must not hand the new page a reference to this one.
  for (const m of html.matchAll(/<a\b[^>]*\starget="_blank"[^>]*>/g))
    if (!/\srel="[^"]*\bnoopener\b[^"]*"/.test(m[0])) add('error', 'link', page, `target="_blank" without rel="noopener": ${m[0].slice(0, 100)}`);

  const ld: Record<string, unknown>[] = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const v = JSON.parse(m[1]!) as Record<string, unknown> | Record<string, unknown>[];
      ld.push(...(Array.isArray(v) ? v : [v]));
    } catch (e) {
      add('error', 'json-ld', page, `JSON-LD does not parse: ${(e as Error).message}`);
    }
  }
  checkAuthorship(page, html, ld);
  checkSocial(page, html);

  // Links and assets. Skip attributes inside <script> and island props.
  const markup = html.replace(/<script\b(?![^>]*\ssrc=)[\s\S]*?<\/script>/gi, '').replace(/\sprops="[^"]*"/g, '');
  for (const m of markup.matchAll(/<(a|link|area)\b[^>]*?\shref="([^"]*)"/g)) {
    if (is404 && m[1] === 'link') continue;
    checkLink(page, file, m[2]!, `${m[1]} href`);
  }
  for (const m of markup.matchAll(/<(img|script|source|iframe)\b[^>]*?\ssrc="([^"]*)"/g)) checkLink(page, file, m[2]!, `${m[1]} src`);
  for (const m of markup.matchAll(/<form\b[^>]*?\saction="([^"]*)"/g)) checkLink(page, file, m[1]!, 'form action');
}

// ——— Data and sitemap ———

/** RFC 4180 rows. Embedded line breaks are legal but break many tools, so they are reported. */
function parseCsv(text: string): { rows: string[][]; multiline: number } {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  let multiline = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') q = false;
      else {
        if (c === '\n') multiline++;
        cell += c;
      }
    } else if (c === '"') q = true;
    else if (c === ',') row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return { rows, multiline };
}

function checkCsv(rel: string, text: string) {
  const { rows, multiline } = parseCsv(text);
  if (multiline) add('error', 'data', rel, `${multiline} cells contain a line break`);
  if (rows.length < 2) return add('error', 'data', rel, 'CSV has no data rows');
  const header = rows[0]!;
  if (new Set(header).size !== header.length) add('error', 'data', rel, 'CSV header repeats a column');
  rows.forEach((r, i) => {
    if (r.length !== header.length) add('error', 'data', rel, `row ${i + 1} has ${r.length} fields, header has ${header.length}`);
  });
  const keys = rows.map(r => r.join('\u0001'));
  const dupes = keys.length - new Set(keys).size;
  if (dupes) add('error', 'data', rel, `${dupes} duplicate rows`);
}

function checkData() {
  const manifestFile = join(DIST, 'data', 'v1', 'manifest.json');
  if (!existsSync(manifestFile)) return add('error', 'data', '/data/v1/manifest.json', 'manifest missing');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Record<string, unknown>;
  const listed = new Set<string>();
  const collect = (v: unknown): void => {
    if (typeof v === 'string' && v.startsWith('/')) listed.add(v);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') Object.values(v).forEach(collect);
  };
  collect(manifest.files);
  if (!listed.size) add('error', 'data', '/data/v1/manifest.json', 'manifest lists no files');
  for (const f of listed) {
    const urlPath = f.startsWith('/') ? f : `/data/v1/${f}`;
    const file = resolve(urlPath);
    if (!file) {
      add('error', 'data', '/data/v1/manifest.json', `lists ${f}, which is not published`);
      continue;
    }
    const text = readFileSync(file, 'utf8');
    if (file.endsWith('.json')) {
      try {
        JSON.parse(text);
      } catch (e) {
        add('error', 'data', urlPath, `JSON does not parse: ${(e as Error).message}`);
      }
    } else if (file.endsWith('.csv')) checkCsv(urlPath, text);
  }
  // Every published data file should be in the manifest, so it is documented.
  for (const file of walk(join(DIST, 'data', 'v1'))) {
    const rel = relative(join(DIST, 'data', 'v1'), file).split(sep).join('/');
    if (rel === 'manifest.json') continue;
    if (![...listed].some(l => l === rel || l.endsWith('/' + rel) || l === `/data/v1/${rel}`)) add('warning', 'data', `/data/v1/${rel}`, 'published but not listed in manifest.json');
  }

  const sitemapIndex = join(DIST, 'sitemap-index.xml');
  if (!existsSync(sitemapIndex)) return add('error', 'sitemap', '/sitemap-index.xml', 'sitemap missing');
  for (const sm of walk(DIST).filter(f => /sitemap-\d+\.xml$/.test(f))) {
    for (const m of readFileSync(sm, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
      let loc = m[1]!;
      for (const origin of SITE_ORIGINS) if (loc.startsWith(origin)) loc = loc.slice(origin.length) || '/';
      if (!resolve(loc)) add('error', 'sitemap', toUrlPath(sm), `${m[1]} does not exist`);
    }
  }
}

// ——— External links (optional) ———

async function checkExternal() {
  const urls = [...external.keys()];
  const results: { url: string; status: number | string; pages: number }[] = [];
  let next = 0;
  async function worker() {
    while (next < urls.length) {
      const url = urls[next++]!;
      let status: number | string;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 20_000);
        let res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: ctrl.signal, headers: { 'user-agent': 'crimewatch-link-check' } });
        // Some servers answer HEAD differently from GET; only a failed GET counts.
        if (res.status >= 400) res = await fetch(url, { method: 'GET', redirect: 'follow', signal: ctrl.signal, headers: { 'user-agent': 'crimewatch-link-check' } });
        clearTimeout(timer);
        status = res.status;
      } catch (e) {
        status = (e as Error).name === 'AbortError' ? 'timeout' : (e as Error).message;
      }
      results.push({ url, status, pages: external.get(url)!.size });
      // 401/403/429 and bot challenges are common on government sites; they
      // are reported for a person to check, not treated as broken.
      const page = [...external.get(url)!][0]!;
      if (typeof status !== 'number' || status === 404 || status === 410 || status >= 500) add('warning', 'external-link', page, `${url} → ${status}`);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  return results.sort((a, b) => a.url.localeCompare(b.url));
}

// ——— Run ———

async function main() {
  if (!existsSync(DIST)) {
    console.error('dist/ not found. Run `npm run build` first.');
    process.exit(1);
  }
  const all = walk(DIST);
  const pages = all.filter(f => f.endsWith('.html'));
  for (const f of pages) checkPage(f);
  checkData();
  // The Content-Security-Policy (vercel.json) allows fonts only from the site
  // itself, so a font inlined as a data: URL would be blocked in production.
  for (const f of all.filter(x => x.endsWith('.css')))
    if (/url\(\s*["']?data:font\//.test(readFileSync(f, 'utf8'))) add('error', 'csp', '/' + relative(DIST, f).split(sep).join('/'), "a font is inlined as a data: URL, which font-src 'self' blocks");
  const externalResults = CHECK_EXTERNAL ? await checkExternal() : undefined;

  const errors = issues.filter(i => i.level === 'error');
  const warnings = issues.filter(i => i.level === 'warning');
  const byCheck = new Map<string, Issue[]>();
  for (const i of issues) byCheck.set(`${i.level} ${i.check}`, [...(byCheck.get(`${i.level} ${i.check}`) ?? []), i]);

  console.log(`Audited ${pages.length} pages and ${all.length - pages.length} other files; ${external.size} distinct external links.`);
  for (const [key, list] of [...byCheck].sort()) {
    console.log(`\n${key}: ${list.length}`);
    for (const i of list.slice(0, 12)) console.log(`  ${i.page}  ${i.detail}`);
    if (list.length > 12) console.log(`  … and ${list.length - 12} more`);
  }
  console.log(`\n${errors.length} errors, ${warnings.length} warnings.`);

  const out = join(ROOT, 'test-results', 'site-audit.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(
    out,
    JSON.stringify(
      {
        generated: new Date().toISOString(),
        pages: pages.length,
        errors: errors.length,
        warnings: warnings.length,
        issues,
        external: externalResults ?? [...external.keys()].sort().map(url => ({ url, pages: external.get(url)!.size })),
      },
      null,
      2,
    ),
  );
  if (errors.length) process.exit(1);
}

main();
