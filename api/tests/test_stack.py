"""The cover decision helper: 70+ parent, Maharashtra.

Rules are loaded unverified for the plan tests, since none in `data/rules` is
verified yet. The gating tests check the opposite: that unverified rules never
read as instructions.
"""

from decimal import Decimal
from pathlib import Path

import pytest

from stack import ASK_DESK, Cover, StackFacts, load_rules, plan_stack

RULES_FILE = Path(__file__).resolve().parents[2] / "data/rules/stack-70plus-maharashtra.json"
RULES = load_rules(RULES_FILE, allow_unverified=True)
STRICT = load_rules(RULES_FILE)

CARD = Cover("pmjay_70plus")
GROUP = Cover("group_policy", room_rent_capped=True, copay_percent=Decimal("10"))


def facts(**kw) -> StackFacts:
    base = {"age": 72, "state": "MH", "admission_type": "planned"}
    return StackFacts(**{**base, **kw})


def keys(plan) -> list[str]:
    return [s.key for s in plan.steps]


# --- scope -------------------------------------------------------------------


@pytest.mark.parametrize("kw", [{"age": 69}, {"state": "KA"}])
def test_outside_phase_one_says_so(kw):
    plan = plan_stack(facts(**kw), RULES)
    assert plan.mode == "out_of_scope"
    assert keys(plan) == ["stack.out_of_scope"]


# --- emergency ---------------------------------------------------------------


def test_emergency_never_delays_admission_to_compare_covers():
    plan = plan_stack(facts(admission_type="emergency", covers=(CARD, GROUP)), RULES)
    assert plan.mode == "emergency"
    assert keys(plan)[0] == "stack.stabilise_first"
    assert "stack.use_private_policy" not in keys(plan)


# --- planned: how the patient is admitted decides ---------------------------


def test_room_preference_is_asked_not_assumed():
    plan = plan_stack(facts(covers=(CARD, GROUP)), RULES)
    assert plan.mode == "ask_room_preference"
    assert plan.questions == ("stack.q.private_room",)


def test_general_ward_with_card_uses_the_scheme_package():
    plan = plan_stack(facts(wants_private_room=False, covers=(CARD, GROUP)), RULES)
    assert plan.mode == "scheme_package"
    assert keys(plan)[0] == "stack.use_70plus_card"
    assert "stack.check_empanelment" in keys(plan)
    assert "stack.get_preauth" in keys(plan)
    copay = next(s for s in plan.steps if s.key == "stack.copay_note")
    assert copay.params == {"percent": "10"}


def test_general_ward_without_a_card_says_to_get_one():
    plan = plan_stack(facts(wants_private_room=False), RULES)
    assert plan.mode == "scheme_package"
    assert keys(plan)[0] == "stack.get_70plus_card"


def test_private_room_uses_the_private_policy_and_warns_on_a_room_rent_cap():
    plan = plan_stack(facts(wants_private_room=True, covers=(CARD, GROUP)), RULES)
    assert plan.mode == "private_policy"
    assert "stack.private_room_leaves_package" in keys(plan)
    assert "stack.use_private_policy" in keys(plan)
    assert "stack.room_rent_proportionate" in keys(plan)


def test_private_room_with_no_private_cover_says_nothing_covers_it():
    plan = plan_stack(facts(wants_private_room=True, covers=(CARD,)), RULES)
    assert "stack.no_cover_for_private_room" in keys(plan)


def test_super_topup_deductible_is_shown_and_missing_inputs_asked():
    topup = Cover("super_topup", deductible=Decimal("500000"))
    plan = plan_stack(facts(wants_private_room=True, covers=(Cover("personal_policy"), topup)), RULES)
    step = next(s for s in plan.steps if s.key == "stack.supertopup_deductible")
    assert step.params == {"deductible": "500000"}
    assert plan.questions == ("stack.q.room_rent_cap",)

    blank = plan_stack(facts(wants_private_room=True, covers=(GROUP, Cover("super_topup"))), RULES)
    assert blank.questions == ("stack.q.deductible",)


def test_government_employee_cover_asks_to_choose_one_first():
    plan = plan_stack(facts(wants_private_room=False, covers=(Cover("govt_employee"), CARD)), RULES)
    assert keys(plan)[0] == "stack.choose_govt_or_pmjay"


@pytest.mark.parametrize("room", [None, False, True])
@pytest.mark.parametrize("admission", ["planned", "emergency"])
def test_every_plan_treats_the_payers_as_exclusive(room, admission):
    plan = plan_stack(facts(admission_type=admission, wants_private_room=room, covers=(CARD, GROUP)), RULES)
    assert "stack.one_payer_per_admission" in keys(plan)


# --- unverified rules never read as instructions -----------------------------


def test_unverified_rules_become_ask_the_desk():
    plan = plan_stack(facts(wants_private_room=False, covers=(CARD,)), STRICT)
    asked = [s for s in plan.steps if s.key == ASK_DESK]
    assert asked and all(not s.confirmed for s in asked)
    assert {s.params["about"] for s in asked} >= {"stack.use_70plus_card", "stack.get_preauth"}
    # The 70+ top-up stacking is the open one: always asked, never stated.
    assert any(s.rule_id == "MH-70PLUS-TOPUP" and s.key == ASK_DESK for s in plan.steps)


def test_a_step_with_no_rule_behind_it_is_not_blocked():
    plan = plan_stack(facts(wants_private_room=True, covers=(CARD,)), STRICT)
    assert any(s.key == "stack.no_cover_for_private_room" and s.confirmed for s in plan.steps)


# --- the shipped rule file ---------------------------------------------------


def test_every_shipped_rule_used_by_the_engine_exists():
    for rule_id in (
        "PMJAY70-ELIG",
        "PMJAY70-CGHS",
        "MUTUALLY-EXCLUSIVE",
        "PKG-NO-BALANCE-BILL",
        "PKG-GENERAL-WARD",
        "MH-70PLUS-TOPUP",
        "EMPANELMENT-CHECK",
        "PLANNED-PREAUTH",
        "EMERGENCY-STABILISE",
        "ROOM-RENT-PROPORTIONATE",
        "SUPERTOPUP-DEDUCTIBLE",
    ):
        assert rule_id in RULES


def test_no_rule_claims_to_be_verified_without_a_source_and_a_date():
    import json

    for entry in json.loads(RULES_FILE.read_text())["rules"]:
        has_source, has_date = bool(entry.get("source")), bool(entry.get("verified_on"))
        assert has_source == has_date, f"{entry['id']}: source and verified_on go together"
        assert entry.get("check_at"), f"{entry['id']}: say where to check it"
