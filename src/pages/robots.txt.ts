import type { APIRoute } from 'astro';

export const GET: APIRoute = ({ site }) =>
  new Response(
    ['User-agent: *', 'Allow: /', 'Disallow: /offline/', 'Disallow: /fil/offline/', '', `Sitemap: ${new URL('/sitemap-index.xml', site).toString()}`, ''].join('\n'),
    { headers: { 'content-type': 'text/plain; charset=utf-8' } }
  );
