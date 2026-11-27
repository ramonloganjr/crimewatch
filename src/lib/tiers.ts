/**
 * The four tiers of 2025–2026 figures (see Methodology → Kinds of figures),
 * plus the "read with care" marker used beside them. One definition, so the
 * home page and the Latest figures page always label a tier the same way.
 */
import { t, type Key, type Lang } from '../i18n';

export type Tier = 'official' | 'provisional' | 'survey' | 'independent' | 'caution';

export const TIERS: Record<Tier, { key: Key; variant: 'navy' | 'warning' | 'outline' | 'default' }> = {
  official: { key: 'tier.official', variant: 'navy' },
  provisional: { key: 'tier.provisional', variant: 'warning' },
  survey: { key: 'tier.survey', variant: 'outline' },
  independent: { key: 'tier.independent', variant: 'outline' },
  caution: { key: 'tier.caution', variant: 'default' },
};

export const tierLabel = (tier: Tier, lang: Lang) => t(lang, TIERS[tier].key);
