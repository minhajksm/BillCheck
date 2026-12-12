# Overlap & Stack Optimizer: feasibility and plan

Status: proposal, not started. Nothing in this document is built.
Needs a decision on scope first (see "Decisions needed").

## 1. Verdict

| Gap | Feasible now? | Verdict |
| --- | --- | --- |
| 1. "Which card first?" stack optimizer | Yes, as a rule engine over user-entered facts | **Build.** The only new capability, and the wedge. |
| 3. Bill and rejection co-pilot | Mostly already FairCare | **Extend, don't rebuild.** Add the bill-to-cover link and package-rate checks later. |
| 2. Empanelled hospital and package finder | No, not as a v1 | **Defer.** No open data feed, and crowdsourcing is a moderation job. |

The product idea holds: nobody explains the *sequence* across PM-JAY, ESIC, corporate group cover, a state scheme and a top-up. The risk is not engineering. It is that **a wrong answer costs a family real money during an admission**, so the work is mostly sourcing and verifying rules, not code.

## 2. Conflicts with the project's current rules

These need your confirmation before any build (CLAUDE.md: out-of-scope list, and "never change the approach without confirmation").

1. **Scope.** CLAUDE.md lists "insurance claim explainer" and "hospital comparisons" as out of scope. The optimizer is the first; the finder is the second. Both need to be moved into scope, in writing, in CLAUDE.md.
2. **"Flags are questions, not verdicts."** An optimizer that says "swipe X first" is closer to a verdict. It should be worded as "the usual order, and why", always showing the rule and its source, and always ending in "confirm with the hospital's scheme desk / your insurer's helpline". Same principle as flags: show reasoning and reference.
3. **New sensitive data.** Policy numbers, insurers, sums insured, scheme card status, household income band and ration-card type. That is new data under DPDP, so `site/privacy.html` and the consent wording (with a new consent version) must change *before* release, per CLAUDE.md.
4. **Insurance regulation.** If the app ever recommends buying or switching a policy, or earns a commission, it can fall under IRDAI intermediary rules. Keep v1 strictly "how to use what you already hold". No referral income from insurers or hospitals. This also protects the trust the bill checker has built.

## 3. What already exists and is reusable

- `api/references.py` + `data/samples/reference-prices.json`: a sourced-data pattern where an entry with no `source` is treated as sample and ignored in production. Reuse the same idea for scheme rules.
- `api/audit.py` / `arithmetic.py`: pure-Python checks with tests. The rule engine should be written the same way: pure functions, no I/O, test-first (CLAUDE.md asks for audit logic tests before UI polish).
- `api/ocr.py`, `analysis.py`, `analysis_prompt.py`, `printed_patient.py`: reading a document, then offering the extracted fields for the family to accept. The policy-PDF reader is the same flow with a different prompt and schema.
- `Member` (date of birth, address), `MemberFollower` (family sharing), `Case` (admission): the household model already exists. Age is derived from date of birth, so "70+" is computed, never stored.
- `access.py`, `cases.py`: who may see what. New records hang off a member and inherit sharing.
- i18n (`en`, `hi`, `mr`), INR grouping, Supabase RLS, Alembic, deploy runbook: all in place.

## 4. Feasibility by area

**Rule engine (feasible, low risk technically).** Inputs: member age, state, employment type, covers held, planned procedure category, planned vs emergency admission. Output: an ordered list of steps with, for each, the rule that put it there and the source and date verified. No external API needed.

