# From documents to schemes: which covers a household can use

Status: design and research draft. Nothing here is built. Supersedes the "family adds their covers by hand" approach in `docs/stack-optimizer-plan.md`; the 70+/Maharashtra rule sheet (`docs/stack-rules-70plus-maharashtra.md`) still applies as the "which one to use" step that comes after.

## 1. The change

Before: the family lists the covers they hold, and the app says which to use.
Now: the family adds documents (Aadhaar, ration card, insurance policy, employer or scheme cards) and the app works out **which schemes they may be able to use**, then which to use for an admission.

The "which one to use" engine (`api/stack.py`) is unchanged. What changes is where its inputs come from: a covers list *found from documents*, not typed in.

## 2. What documents can and cannot prove

This decides what the feature can honestly promise.

| Document | What it tells us | What it does **not** tell us |
| --- | --- | --- |
| Aadhaar card | Name, date of birth, gender, address (so the state) | Whether the family is on any scheme's beneficiary list. Income. Employment. |
| Ration card | Card type (Antyodaya, Priority/Yellow/Orange, White/APL), family members, district | Whether a white-card family qualifies under a distressed-district rule (that needs a 7/12 land extract) |
| Ayushman card, if they have one | They are already a PM-JAY beneficiary, and who in the family | Anything if they don't have one |
| Insurance policy (PDF or photo) | Insurer, sum insured, room-rent cap, co-pay, deductible, who is insured, policy period, whether it is a top-up | Whether the hospital is in the insurer's cashless network today |
| Employer card, ESIC card, CGHS/ECHS card | That a person belongs to that scheme | Whether a *dependant parent* qualifies (income conditions) |
| Pension or service papers | Possible CGHS/ECHS/CAPF entitlement | The entitlement itself |

**Consequence:** for several schemes the app can say "likely", "possible" or "ask", never "eligible". The one place a document settles it is the 70+ card (age). For PM-JAY family cover, no household document proves it: it rests on a government database (SECC 2011) and is checked at the beneficiary portal or an Arogyamitra kiosk. The app should say exactly that.

## 3. The list of schemes and what decides each

Research status: every row is from secondary web sources (insurer blogs, aggregators, slides), because the official sites are not reachable from this build environment. **None is verified.** "Not researched" rows must not appear in the app until they are.

| Scheme | Deciding facts | Documents that provide them | Research status |
| --- | --- | --- | --- |
| **PM-JAY, 70+ (Ayushman Vay Vandana)** | Age 70 or over, any income. CGHS/ECHS/CAPF members choose one or the other. Private cover or ESIC does not disqualify. | Aadhaar (age), CGHS/ECHS/CAPF card | Found. Earlier sheet. |
| **PM-JAY, family cover (SECC)** | Listed in SECC 2011 by deprivation or occupational category; some exclusions (government employees, larger landholdings, others differ by source) | None proves it. Ayushman card shows it if held. | Found, sources disagree on exclusions. Beneficiary-list check is the real test. |
| **MJPJAY (Maharashtra)** | Ration card type. Yellow, Orange, Antyodaya, Annapurna reported eligible. White card disputed: separate category for some (government employees; farmers in distressed districts with a 7/12 extract). Integrated with PM-JAY since July 2024 per some sources. | Ration card, ID proof; hospital checks at the Arogyamitra desk | Found, conflicting on white cards and universality. |
| **ESIC** | Insured worker earning up to ₹21,000 a month (₹25,000 if disabled). Cover extends to family, including dependent parents under an income condition (figure not found). Access to PM-JAY hospitals under an NHA-ESIC arrangement is a hospital-access arrangement, not eligibility. | ESIC card / IP number, wage slip | Found. Parent income limit not found. |
| **CGHS / ECHS / CAPF** | Central government employee, pensioner or ex-serviceman, and dependants | CGHS/ECHS/CAPF card, pension papers | **Not found.** Needs research. |
| **Employer group policy** | Employer provides one; parents often an optional add-on with a co-pay | Policy document or e-card | General only. Terms come from the document. |
| **Personal or senior-citizen policy, super top-up** | Terms: sum insured, room-rent cap, co-pay, deductible, period | Policy document | Mechanics reported; to verify against IRDAI. |
| **Maharashtra government employee scheme** | Not researched | | **Not researched** |
| **Others** (Railways RELHS, CM and PM relief funds, Rashtriya Arogya Nidhi, disease-specific schemes) | Not researched | | **Not researched** |

