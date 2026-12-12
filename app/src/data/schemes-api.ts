/**
 * Finding out which schemes a member may be able to use, from their documents.
 *
 * A document is read into proposed facts and nothing is saved by reading. The
 * family confirms what was found, and only then does the app save it: the
 * ration card and ESIC facts on the member, a policy as a cover. Aadhaar is
 * not read; the family gives a date of birth and a state.
 */

import type { ScannedPage } from '@/data/cases-api';
import { sendPages } from '@/data/cases-api';
import type { CoverKind } from '@/data/stack-api';
import { apiFetch } from '@/lib/api';

export type DocumentKind = 'policy' | 'ration_card' | 'esic_card';
export const DOCUMENT_KINDS: DocumentKind[] = ['ration_card', 'esic_card', 'policy'];

export type RationCard = 'antyodaya' | 'annapurna' | 'yellow' | 'orange' | 'white' | 'other' | 'none';
export const RATION_CARDS: RationCard[] = ['antyodaya', 'annapurna', 'yellow', 'orange', 'white', 'other', 'none'];

export type EsicStatus = 'insured_person' | 'dependant' | 'none';
export const ESIC_STATUSES: EsicStatus[] = ['insured_person', 'dependant', 'none'];

/** The state is two letters, "MH". Anything else is "another state" to the rules. */
export const HOME_STATE = 'MH';
export const OTHER_STATE = 'XX';

export type Facts = {
  state?: string;
  rationCardType?: RationCard;
  esicStatus?: EsicStatus;
  /** Read-only here: the member's own details hold it. */
  dateOfBirth?: string;
  age?: number;
};

type ApiFacts = {
  state: string | null;
  ration_card_type: RationCard | null;
  esic_status: EsicStatus | null;
  date_of_birth: string | null;
  age: number | null;
};

const toFacts = (f: ApiFacts): Facts => ({
  state: f.state ?? undefined,
  rationCardType: f.ration_card_type ?? undefined,
  esicStatus: f.esic_status ?? undefined,
  dateOfBirth: f.date_of_birth ?? undefined,
  age: f.age ?? undefined,
});

export async function readFacts(token: string, memberId: string): Promise<Facts> {
  return toFacts(await apiFetch<ApiFacts>(`/members/${memberId}/facts`, { token }));
}

/** The API takes the whole set: a field left out is cleared. */
export async function saveFacts(token: string, memberId: string, facts: Facts): Promise<Facts> {
  return toFacts(
    await apiFetch<ApiFacts>(`/members/${memberId}/facts`, {
      method: 'PUT',
      token,
      body: {
        state: facts.state ?? null,
        ration_card_type: facts.rationCardType ?? null,
        esic_status: facts.esicStatus ?? null,
      },
    }),
  );
}

// --- reading a document ------------------------------------------------------

export type PolicyRead = {
  kind: 'group_policy' | 'personal_policy' | 'super_topup' | 'unknown';
  insurer: string;
  sumInsured?: number;
  roomRent: 'capped' | 'not_capped' | 'unknown';
  /** As printed, so the family can check the reader's "capped". */
  roomRentText: string;
  coPayPercent?: number;
  deductible?: number;
  insuredNames: string[];
};

export type DocumentRead = {
  seen: DocumentKind | 'other';
  title: string;
  policy?: PolicyRead;
  rationCard?: { cardType: RationCard | 'unknown'; cardText: string; state: string };
  esicCard?: { role: EsicStatus | 'unknown' };
};

type ApiDocument = {
  seen: DocumentKind | 'other';
  title: string;
  policy: {
    kind: PolicyRead['kind'];
    insurer: string;
    sum_insured: number | null;
    room_rent: PolicyRead['roomRent'];
    room_rent_text: string;
    co_pay_percent: number | null;
    deductible: number | null;
    insured_names: string[];
  } | null;
  ration_card: { card_type: RationCard | 'unknown'; card_text: string; state: string } | null;
  esic_card: { role: EsicStatus | 'unknown' } | null;
};

const toDocument = (d: ApiDocument): DocumentRead => ({
  seen: d.seen,
  title: d.title,
  policy: d.policy
    ? {
        kind: d.policy.kind,
        insurer: d.policy.insurer,
        sumInsured: d.policy.sum_insured ?? undefined,
        roomRent: d.policy.room_rent,
        roomRentText: d.policy.room_rent_text,
        coPayPercent: d.policy.co_pay_percent ?? undefined,
        deductible: d.policy.deductible ?? undefined,
        insuredNames: d.policy.insured_names,
      }
    : undefined,
  rationCard: d.ration_card
    ? { cardType: d.ration_card.card_type, cardText: d.ration_card.card_text, state: d.ration_card.state }
    : undefined,
  esicCard: d.esic_card ?? undefined,
});

/**
 * Reads a document into proposed facts. Nothing is saved. The API answers a
 * wrong document or an unreadable one with 422, which `sendPages` keeps the
 * code of (`apiFetch` would turn it into a generic error).
 */
export async function readDocument(
  token: string,
  memberId: string,
  kind: DocumentKind,
  pages: ScannedPage[],
): Promise<DocumentRead> {
  return toDocument(
    (await sendPages(token, `/members/${memberId}/documents/read`, pages, { kind })) as ApiDocument,
  );
}

// --- the answer --------------------------------------------------------------

export type Scheme = 'pmjay_70plus' | 'mjpjay' | 'esic';
export type FindingStatus = 'likely' | 'not_indicated' | 'needs_info' | 'ask_desk';

export type Reason = {
  key: string;
  confirmed: boolean;
  params: Record<string, string>;
  ruleId?: string;
  source: string[];
  verifiedOn?: string;
  checkAt: string[];
};

export type Finding = {
  scheme: Scheme;
  status: FindingStatus;
  /** True only when every rule behind it has a source and a date. */
  verified: boolean;
  reasons: Reason[];
};

export type HeldCover = { id: string; kind: CoverKind; provider?: string; source: 'entered' | 'document' };

export type Eligibility = {
  findings: Finding[];
  held: HeldCover[];
  /** i18n keys of facts still missing. */
  questions: string[];
};

type ApiEligibility = {
  findings: {
    scheme: Scheme;
    status: FindingStatus;
    verified: boolean;
    reasons: {
      key: string;
      confirmed: boolean;
      params: Record<string, string>;
      rule_id: string | null;
      source: string[];
      verified_on: string | null;
      check_at: string[];
    }[];
  }[];
  held: { id: string; kind: CoverKind; provider: string | null; source: 'entered' | 'document' }[];
  questions: string[];
};

export async function readEligibility(token: string, memberId: string): Promise<Eligibility> {
  const result = await apiFetch<ApiEligibility>(`/members/${memberId}/eligibility`, { token });
  return {
    findings: result.findings.map((f) => ({
      scheme: f.scheme,
      status: f.status,
      verified: f.verified,
      reasons: f.reasons.map((r) => ({
        key: r.key,
        confirmed: r.confirmed,
        params: r.params,
        ruleId: r.rule_id ?? undefined,
        source: r.source,
        verifiedOn: r.verified_on ?? undefined,
        checkAt: r.check_at,
      })),
    })),
    held: result.held.map((h) => ({ ...h, provider: h.provider ?? undefined })),
    questions: result.questions,
  };
}