**Rule content (the real cost).** The sequence depends on facts that change: PM-JAY 70+ (Vay Vandana) eligibility and its interaction with CGHS/ECHS/ESIC/private cover, which states participate in PM-JAY or run their own scheme and under what cap, whether a state scheme tops up or replaces PM-JAY, ESIC's coverage rules, IRDAI's rules on claiming under more than one policy and on cashless pre-authorisation, super top-up deductible mechanics, room-rent proportionate deduction and co-pay clauses. I have **not** verified any of these for this plan and my knowledge may be out of date. Every rule must be verified against the primary source (the scheme's official guidelines or the IRDAI circular) by a person, and stored with `source`, `source_url`, `verified_on`. Rules past a staleness date get hidden, not shown.

**Policy PDF reading (feasible).** Reuse the bill reader. Extract insurer, sum insured, room-rent limit, co-pay, deductible, waiting periods, network. Always shown back for confirmation; never trusted blindly. Policy wordings vary a lot, so expect a manual-entry fallback to be used often.

**Aadhaar / ration card.** Do not collect Aadhaar numbers or ration-card numbers. Ask category questions only ("do you hold a ration card of type X?", "is the household in your state's scheme list?"). Lower DPDP exposure, and no need for UIDAI-style handling.

**Government and ABDM integrations.** Out of v1, as you said. Eligibility lookup against the PM-JAY beneficiary database is not open to third parties. Treat ABDM sandbox/PHR registration as a later, separate project with its own compliance work.

**Hospital finder (deferred).** Empanelment lists exist on official portals but are not a stable open feed, and package availability and bed availability change daily. Crowdsourced "verified" status needs moderation and abuse handling, and a false "this hospital accepts your card" is worse than no answer. Revisit after v1 with real usage. UHI discovery is for registered participants, not an indie app by default.

**Bill co-pilot (extend).** Package-rate checks need the published package list per scheme and state, which is large and changes. Start with what FairCare already has (MRP, duplicates, quantity) and add one thing: once a case has a chosen cover, show which bill lines are commonly non-payable and ask the hospital politely. Defer scheme package-rate flags until the data is sourced.

## 5. Proposed design

### Data model (new Alembic migration; RLS on, no policies, like every other table)

- `covers`: `id`, `member_id` (cascade delete), `kind` (`pmjay`, `pmjay_70plus`, `state_scheme`, `esic`, `cghs_echs`, `group_policy`, `personal_policy`, `super_topup`), `provider`, `sum_insured`, `deductible`, `room_rent_cap`, `copay_percent`, `valid_until`, `source_document` (nullable), `confirmed` (bool), `created_at`. No policy-number column in v1; add only if a feature needs it.
- `member_facts`: state, employment type, ration-card category. Kept minimal; optional.
- `stack_runs` (optional): the answer given, the rules version used, for the family's later reference. Skip if we decide on minimal retention.

Retention follows the existing rule: kept until deleted, deleted with the member.

### Rule data

`data/rules/*.json`, one file per scheme family, each entry:
`id`, `applies_when`, `effect`, `explanation_key` (i18n), `source`, `source_url`, `verified_on`. Entries with no `source` are samples and ignored in production, exactly as for prices. A test fails if any shipped rule lacks `verified_on`.

### API (new module, nothing in the bill path changes)

- `covers.py`: CRUD for covers on a member, using the existing access checks.
- `stack.py`: pure `plan_stack(member, covers, procedure, planned) -> StackPlan`. Steps, each with reason, rule id, source, and "what to ask / bring".
- `POST /members/{id}/stack`: returns the plan.
- `policy_reader.py`: reuses `ocr.py`; returns proposed cover fields for confirmation.

### App

New "Cover" tab under a member: add covers (manual or scan a policy PDF), then "Plan for an admission": pick procedure type and planned/emergency, see the ordered steps with reasoning and sources, and a short message to the hospital's insurance desk, generated like the existing billing-desk message (en/hi/mr). Wire the case's chosen cover into the existing case screen later.

### Copy and trust

Language like "Usually the hospital asks for the corporate cover first, because…", never "you must". Visible "last checked" date on every rule. A "this looks wrong" button that records the rule id for review (feeds the data fix loop).

## 6. Phases

**Phase 0: decisions and rule research (1–2 weeks, mostly not code).**
Confirm scope. Pick the launch states (suggest one or two: the largest share of your users, e.g. Maharashtra, given Marathi support). Build the rule sheet for the 70+ parent case: list each rule, source, verification. Have someone with insurance or health-policy experience review it. Get the legal read on advice and IRDAI exposure.

**Phase 1: engine and tests (about 2 weeks).**
`stack.py`, rule JSON schema, loader, tests for every rule and for conflicts (two rules saying different things must fail a test). No UI yet. Gate: all rules sourced and verified.

**Phase 2: covers and policy reader (about 2 weeks).**
Migration, CRUD, access tests, policy PDF reader with confirm-before-save. Update `privacy.html` and consent version here, before anything ships.

**Phase 3: app screens (about 2–3 weeks).**
Cover list, add/scan, plan screen, desk message in three languages, i18n tests (the repo already tests the three languages stay in step). Android first.

**Phase 4: closed beta.**
Ship behind a flag (`ENABLE_STACK_OPTIMIZER`) to a small group of families with 70+ parents. Measure: did the plan match what the hospital desk said? Fix rules from the "looks wrong" reports before widening.

**Later, only with evidence:** package-rate flags in the bill checker; empanelment finder; ABDM PHR/EUA registration.

## 7. Risks

| Risk | Mitigation |
| --- | --- |
| A wrong sequence loses a family a cashless benefit | Sourced, dated rules; stale rules hidden; "confirm with the desk" on every plan; closed beta first |
| Rules change under us (PM-JAY expansions, state changes) | `verified_on` plus a staleness limit; a named owner reviews quarterly |
| Regulatory exposure (IRDAI) | v1 explains existing covers only; no selling, no commission |
| New sensitive data under DPDP | Minimal fields, no Aadhaar/ration-card numbers, consent version bump, privacy page updated first |
| Policy PDFs read wrongly | Always confirm; manual entry fallback; never act on unconfirmed fields |
| Crowdsourced data abuse (finder) | Deferred |

## 8. Decisions needed from you

1. Move "insurance claim explainer" (and later, "hospital comparisons") into scope in CLAUDE.md?
2. Which states and covers for the first release? Suggest the 70+ parent case in one or two states.
3. Who verifies the rule sheet? Someone has to own it; it is not something the code can settle.
4. Monetization: if it is anything other than a user subscription or one-off fee, the IRDAI question comes first.
5. Is a closed beta behind a flag acceptable before a public release?
