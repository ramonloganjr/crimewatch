/**
 * Server-only: whether any Filipino routes (src/pages/fil/) are built.
 * Until they are, the language toggle and hreflang alternates are left
 * out, so no page links to a /fil/ address that would 404.
 *
 * Kept out of ./index.ts because React islands import that module, and a
 * glob over page files must never reach the client bundle.
 */
export const HAS_FIL_ROUTES: boolean = Object.keys(import.meta.glob('../pages/fil/**/*.{astro,ts,md,mdx}')).length > 0;