### What the first release should cover
Only rows we can ground: PM-JAY 70+, MJPJAY by ration-card type, ESIC (member and dependant), and policies read from the policy document. The rest appear as "other schemes may apply: ask the hospital's scheme desk", not as findings.

## 4. How the flow would work

1. **Add documents** for a member: photograph or pick a file for each, with a plain label of what each is for ("Papa's ration card", "Mummy's policy").
2. **Read** each document the way bills are read: the pages are processed and **not kept**; only a short list of facts is returned.
3. **Confirm**: the family sees the facts found ("Born 1950, Maharashtra", "Orange ration card", "Group policy, ₹5 lakh, 10% co-pay") and corrects them. Nothing is saved before that, as with the details printed on a bill.
4. **Schemes you may be able to use**: one card per scheme with a status and the reason. Statuses: *Likely*, *Possible, needs a check*, *Not indicated by these documents*, *Can't tell from documents* (with where to check). Each shows the rule, the document it came from, the source, and when the rule was verified (or that it hasn't been), as the plan screen already does.
5. **Which to use** for the next admission: the existing plan screen, fed from the confirmed findings.

Manual entry stays as a secondary path ("I don't have the paper"), because many families won't have every document to hand.

## 5. The Aadhaar question

Reading Aadhaar needs care and a legal review before it ships. From the search:

- Anyone who collects an Aadhaar number must get the holder's consent, use it only for the disclosed purpose, and never display it publicly.
- UIDAI's data-vault rules apply to entities that **store** Aadhaar numbers, including masked ones, in digital form. One practitioner note says storing only a scanned card, without the number as data, falls outside the vault rule; that is commentary, not the circular.
- Nothing found says how these rules treat a number read by OCR and then thrown away.

**Recommended handling, to confirm with counsel:** use Aadhaar only for what the scheme rules need, which is date of birth and state. Tell the reader not to transcribe the 12-digit number, and discard any 12-digit sequence on the server before returning. Keep neither the image nor the number. The 70+ rule needs age only, and the member's date of birth can be typed if the family would rather not share the card.

Also noted: the MJPJAY enrolment checklist asks for the **original** Aadhaar at the hospital desk. The app helps the family prepare for that; it does not replace it.

## 6. What this does to what is already built

| Built | Fate |
| --- | --- |
| `api/stack.py` and `data/rules` | Kept. It still decides which cover to use. It needs new rules for the eligibility step. |
| `covers` table | Kept, as the confirmed result of reading documents. Add where each came from (a document label, or "entered by hand") and when it was confirmed. |
| `POST /members/{id}/stack` | Kept. |
| Covers screen with "Add a cover" first | Reworked. "Add documents" becomes the primary action, "Add by hand" becomes secondary. |
| Plan screen | Kept, preceded by the new "Schemes you may be able to use" screen. |

New: a document reader (reusing `ocr.py` with new prompts and schemas), an eligibility engine (pure, tested, sourced rules like `stack.py`), the documents-to-facts schemas, and the screens.

## 7. Privacy and consent

New categories of personal data: identity details, family composition (ration card), scheme and policy membership. Before release:

- A consent step of its own (as for lab reports), naming each document type and what is kept.
- `site/privacy.html` updated for every new document type and for the discarding of images.
- Retention: facts kept until the member is deleted; documents never kept.
- No document number is stored: not Aadhaar, ration card, policy or ESIC.

## 8. Phases

0. **Research and verification** of the rows in section 3, from the primary sources, with an owner. Add CGHS/ECHS/CAPF.
1. **Eligibility engine and rules**, test-first, loading only sourced rules.
2. **Document reader** for policies first (the most useful, least sensitive), then ration card, then Aadhaar, then ESIC and CGHS cards.
3. **Screens**: documents, confirm, schemes, then the existing plan.
4. **Consent, privacy page, closed beta** behind the same flag.

