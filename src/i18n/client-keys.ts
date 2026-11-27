/**
 * Which interface strings ship to the browser (src/i18n/client-messages.json).
 * Islands and src/lib/format.ts may only use keys under these prefixes;
 * tests/i18n.test.ts checks every key they reference.
 */
export const CLIENT_PREFIXES = [
  'locale.',
  'status.',
  'statusShort.',
  'value.',
  'unit.',
  'change.',
  'date.',
  'flag.',
  'placeType.',
  'geo.',
  'group.',
  'qa.',
  'dash.',
  'map.',
  'chart.',
  'island.',
  'search.',
  'common.',
  'stat.',
  'nav.',
] as const;

export const isClientKey = (key: string) => CLIENT_PREFIXES.some(p => key.startsWith(p));
