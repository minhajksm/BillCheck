/**
 * Talking to the API about covers, and which one to use for an admission.
 * Only offered when GET /health says the API has it on.
 */

import { apiFetch } from "@/lib/api";

export type CoverKind =
  | "pmjay_70plus"
  | "govt_employee"
  | "group_policy"
  | "personal_policy"
  | "super_topup";

export const COVER_KINDS: CoverKind[] = [
  "pmjay_70plus",
  "govt_employee",
  "group_policy",
  "personal_policy",
  "super_topup",
];

/** Kinds that are policies: they have a room-rent cap and a co-pay. */
export const POLICY_KINDS: CoverKind[] = ["group_policy", "personal_policy"];

export type Cover = {
  id: string;
  kind: CoverKind;
  provider?: string;
  roomRentCapped?: boolean;
  /** Rupees, a super top-up's deductible. */
  deductible?: number;
  copayPercent?: number;
};

export type NewCover = Omit<Cover, "id"> & {
  /** Typed in by hand, or confirmed from a document. */
  source?: "entered" | "document";
};

type ApiCover = {
  id: string;
  kind: CoverKind;
  provider: string | null;
  room_rent_capped: boolean | null;
  deductible: string | null;
  copay_percent: string | null;
};

const toCover = (c: ApiCover): Cover => ({
  id: c.id,
  kind: c.kind,
  provider: c.provider ?? undefined,
  roomRentCapped: c.room_rent_capped ?? undefined,
  deductible: c.deductible === null ? undefined : Number(c.deductible),
  copayPercent: c.copay_percent === null ? undefined : Number(c.copay_percent),
});

/** Whether the API has the cover helper on. A server that cannot be asked says no. */
export async function stackEnabled(): Promise<boolean> {
  try {
    return (
      (await apiFetch<{ stack_optimizer?: boolean }>("/health"))
        .stack_optimizer === true
    );
  } catch {
    return false;
  }
}

export async function listCovers(
  token: string,
  memberId: string,
): Promise<Cover[]> {
  return (
    await apiFetch<ApiCover[]>(`/members/${memberId}/covers`, { token })
  ).map(toCover);
}

export async function addCover(
  token: string,
  memberId: string,
  cover: NewCover,
): Promise<Cover> {
  return toCover(
    await apiFetch<ApiCover>(`/members/${memberId}/covers`, {
      method: "POST",
      token,
      body: {
        kind: cover.kind,
        provider: cover.provider ?? null,
        room_rent_capped: cover.roomRentCapped ?? null,
        deductible: cover.deductible ?? null,
        copay_percent: cover.copayPercent ?? null,
        source: cover.source ?? "entered",
      },
    }),
  );
}

export async function deleteCover(
  token: string,
  memberId: string,
  coverId: string,
): Promise<void> {
  await apiFetch<void>(`/members/${memberId}/covers/${coverId}`, {
    method: "DELETE",
    token,
  });
}

export type AdmissionType = "planned" | "emergency";

export type PlanMode =
  | "out_of_scope"
  | "emergency"
  | "ask_room_preference"
  | "scheme_package"
  | "private_policy";

/** One line of the plan. `key` is "stack.<name>"; the words are in the app. */
export type PlanStep = {
  key: string;
  confirmed: boolean;
  params: Record<string, string>;
  ruleId?: string;
  /** Empty until a person has checked the rule against an official source. */
  source: string[];
  verifiedOn?: string;
  checkAt: string[];
};

export type Plan = { mode: PlanMode; steps: PlanStep[]; questions: string[] };

type ApiPlan = {
  mode: PlanMode;
  steps: {
    key: string;
    confirmed: boolean;
    params: Record<string, string>;
    rule_id: string | null;
    source: string[];
    verified_on: string | null;
    check_at: string[];
  }[];
  questions: string[];
};

export async function readPlan(
  token: string,
  memberId: string,
  request: { admissionType: AdmissionType; wantsPrivateRoom: boolean | null },
): Promise<Plan> {
  const plan = await apiFetch<ApiPlan>(`/members/${memberId}/stack`, {
    method: "POST",
    token,
    body: {
      state: "MH",
      admission_type: request.admissionType,
      wants_private_room: request.wantsPrivateRoom,
    },
  });
  return {
    mode: plan.mode,
    questions: plan.questions,
    steps: plan.steps.map((s) => ({
      key: s.key,
      confirmed: s.confirmed,
      params: s.params,
      ruleId: s.rule_id ?? undefined,
      source: s.source,
      verifiedOn: s.verified_on ?? undefined,
      checkAt: s.check_at,
    })),
  };
}
