"""Which schemes a person may be able to use, from what their documents say.

The first release knows three schemes: PM-JAY for people aged 70 or over,
Maharashtra's MJPJAY, and ESIC. Policies the family holds are carried through
as covers, since they are what the plan for an admission works with.

What this will not do is say "eligible". Whether a family is on PM-JAY's
beneficiary list, or whether a white ration card qualifies, is not something a
document settles, and some of the rules here are reported inconsistently. So a
finding is one of four things:

- `likely`: the documents meet a stated rule;
- `not_indicated`: they don't, as far as these documents show;
- `ask_desk`: the rule is disputed, or has conditions a document cannot show;
- `needs_info`: a fact is missing.

Each finding carries the rules behind it. A rule with no `source` and
`verified_on` is unverified, as in `stack.py`, and a finding resting on one is
marked `verified=False` so the app says so. Nothing in `data/rules` is
verified yet.

Pure: no I/O beyond loading the rules file, and no copy. Reasons are i18n keys.
"""

from dataclasses import dataclass, field
from typing import Literal

from stack import Cover, RuleBook

Scheme = Literal["pmjay_70plus", "mjpjay", "esic"]
Status = Literal["likely", "not_indicated", "needs_info", "ask_desk"]
RationCard = Literal["antyodaya", "annapurna", "yellow", "orange", "white", "other", "none"]
EsicStatus = Literal["insured_person", "dependant", "none"]

MIN_AGE = 70
STATE = "MH"
# The ration cards MJPJAY is reported to cover.
LISTED_CARDS: frozenset[str] = frozenset({"antyodaya", "annapurna", "yellow", "orange"})

K = "eligibility.reason."


@dataclass(frozen=True)
class EligibilityFacts:
    age: int | None = None
    state: str | None = None
    ration_card: RationCard | None = None
    esic: EsicStatus | None = None
    covers: tuple[Cover, ...] = ()


@dataclass(frozen=True)
class Reason:
    key: str
    rule_id: str | None
    confirmed: bool
    params: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class Finding:
    scheme: Scheme
    status: Status
    reasons: tuple[Reason, ...]

    @property
    def verified(self) -> bool:
        """Every rule behind the finding has been checked against an official source."""
        return all(r.confirmed for r in self.reasons)


@dataclass(frozen=True)
class Eligibility:
    findings: tuple[Finding, ...]
    # Policies and the like, as found in documents or entered by hand.
    held: tuple[Cover, ...]
    # Facts still missing, as i18n keys.
    questions: tuple[str, ...]


def _reason(rules: RuleBook, key: str, rule_id: str | None, **params: str) -> Reason:
    return Reason(K + key, rule_id, rule_id is None or rules.confirmed(rule_id), params)


def _pmjay_70plus(facts: EligibilityFacts, rules: RuleBook) -> Finding:
    if facts.age is None:
        return Finding("pmjay_70plus", "needs_info", (_reason(rules, "age_needed", None),))
    if facts.age < MIN_AGE:
        return Finding("pmjay_70plus", "not_indicated", (_reason(rules, "under_70", "PMJAY70-ELIG"),))
    reasons = [_reason(rules, "age_70_or_over", "PMJAY70-ELIG")]
    private = any(c.kind in ("group_policy", "personal_policy", "super_topup") for c in facts.covers)
    if private or facts.esic in ("insured_person", "dependant"):
        reasons.append(_reason(rules, "other_cover_does_not_disqualify", "PMJAY70-OTHER-COVER"))
    return Finding("pmjay_70plus", "likely", tuple(reasons))


def _mjpjay(facts: EligibilityFacts, rules: RuleBook) -> Finding:
    if facts.state is None:
        return Finding("mjpjay", "needs_info", (_reason(rules, "state_needed", None),))
    if facts.state != STATE:
        return Finding("mjpjay", "not_indicated", (_reason(rules, "maharashtra_only", "MJPJAY-STATE"),))
    card = facts.ration_card
    if card is None:
        return Finding("mjpjay", "needs_info", (_reason(rules, "ration_card_needed", None),))
    if card in LISTED_CARDS:
        return Finding(
            "mjpjay",
            "likely",
            (
                _reason(rules, "card_type_listed", "MJPJAY-CARDS", card=card),
                _reason(rules, "desk_checks_documents", "MJPJAY-DESK"),
            ),
        )
    if card == "white":
        return Finding("mjpjay", "ask_desk", (_reason(rules, "white_card_disputed", "MJPJAY-WHITE"),))
    # Another kind of card, or none: not something the reported rules speak to.
    return Finding("mjpjay", "ask_desk", (_reason(rules, "card_not_listed", "MJPJAY-CARDS", card=card),))


def _esic(facts: EligibilityFacts, rules: RuleBook) -> Finding:
    if facts.esic is None:
        return Finding("esic", "needs_info", (_reason(rules, "esic_needed", None),))
    if facts.esic == "none":
        return Finding("esic", "not_indicated", (_reason(rules, "not_an_esic_member", None),))
    if facts.esic == "insured_person":
        return Finding(
            "esic",
            "likely",
            (
                _reason(rules, "esic_insured_person", "ESIC-WAGE"),
                _reason(rules, "esic_pmjay_hospital_access", "ESIC-PMJAY-ACCESS"),
            ),
        )
    # A dependant: parents come with an income condition no document shows.
    return Finding("esic", "ask_desk", (_reason(rules, "esic_dependant_conditions", "ESIC-FAMILY"),))


def check_eligibility(facts: EligibilityFacts, rules: RuleBook) -> Eligibility:
    findings = (_pmjay_70plus(facts, rules), _mjpjay(facts, rules), _esic(facts, rules))
    questions = []
    if facts.age is None:
        questions.append("eligibility.question.date_of_birth")
    if facts.state is None:
        questions.append("eligibility.question.state")
    if facts.state in (None, STATE) and facts.ration_card is None:
        questions.append("eligibility.question.ration_card")
    if facts.esic is None:
        questions.append("eligibility.question.esic")
    return Eligibility(findings, facts.covers, tuple(questions))
