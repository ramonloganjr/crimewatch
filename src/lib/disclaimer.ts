/**
 * Data disclaimer: version and acknowledgment storage.
 *
 * Visitors acknowledge the disclaimer once per version (DisclaimerGate.astro).
 * The acknowledgment is kept only in their own browser: localStorage, or
 * sessionStorage when localStorage is unavailable. It holds the version and
 * the time of acknowledgment, nothing that identifies anyone, and is never
 * sent anywhere. A decline lasts for the browser session only.
 *
 * Changing the disclaimer text (catalogue keys DISCLAIMER_TEXT_KEYS) fails
 * tests/disclaimer.test.ts until someone decides whether the change is
 * material:
 * - material (meaning, scope, obligations change): set DISCLAIMER_VERSION to
 *   the date it takes effect, so every visitor is asked to acknowledge again;
 * - not material (typo, wording): leave the version as it is.
 * Either way, update DISCLAIMER_TEXT_SHA256 to the value the test prints.
 */

/** Date the current disclaimer took effect (ISO). Bump for material changes only. */
export const DISCLAIMER_VERSION = '2026-11-27';

/** SHA-256 of the English disclaimer text the version above was approved with. */
export const DISCLAIMER_TEXT_SHA256 = 'a16dd4593dd2b3352087dcc265c4bda683f902e6cd60aaeb9accb155a04096a6';

/** Catalogue keys whose English makes up the disclaimer's terms. */
export const DISCLAIMER_TEXT_KEYS = /^(disclaimer\.(?!title$|description$|lede$|meta$|toc\.)|gate\.(intro|point\.|checkbox))/;

/** Browser storage keys. */
export const DISCLAIMER_STORAGE_KEY = 'crimewatch.disclaimer';
export const DISCLAIMER_DECLINED_KEY = 'crimewatch.disclaimer.declined';

/** What is stored when someone agrees. */
export interface DisclaimerAcknowledgment {
  version: string;
  acceptedAt: string;
}
