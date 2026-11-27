/**
 * Static paths for the dynamic routes, shared by the English pages and
 * their /fil/ counterparts so both languages always build the same pages.
 */
import { places, site } from './site';

export const regionPaths = () => site.regions.map(r => ({ params: { slug: r.slug }, props: { region: r } }));
export const placePaths = () => places.map(p => ({ params: { slug: p.slug }, props: { place: p } }));