## 9. Decisions needed

1. **Aadhaar:** are you comfortable with age and state only, number never read, pending legal review? Or should v1 skip Aadhaar and ask for date of birth?
2. **First release scope:** PM-JAY 70+, MJPJAY, ESIC and policies only, with everything else as "ask the desk"?
3. **Who verifies** the scheme rules, including the white-ration-card question and the ESIC dependant-parent limit?
4. **Order:** build policy reading first (it works with the 70+ case now) and add ration card and Aadhaar after the legal read?

## 10. Decisions taken and what is built (2026-12-12)

Decisions: no Aadhaar in v1 (date of birth and state are asked directly); first release is PM-JAY 70+, MJPJAY, ESIC and policies only; rules are prepared strictly and verified by the product owner later.

Built (API only, behind `ENABLE_STACK_OPTIMIZER`):

- `data/rules/eligibility-maharashtra.json`: nine rules, one fact each, worded as the sources word them. Every rule has `check_at` (where to verify it) and `reported_by` (the secondary pages it came from). None has `source` or `verified_on`.
- `api/eligibility.py`: pure `check_eligibility`. Findings are `likely`, `not_indicated`, `ask_desk` or `needs_info`, never "eligible". A white ration card is always `ask_desk`. A finding resting on an unverified rule has `verified: false`.
- `api/document_facts.py`, `api/document_prompt.py` and `read_document` on both OCR providers: a policy, a ration card or an ESIC card is read into a few facts. The reader is told never to output an identifying number, and any run of nine or more digits is removed from the reply regardless. Aadhaar is refused as a kind.
- `PUT/GET /members/{id}/facts` (state, ration card type, ESIC status), `POST /members/{id}/documents/read` (reads, saves nothing, keeps nothing), `GET /members/{id}/eligibility`.
- Migration `a7c2e94b1d05`: three nullable columns on `members`, and `covers.source` ("entered" or "document").

### How to verify the rules
For each rule in `eligibility-maharashtra.json`: open the places in `check_at`, confirm the `summary` says what the official text says, then set `source` to the official document (title or URL) and `verified_on` to the date. If the official text differs, fix `summary` first. Rules that are disputed (`MJPJAY-WHITE`, `MJPJAY-STATE`) should be rewritten to the official position. `tests/test_eligibility.py` fails if a rule has a `source` without a date or the reverse.

### Not done
- App screens for documents, confirm and schemes.
- The Claude reader for documents has been tested only on its parsing and with the stub. It has not been run against a real model or a real document.
- Consent step for documents, `site/privacy.html`, and the migration on Supabase.

## 11. App screens built

The flow in section 4 is built in `app/`, behind the same API flag. Renders of the real screens are in `docs/mockups/built/` (overview: `docs/mockups/built-overview.png`).

- **Member screen:** the banner is now "Find {name}'s schemes" and opens the hub.
- **Hub** (`members/[memberId]/schemes`): date of birth and state, then three optional documents (ration card, ESIC card, policy), then "See schemes that may apply". "Fill in by hand instead" opens `facts`; policies by hand still use the older covers screens.
- **Document** (`members/[memberId]/documents/[kind]`): take pages, have them read, confirm. Nothing is saved until "Yes, save this". A ration card or ESIC card saves as member facts (the whole set is sent back with the change); a policy saves as a cover with `source: document`.
- **Result** (`members/[memberId]/eligibility`): each scheme with a label, its reasons, and what they rest on. Missing facts show as next steps.
- **Design call 1:** a finding resting on an unchecked rule is labelled "May apply", never "Likely". "Likely" needs every rule behind it to have a source and a date. A finding with no rule behind it (for example "not an ESIC member") carries no notice.
- **Design call 2:** on the plan screen, every unchecked line is one card, with one heading, one chip and one "where to check". Checked lines keep their own cards.

Not built: a "this is a ration card" shortcut on the wrong-document message. The API returns the other document's printed title, not which kind it is, so the screen can only say what it looks like.
