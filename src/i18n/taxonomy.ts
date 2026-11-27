/** Server-only: taxonomy (crime classification) labels in the page language. */
import taxonomyFil from './taxonomy.fil.json';
import { localizedField, type Lang, type RegistryFil } from './index';

const FIL = taxonomyFil as unknown as { groups: RegistryFil; categories: RegistryFil };

export function taxonText<T extends { id: string }>(kind: 'groups' | 'categories', entry: T, field: keyof T & string, lang: Lang): string {
  const english: unknown = entry[field];
  if (typeof english !== 'string') return '';
  return localizedField(FIL[kind], entry.id, field, english, lang);
}
