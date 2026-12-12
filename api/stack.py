"""Which cover to use for an admission: the 70+ parent in Maharashtra.

This is a decision helper, not a ranking. Whether the scheme package or a
private policy is the one to use turns on how the patient is admitted: a
general ward at an empanelled hospital is paid by the scheme package, a private
room is not. The family knows that; the rules do not, so the plan asks.

Like `references.py`, it only states what has a source. A rule with no `source`
and `verified_on` is *unconfirmed*, and a step that rests on one becomes "ask
the desk" instead of an instruction. Nothing in `data/rules` is verified yet,
so until it is, every plan says so. This module does no I/O beyond loading
the rules file and writes no copy: a step is an i18n key and its parameters,
because the family reads it in English, Hindi or Marathi.

Phase 1 scope: age 70 or over, Maharashtra. Anything else is out of scope and
says so rather than guessing.
"""

import json
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Literal

AdmissionType = Literal["planned", "emergency"]
CoverKind = Literal["pmjay_70plus", "govt_employee", "group_policy", "personal_policy", "super_topup"]
Mode = Literal["out_of_scope", "emergency", "ask_room_preference", "scheme_package", "private_policy"]

ASK_DESK = "stack.ask_desk"
MIN_AGE = 70
STATE = "MH"
_PRIVATE = ("group_policy", "personal_policy")


@dataclass(frozen=True)
class Cover:
    kind: CoverKind
    # What the family knows about a private policy. None is "not answered".
    room_rent_capped: bool | None = None
    deductible: Decimal | None = None
    copay_percent: Decimal | None = None


@dataclass(frozen=True)
class StackFacts:
    age: int
    state: str
    admission_type: AdmissionType
    # "Do you want a private room?" None until the family answers.
    wants_private_room: bool | None = None
    covers: tuple[Cover, ...] = ()


@dataclass(frozen=True)
class Rule:
    id: str
    summary: str
    source: tuple[str, ...]
    verified_on: date | None
    check_at: tuple[str, ...]

    @property
    def verified(self) -> bool:
        return self.verified_on is not None and bool(self.source)


class RuleBook:
    def __init__(self, rules: tuple[Rule, ...], *, allow_unverified: bool = False) -> None:
        self._rules = {rule.id: rule for rule in rules}
        self._allow_unverified = allow_unverified
        if len(self._rules) != len(rules):
            raise ValueError("Two rules share an id.")

    def __contains__(self, rule_id: str) -> bool:
        return rule_id in self._rules

    def get(self, rule_id: str) -> Rule:
        return self._rules[rule_id]

    def confirmed(self, rule_id: str) -> bool:
        return self._allow_unverified or self._rules[rule_id].verified


def load_rules(path: Path, *, allow_unverified: bool = False) -> RuleBook:
    data = json.loads(path.read_text(encoding="utf-8"))
    rules = tuple(
        Rule(
            id=entry["id"],
            summary=entry["summary"],
            source=tuple(entry.get("source", [])),
            verified_on=date.fromisoformat(entry["verified_on"]) if entry.get("verified_on") else None,
            check_at=tuple(entry.get("check_at", [])),
        )
        for entry in data["rules"]
    )
    return RuleBook(rules, allow_unverified=allow_unverified)


@dataclass(frozen=True)
class Step:
    """One line of the plan. `key` is an i18n key; `params` are plain strings."""

    key: str
    rule_id: str | None
    confirmed: bool
    params: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class StackPlan:
    mode: Mode
    steps: tuple[Step, ...]
    # Answers still needed to sharpen the plan, as i18n keys.
    questions: tuple[str, ...] = ()


def _step(rules: RuleBook, key: str, rule_id: str | None, **params: str) -> Step:
    """A step resting on an unconfirmed rule becomes "ask the desk" about that topic."""
    if rule_id is None or rules.confirmed(rule_id):
        return Step(key, rule_id, True, params)
    return Step(ASK_DESK, rule_id, False, {"about": key, **params})


