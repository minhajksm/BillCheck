"""Covers a member holds, and the plan for an admission.

The routes sit behind ENABLE_STACK_OPTIMIZER, which is off by default: the
first test is that, off, they are not there.
"""

from collections.abc import Iterator
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from covers import get_rules
from main import app
from settings import get_settings
from stack import load_rules
from tables import Cover, Member
from tests.conftest import FakeSms, sign_up
from tests.test_cases_and_bills import follow, headers_for, new_member

RULES_FILE = Path(__file__).resolve().parents[2] / "data/rules/stack-70plus-maharashtra.json"
STRANGER = "+919123456782"


@pytest.fixture
def enabled(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(get_settings(), "enable_stack_optimizer", True)
    yield


@pytest.fixture
def unverified_rules() -> Iterator[None]:
    app.dependency_overrides[get_rules] = lambda: load_rules(RULES_FILE, allow_unverified=True)
    yield


def papa(client: TestClient, headers: dict, born: str | None = "1950-05-01") -> str:
    member = new_member(client, headers)
    if born:
        assert client.patch(
            f"/members/{member['id']}", json={"date_of_birth": born}, headers=headers
        ).is_success
    return member["id"]


def add(client: TestClient, headers: dict, member_id: str, **body) -> dict:
    response = client.post(f"/members/{member_id}/covers", json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


# --- off by default ----------------------------------------------------------


def test_the_routes_do_not_exist_until_switched_on(client: TestClient, auth_headers: dict):
    member_id = new_member(client, auth_headers)["id"]
    for method, path in (("get", "covers"), ("post", "covers"), ("post", "stack")):
        response = client.request(method, f"/members/{member_id}/{path}", json={}, headers=auth_headers)
        assert response.status_code == 404
        assert response.json()["detail"]["code"] == "not_available"


# --- covers ------------------------------------------------------------------


def test_add_list_and_delete_a_cover(client: TestClient, auth_headers: dict, enabled):
    member_id = papa(client, auth_headers)
    cover = add(
        client,
        auth_headers,
        member_id,
        kind="group_policy",
        provider="Acme",
        room_rent_capped=True,
        copay_percent="10",
    )
    assert Decimal(cover["copay_percent"]) == 10

    listed = client.get(f"/members/{member_id}/covers", headers=auth_headers).json()
    assert [c["id"] for c in listed] == [cover["id"]]

    assert (
        client.delete(f"/members/{member_id}/covers/{cover['id']}", headers=auth_headers).status_code == 204
    )
    assert client.get(f"/members/{member_id}/covers", headers=auth_headers).json() == []
    missing = client.delete(f"/members/{member_id}/covers/{cover['id']}", headers=auth_headers)
    assert missing.status_code == 404 and missing.json()["detail"]["code"] == "cover_not_found"


@pytest.mark.parametrize(
    "body",
    [
        {"kind": "gold_card"},
        {"kind": "super_topup", "deductible": "-1"},
        {"kind": "group_policy", "copay_percent": "101"},
    ],
)
def test_nonsense_is_refused(client: TestClient, auth_headers: dict, enabled, body):
    member_id = papa(client, auth_headers)
    assert client.post(f"/members/{member_id}/covers", json=body, headers=auth_headers).status_code == 422


def test_a_stranger_cannot_see_or_touch_anyone_elses_covers(
    client: TestClient, auth_headers: dict, sms: FakeSms, enabled
):
    member_id = papa(client, auth_headers)
    cover = add(client, auth_headers, member_id, kind="personal_policy")
    stranger = headers_for(sign_up(client, sms, phone=STRANGER, name="Stranger"))

    assert client.get(f"/members/{member_id}/covers", headers=stranger).status_code == 404
    assert (
        client.post(
            f"/members/{member_id}/covers", json={"kind": "super_topup"}, headers=stranger
        ).status_code
        == 404
    )
    assert client.delete(f"/members/{member_id}/covers/{cover['id']}", headers=stranger).status_code == 404
    assert (
        client.post(
            f"/members/{member_id}/stack", json={"admission_type": "planned"}, headers=stranger
        ).status_code
        == 404
    )


def test_a_follower_shares_the_covers(client: TestClient, auth_headers: dict, sms: FakeSms, enabled):
    member_id = papa(client, auth_headers)
    add(client, auth_headers, member_id, kind="pmjay_70plus")
    other = headers_for(sign_up(client, sms, phone=STRANGER, name="Sister"))
    follow(client, auth_headers, member_id, other)

    assert len(client.get(f"/members/{member_id}/covers", headers=other).json()) == 1


def test_deleting_the_member_deletes_their_covers(
    client: TestClient, auth_headers: dict, db: Session, enabled
):
    member_id = papa(client, auth_headers)
    add(client, auth_headers, member_id, kind="pmjay_70plus")
    assert client.delete(f"/members/{member_id}", headers=auth_headers).status_code == 204

    assert db.scalar(select(func.count()).select_from(Cover)) == 0
    assert db.scalar(select(func.count()).select_from(Member)) == 0


# --- the plan ----------------------------------------------------------------


def plan(client: TestClient, headers: dict, member_id: str, **body) -> dict:
    body.setdefault("admission_type", "planned")
    response = client.post(f"/members/{member_id}/stack", json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_the_plan_needs_the_age(client: TestClient, auth_headers: dict, enabled):
    member_id = papa(client, auth_headers, born=None)
    response = client.post(
        f"/members/{member_id}/stack", json={"admission_type": "planned"}, headers=auth_headers
    )
    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "member_age_needed"


def test_the_plan_is_built_from_the_members_covers(
    client: TestClient, auth_headers: dict, enabled, unverified_rules
):
    member_id = papa(client, auth_headers)
    add(client, auth_headers, member_id, kind="pmjay_70plus")
    add(client, auth_headers, member_id, kind="group_policy", room_rent_capped=True)

    ward = plan(client, auth_headers, member_id, wants_private_room=False)
    assert ward["mode"] == "scheme_package"
    assert ward["steps"][0]["key"] == "stack.use_70plus_card"

    room = plan(client, auth_headers, member_id, wants_private_room=True)
    assert room["mode"] == "private_policy"
    assert "stack.room_rent_proportionate" in [s["key"] for s in room["steps"]]

    asked = plan(client, auth_headers, member_id)
    assert asked["mode"] == "ask_room_preference" and asked["questions"] == ["stack.q.private_room"]


def test_with_the_shipped_rules_every_rule_step_says_ask_the_desk(
    client: TestClient, auth_headers: dict, enabled
):
    """None of the shipped rules is verified, so none reads as an instruction."""
    member_id = papa(client, auth_headers)
    add(client, auth_headers, member_id, kind="pmjay_70plus")

    result = plan(client, auth_headers, member_id, wants_private_room=False)

    ruled = [s for s in result["steps"] if s["rule_id"]]
    assert ruled and all(s["key"] == "stack.ask_desk" and not s["confirmed"] for s in ruled)
    assert all(s["verified_on"] is None and s["source"] == [] and s["check_at"] for s in ruled)


def test_another_state_or_a_younger_member_is_out_of_scope(
    client: TestClient, auth_headers: dict, enabled, unverified_rules
):
    member_id = papa(client, auth_headers)
    assert plan(client, auth_headers, member_id, state="ka")["mode"] == "out_of_scope"
    young = papa(client, auth_headers, born="1990-01-01")
    assert plan(client, auth_headers, young)["mode"] == "out_of_scope"


def test_health_says_whether_the_helper_is_on(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    assert client.get("/health").json()["stack_optimizer"] is False
    monkeypatch.setattr(get_settings(), "enable_stack_optimizer", True)
    assert client.get("/health").json()["stack_optimizer"] is True
