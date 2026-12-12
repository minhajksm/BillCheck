"""Which schemes the documents point to.

The shipped rules are loaded unverified for the finding tests, since none is
verified yet. The gating tests check the opposite: that a finding resting on an
unverified rule says so.
"""

import json
from pathlib import Path

import pytest

from eligibility import EligibilityFacts, check_eligibility
from stack import Cover, load_rules

RULES_FILE = Path(__file__).resolve().parents[2] / "data/rules/eligibility-maharashtra.json"
LOOSE = load_rules(RULES_FILE, allow_unverified=True)
STRICT = load_rules(RULES_FILE)


def find(facts: EligibilityFacts, scheme: str, rules=LOOSE):
    return next(f for f in check_eligibility(facts, rules).findings if f.scheme == scheme)


def facts(**kw) -> EligibilityFacts:
    return EligibilityFacts(**{"age": 72, "state": "MH", "ration_card": "orange", "esic": "none", **kw})


# --- PM-JAY 70+ --------------------------------------------------------------


@pytest.mark.parametrize(
    ("age", "status"), [(70, "likely"), (84, "likely"), (69, "not_indicated"), (None, "needs_info")]
)
def test_pmjay_70plus_turns_on_age_alone(age, status):
    assert find(facts(age=age), "pmjay_70plus").status == status


def test_another_cover_is_noted_as_not_disqualifying():
    with_policy = find(facts(covers=(Cover("group_policy"),)), "pmjay_70plus")
    with_esic = find(facts(esic="insured_person"), "pmjay_70plus")
    plain = find(facts(), "pmjay_70plus")
    assert any(r.rule_id == "PMJAY70-OTHER-COVER" for r in with_policy.reasons)
    assert any(r.rule_id == "PMJAY70-OTHER-COVER" for r in with_esic.reasons)
    assert not any(r.rule_id == "PMJAY70-OTHER-COVER" for r in plain.reasons)


# --- MJPJAY ------------------------------------------------------------------


@pytest.mark.parametrize("card", ["yellow", "orange", "antyodaya", "annapurna"])
def test_listed_ration_cards_are_likely(card):
    finding = find(facts(ration_card=card), "mjpjay")
    assert finding.status == "likely"
    assert finding.reasons[0].params == {"card": card}


def test_a_white_card_is_never_called_eligible_or_not():
    """The sources disagree, so the answer is to ask."""
    assert find(facts(ration_card="white"), "mjpjay").status == "ask_desk"


@pytest.mark.parametrize("card", ["other", "none"])
def test_a_card_the_rules_do_not_name_is_asked_about(card):
    assert find(facts(ration_card=card), "mjpjay").status == "ask_desk"


def test_mjpjay_needs_the_state_and_the_card():
    assert find(facts(state=None), "mjpjay").status == "needs_info"
    assert find(facts(ration_card=None), "mjpjay").status == "needs_info"
    assert find(facts(state="KA", ration_card="orange"), "mjpjay").status == "not_indicated"


# --- ESIC --------------------------------------------------------------------


def test_esic_member_is_likely_and_a_dependant_is_asked_about():
    assert find(facts(esic="insured_person"), "esic").status == "likely"
    assert find(facts(esic="dependant"), "esic").status == "ask_desk"
    assert find(facts(esic="none"), "esic").status == "not_indicated"
    assert find(facts(esic=None), "esic").status == "needs_info"


# --- what is still to ask ----------------------------------------------------


def test_missing_facts_become_questions():
    result = check_eligibility(EligibilityFacts(), LOOSE)
    assert result.questions == (
        "eligibility.question.date_of_birth",
        "eligibility.question.state",
        "eligibility.question.ration_card",
        "eligibility.question.esic",
    )
    assert check_eligibility(facts(), LOOSE).questions == ()


def test_a_policy_the_family_holds_is_carried_through():
    cover = Cover("group_policy", room_rent_capped=True)
    assert check_eligibility(facts(covers=(cover,)), LOOSE).held == (cover,)


# --- nothing unverified reads as verified ------------------------------------


def test_with_the_shipped_rules_every_finding_says_it_is_unverified():
    result = check_eligibility(facts(esic="insured_person"), STRICT)
    ruled = [f for f in result.findings if any(r.rule_id for r in f.reasons)]
    assert ruled and all(not f.verified for f in ruled)


def test_a_finding_with_no_rule_behind_it_is_not_marked_unverified():
    assert find(facts(age=None), "pmjay_70plus", STRICT).verified is True


# --- the shipped rule file ---------------------------------------------------


def test_every_rule_the_engine_uses_exists():
    for rule_id in (
        "PMJAY70-ELIG",
        "PMJAY70-OTHER-COVER",
        "MJPJAY-STATE",
        "MJPJAY-CARDS",
        "MJPJAY-WHITE",
        "MJPJAY-DESK",
        "ESIC-WAGE",
        "ESIC-FAMILY",
        "ESIC-PMJAY-ACCESS",
    ):
        assert rule_id in LOOSE


def test_no_rule_claims_to_be_verified_without_a_source_and_a_date():
    for entry in json.loads(RULES_FILE.read_text())["rules"]:
        assert bool(entry.get("source")) == bool(entry.get("verified_on")), entry["id"]
        assert entry.get("check_at"), f"{entry['id']}: say where to check it"
        assert entry.get("reported_by"), f"{entry['id']}: say where it was found"