def plan_stack(facts: StackFacts, rules: RuleBook) -> StackPlan:
    if facts.age < MIN_AGE or facts.state != STATE:
        return StackPlan("out_of_scope", (_step(rules, "stack.out_of_scope", None),))

    exclusive = _step(rules, "stack.one_payer_per_admission", "MUTUALLY-EXCLUSIVE")

    if facts.admission_type == "emergency":
        # Never delay an admission to compare covers.
        return StackPlan(
            "emergency",
            (
                _step(rules, "stack.stabilise_first", "EMERGENCY-STABILISE"),
                _step(rules, "stack.check_empanelment", "EMPANELMENT-CHECK"),
                exclusive,
            ),
        )

    steps: list[Step] = []
    if any(c.kind == "govt_employee" for c in facts.covers):
        steps.append(_step(rules, "stack.choose_govt_or_pmjay", "PMJAY70-CGHS"))

    private = [c for c in facts.covers if c.kind in _PRIVATE]
    has_card = any(c.kind == "pmjay_70plus" for c in facts.covers)

    if facts.wants_private_room is None:
        return StackPlan("ask_room_preference", (*steps, exclusive), ("stack.q.private_room",))

    if facts.wants_private_room:
        return _private_room_plan(facts, rules, steps, private, exclusive)

    # General ward: the scheme package is the one that applies.
    if has_card or not private:
        steps.append(
            _step(rules, "stack.use_70plus_card" if has_card else "stack.get_70plus_card", "PMJAY70-ELIG")
        )
        steps += [
            _step(rules, "stack.check_empanelment", "EMPANELMENT-CHECK"),
            _step(rules, "stack.get_preauth", "PLANNED-PREAUTH"),
            _step(rules, "stack.no_balance_bill", "PKG-NO-BALANCE-BILL"),
            _step(rules, "stack.topup_with_state_cover", "MH-70PLUS-TOPUP"),
        ]
        for cover in private:
            if cover.copay_percent is not None:
                steps.append(_step(rules, "stack.copay_note", None, percent=str(cover.copay_percent)))
        return StackPlan("scheme_package", (*steps, exclusive))

    # Only private cover held, general ward: the policy is the one to use.
    steps += _private_policy_steps(rules, facts.covers)
    return StackPlan("private_policy", (*steps, exclusive))


def _private_room_plan(
    facts: StackFacts, rules: RuleBook, steps: list[Step], private: list[Cover], exclusive: Step
) -> StackPlan:
    steps.append(_step(rules, "stack.private_room_leaves_package", "PKG-GENERAL-WARD"))
    questions: list[str] = []
    if not private:
        steps.append(_step(rules, "stack.no_cover_for_private_room", None))
        return StackPlan("private_policy", (*steps, exclusive))
    steps += _private_policy_steps(rules, facts.covers)
    if any(c.kind in _PRIVATE and c.room_rent_capped is None for c in facts.covers):
        questions.append("stack.q.room_rent_cap")
    if any(c.kind == "super_topup" and c.deductible is None for c in facts.covers):
        questions.append("stack.q.deductible")
    return StackPlan("private_policy", (*steps, exclusive), tuple(questions))


def _private_policy_steps(rules: RuleBook, covers: tuple[Cover, ...]) -> list[Step]:
    steps: list[Step] = [_step(rules, "stack.use_private_policy", None)]
    for cover in covers:
        if cover.kind in _PRIVATE and cover.room_rent_capped:
            steps.append(_step(rules, "stack.room_rent_proportionate", "ROOM-RENT-PROPORTIONATE"))
        if cover.kind == "super_topup" and cover.deductible is not None:
            steps.append(
                _step(
                    rules,
                    "stack.supertopup_deductible",
                    "SUPERTOPUP-DEDUCTIBLE",
                    deductible=str(cover.deductible),
                )
            )
    return steps
