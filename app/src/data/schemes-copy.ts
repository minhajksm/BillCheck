/**
 * Turning what the API found into words, and the label a scheme gets.
 *
 * The API sends keys and plain parameters, never sentences. A finding resting
 * on a rule nobody has checked against an official source is "May apply",
 * never "Likely": "likely" is for a rule with a source and a date.
 */

import type { TFunction } from 'i18next';

import { ApiError } from '@/lib/api';

import { scanErrorMessage } from './scan-errors';
import type { Finding, FindingStatus, Reason } from './schemes-api';
import { lookup } from './stack-copy';

export type FindingLabel = FindingStatus | 'may_apply';

/** The label under the scheme's name. Unchecked rules cannot say "likely". */
export function findingLabel(finding: Finding): FindingLabel {
  return finding.status === 'likely' && !finding.verified ? 'may_apply' : finding.status;
}

export const LABEL_TONE: Record<FindingLabel, 'green' | 'indigo' | 'amber' | 'grey'> = {
  likely: 'green',
  may_apply: 'indigo',
  ask_desk: 'amber',
  needs_info: 'grey',
  not_indicated: 'grey',
};

/** "eligibility.reason.age_70_or_over" -> the sentence, with the member's name and age filled in. */
export function reasonText(t: TFunction, reason: Reason, who: { name: string; age?: number }): string {
  const params: Record<string, string | number> = { ...reason.params, name: who.name, age: who.age ?? '' };
  // A card type is a word the family knows from the card, in their language.
  if (reason.params.card) params.card = lookup(t, `schemes.cards.${reason.params.card}`);
  return lookup(t, reason.key, params);
}

/** Where to look, once, over every unchecked reason of a finding. */
export function checkAtFor(finding: Finding): string[] {
  return [...new Set(finding.reasons.filter((r) => !r.confirmed).flatMap((r) => r.checkAt))];
}

/** What to tell the family when a document can't be used. */
export function documentErrorMessage(t: TFunction, error: unknown, maxPages: number): string {
  if (error instanceof ApiError && error.code === 'wrong_document') {
    return error.document
      ? t('schemes.errors.wrongDocumentNamed', { document: error.document })
      : t('schemes.errors.wrongDocument');
  }
  if (error instanceof ApiError && error.code === 'unreadable_document') {
    return t('schemes.errors.unreadable');
  }
  return scanErrorMessage(t, error, maxPages);
}

export function documentErrorTitle(t: TFunction, error: unknown): string {
  if (error instanceof ApiError && error.code === 'wrong_document') {
    return t('schemes.errors.wrongDocumentTitle');
  }
  return t('schemes.errors.title');
}
