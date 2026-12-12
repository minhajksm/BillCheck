/**
 * Turning a plan step into words.
 *
 * The API sends a key and a few plain parameters, never a sentence, so the
 * line is composed here in the family's language. A step that rests on a rule
 * nobody has checked against an official source arrives unconfirmed: it is
 * shown as something to ask the hospital's desk, never as a statement.
 */

import type { TFunction } from "i18next";

import { formatINR } from "@/lib/format";

import type { PlanStep } from "./stack-api";

/**
 * A translation looked up by a key built at run time. The typed `t` only knows
 * literal keys; the plan's keys come from the API, so a test checks the files
 * carry every one the API can send.
 */
export const lookup = (t: TFunction, key: string, options?: object): string =>
  (t as unknown as (k: string, o?: object) => string)(key, options);

/** "stack.use_70plus_card" -> "use_70plus_card". */
export const stepName = (step: PlanStep): string =>
  (step.confirmed ? step.key : (step.params.about ?? step.key)).replace(
    /^stack\./,
    "",
  );

/** The line a family reads for one step. */
export function stepText(t: TFunction, step: PlanStep): string {
  const name = stepName(step);
  if (!step.confirmed) {
    return t("stack.askDesk", { topic: lookup(t, `stack.topics.${name}`) });
  }
  const params: Record<string, string> = { ...step.params };
  // Money is rupees, grouped the Indian way, whatever the language.
  if (params.deductible !== undefined)
    params.deductible = formatINR(Number(params.deductible));
  return lookup(t, `stack.steps.${name}`, params);
}

/** What a cover is, in a line: its kind, then the terms the family gave. */
export function coverSummary(
  t: TFunction,
  cover: {
    roomRentCapped?: boolean;
    copayPercent?: number;
    deductible?: number;
  },
): string {
  const parts: string[] = [];
  if (cover.roomRentCapped === true) parts.push(t("stack.details.roomCapped"));
  if (cover.roomRentCapped === false)
    parts.push(t("stack.details.roomNotCapped"));
  if (cover.copayPercent !== undefined)
    parts.push(t("stack.details.coPay", { percent: cover.copayPercent }));
  if (cover.deductible !== undefined)
    parts.push(
      t("stack.details.deductible", { amount: formatINR(cover.deductible) }),
    );
  return parts.join(" · ");
}
