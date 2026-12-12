# Rule sheet: 70+ parent, Maharashtra (Phase 0 draft)

Status: **research draft. No rule here is verified.** Nothing from this sheet may be loaded into the app until a person has checked each rule against the primary source and filled in `verified_on`.

How this was gathered: web search only. The primary sites (pmindia.gov.in, irdai.gov.in, pmjay.gov.in, the Maharashtra health society) are not reachable from this build environment, so every entry below rests on secondary pages (insurer blogs, aggregators) that quote the official text. Secondary pages disagree in places. Searched on 2026-12-12.

## Rules found

| ID | Rule | Confidence | Where it came from | Primary source to check |
| --- | --- | --- | --- | --- |
| PMJAY70-ELIG | Everyone aged 70 or over is eligible for AB PM-JAY cover, whatever their income. Launched 29 Oct 2024 (one source gives a different date). | Medium: many sources agree | [Cabinet note, via PM India](https://www.pmindia.gov.in/en/news_updates/cabinet-approves-health-coverage-to-all-senior-citizens-of-the-age-70-years-and-above-irrespective-of-income-under-ayushman-bharat-pradhan-mantri-jan-arogya-yojana-ab-pm-jay/) (found in search, not opened) | The Cabinet note and the NHA guidelines on expansion to 70+ |
| PMJAY70-AMOUNT | A senior in a family already under PM-JAY gets an extra top-up of up to ₹5 lakh a year for themselves alone. A senior in a family not under PM-JAY gets up to ₹5 lakh a year on a family basis. | Medium-high: the search quoted the cabinet wording | Same cabinet note | Same |
| PMJAY70-PRIVATE | Having private health insurance or ESIC does not disqualify a senior from the 70+ cover. | **Low**: blogs only, one adds "the family's cover continues" | [Manipal Cigna](https://www.manipalcigna.com/blog/ayushman-bharat-eligibility-for-people-above-70), [BestWorstInsurance](https://www.bestworstinsurance.com/in/senior-health/government-schemes) | NHA 70+ guidelines |
| PMJAY70-CGHS | A senior who already has CGHS, ECHS or CAPF cover must choose between that and PM-JAY. | **Low-medium**: blogs only | Same blogs | NHA 70+ guidelines |
| MH-MJPJAY | Maharashtra's MJPJAY has been integrated with PM-JAY since 1 Jul 2024, ₹5 lakh per family per year cashless. One source says it became universal for all residents; others say integrated framework only. | **Low**: sources conflict | [Coversure](https://www.coversure.in/blog/health-insurance/mahatma-jyotirao-phule-jan-arogya-yojana-maharashtra/), [Schemewala](https://www.schemewala.com/scheme/mjpjay-jan-arogya-yojana-maharashtra) | Maharashtra State Health Assurance Society notices and GRs |
| IRDAI-CHOOSE | A policyholder with several health policies may choose which one to claim under. For indemnity policies the first insurer coordinates with the others to settle the balance. Fixed-benefit policies each pay independently. | **Low-medium**: the claim comes from a secondary FAQ | [IRDAI master circular, 29 May 2024](https://irdai.gov.in/documents/37343/365525/) (found in search, not opened), secondary summaries | The circular text itself, and whether a newer version exists |
| IRDAI-CASHLESS | Insurers must decide a cashless request within 1 hour and give final discharge authorisation within 3 hours. Cashless must be offered for planned and emergency admissions. | Medium: news and summaries agree | Master circular 2024 | The circular text |

## What the research did NOT find (the important part)

The product promise is the **order**: which cover to use first. **No source found says that.** The rules above say who is eligible and that a policyholder may choose; none says what a Maharashtra family should present first, or whether PM-JAY pays before, after or instead of a private policy. Until that is answered from a primary source, the optimizer would be guessing on its core claim. Open questions, in priority order:

1. If a 70+ parent holds a private or group policy and a PM-JAY 70+ card, can both be used for one admission? In which order, and does the hospital decide or the family?
2. Is PM-JAY treated as payer of last resort, or can it be used first and the private policy claimed for what is left?
3. In Maharashtra, does the 70+ top-up sit on top of the MJPJAY family cover, and is it paid through the same hospital desk?
4. Which Maharashtra hospitals are empanelled for 70+ packages, and are all specialities open to 70+ beneficiaries?
5. Does a corporate group policy usually cover a parent at all? (Most cover only spouse and children, so this may rarely apply to the 70+ case.)
6. Super top-up mechanics (deductible, what counts toward it) and room-rent proportionate deduction: needed for the "avoid the co-pay trap" claim, and not researched here.
7. Does the answer differ for planned versus emergency admission, and for a cancer or cardiac package versus a general one?
8. Do PM-JAY rates apply when the hospital treats the patient under PM-JAY, with no top-up billing allowed? What does the family still pay?

## Answers supplied by the product owner (2026-12-12)

Answers to open questions 1, 2, 3, 5 and 8, with the sources they cite. They are still secondary (insurer and aggregator blogs, an NDTV Profit article, pmjayhospitals.com). One cited link is a **UAT (test) server** of the Maharashtra scheme site (`mjpjayuat.jeevandayee.gov.in`); do not cite it as a source, find the live official page instead. Status of each: **claimed, not verified.**

| ID | Claim | What still needs checking |
| --- | --- | --- |
| COMBINE-NO-DOUBLE | The same rupee cannot be claimed twice. Combining PM-JAY and a private policy for one admission is allowed. | The exact wording in the NHA guidelines and the policy's other-insurance clause. |
| PKG-NO-BALANCE-BILL | An empanelled hospital admitting under a PM-JAY/MJPJAY package may not bill the patient extra on top of the package rate. | NHA/MJPJAY guidelines. Whether any family-paid upgrade (private room) is allowed *outside* the package. |
| PKG-GENERAL-WARD | A patient admitted under the package is treated in a general ward, so there is usually no remaining bill for a private policy. | Stated as fact in secondary sources; the primary text must say it. |
| SECONDARY-CLAIM | If a government scheme settles only part of an admissible bill, the balance can go to a private insurer as a reimbursement claim, subject to policy terms. | Weakest claim here: it conflicts with PKG-NO-BALANCE-BILL unless "partial coverage" is defined. Needs an insurer or IRDAI statement. |
| MH-JOINT-DESK | In Maharashtra, MJPJAY and PM-JAY run jointly through the same Arogyamitra desk at empanelled hospitals. | Maharashtra State Health Assurance Society notice. |
| MH-70PLUS-TOPUP | The 70+ card gives the ring-fenced ₹5 lakh senior top-up for PM-JAY packages, on top of MJPJAY's family ₹5 lakh. | Inference from two sources. Earlier searches found the "universal MJPJAY" claim disputed. The top-up's exact relationship to MJPJAY is unconfirmed. |
| GROUP-PARENTS | Many corporate group policies cover parents, often as a voluntary top-up with a 10% to 20% co-pay. | Employer-specific. The app should ask, not assume. |

### What this suggests the decision actually turns on

If the claims hold, the order is not fixed. It depends on **where and how the patient is admitted**, which the family can answer:

1. **Admitted under the scheme package** (empanelled hospital, general ward, a covered treatment): the scheme takes the whole package, with no balance billing, so little or nothing is left for a private policy.
2. **Private room, non-empanelled hospital, or a non-covered treatment:** the private or group policy is the one to use, and the 70+ card may not apply at all.
3. **Both are possible at the hospital:** this is the real "which first" case. It compares the group policy with a 10% to 20% co-pay and room-rent limits against the 70+ cover with no co-pay and a general ward. The family chooses on room preference, not on rule order.

So the optimizer may be a **decision helper keyed on admission type**, not a strict sequencing engine. That is a smaller and more honest product, and a change from the plan's "claim sequence" wording. It should be confirmed before Phase 1 shapes the rule schema around it.

Caveat: "many private corporate hospitals refuse scheme admissions if the family wants a private room" came from a blog and is anecdotal. It should not become a rule.

## Who has to close these

Someone with health-insurance or scheme-desk experience should answer 1 to 3 from the NHA guidelines and a call to a Maharashtra scheme desk, and put the answers and sources in this file. The engine cannot start until those are done.

## Proposed next steps

- A person verifies the table above and answers the open questions, then fills `verified_on` per rule.
- Then Phase 1 starts: a rule schema and a pure `plan_stack` function, with tests, loading only rules that carry a source and `verified_on`.
- Each rule that is wrong or unconfirmed makes the corresponding plan step say "ask the scheme desk" rather than a guessed order.

## Phase 1 decisions (2026-12-12)

Taken from the product owner's second round of answers. Primary sources were still not available to check.

- **Official portals to check against:** `jeevandayee.gov.in` (MJPJAY) and `arogya.maharashtra.gov.in` (Public Health Department). The UAT link is dropped.
- **PM-JAY and a private policy are treated as mutually exclusive per admission.** No "PM-JAY first, private second on one bill" rule until an NHA or IRDAI circular defines mixed billing. The one documented two-policy case is two *private* indemnity policies (IRDAI Master Circular, 29 May 2024, "Section 13" per the owner; section number not yet checked).
- **Room preference is a question to the family** ("Do you want a private room?"), not a hospital-refusal rule.
- **70+ top-up stacking with MJPJAY** stays "ask the Arogyamitra desk" until a Government Resolution or State Health Assurance Society circular settles it.
- **No hospital lists in the app.** The plan sends the family to the NHA hospital search and tells them to check the hospital *and* the speciality.
- **Emergency:** "stabilise first, verify empanelment within 24 hours via the Arogyamitra desk", never delay admission to compare covers.
- **Private policy inputs:** is room rent capped, and what is the super top-up deductible. Proportionate deduction is flagged when room rent is capped.

The owner described Q6 as "verified enough to code". It is coded, but its rules (`ROOM-RENT-PROPORTIONATE`, `SUPERTOPUP-DEDUCTIBLE`, `PLANNED-PREAUTH`, `EMERGENCY-STABILISE`) have no cited primary source yet, so they carry no `verified_on` and the plan renders them as "ask the desk" like the rest.

## Where the code stands

`data/rules/stack-70plus-maharashtra.json` holds the rules; `api/stack.py` is the pure `plan_stack` function; `api/tests/test_stack.py` covers it. Nothing is wired to an endpoint, table or screen. A rule becomes an instruction only when it has both `source` and `verified_on`.

## Covers table and endpoints (built)

Behind `ENABLE_STACK_OPTIMIZER` (off by default; the routes answer 404 until it is on).

- `GET/POST /members/{id}/covers`, `DELETE /members/{id}/covers/{cover_id}`: shared with everyone who follows the member. To change a cover, delete it and add it again.
- `POST /members/{id}/stack` with `admission_type`, `wants_private_room` and `state` returns the plan from `stack.plan_stack`: a mode, steps (i18n key, params, and the rule's source, `verified_on` and `check_at`), and the questions still to ask. It needs the member's date of birth.
- Table `covers` (migration `e5a9c3d17b24`), row level security on. No policy number, Aadhaar or ration-card number is stored.

Before switching it on for families: verified rules in `data/rules`, `site/privacy.html` updated for covers, and a consent step. None of those is done.

## App screens (built)

Shown only when `GET /health` says `stack_optimizer: true`, so the deployed app is unchanged while the API flag is off.

- Member screen: a "Covers and which to use" entry.
- `members/[memberId]/covers`: the covers, add and remove.
- `members/[memberId]/covers/new`: kind, provider, room-rent cap, co-pay, deductible.
- `members/[memberId]/plan`: planned or emergency, private room or not, then the plan.
- A line resting on a rule with no source and `verified_on` is shown as "Ask the Arogyamitra desk at the hospital …", with a "Not checked against an official source yet" chip and where to check. It is never worded as a statement.
- Words are in `stack.*` in `en`, `hi` and `mr`. **The Hindi and Marathi were written without a native review and need one before release**, in particular the scheme terms (Arogyamitra, pre-authorisation, co-pay, deductible, top-up).
