"""Facts, reading a document, and the eligibility check, behind the flag."""

import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from discovery import get_eligibility_rules
from main import app
from ocr import OcrError, WrongDocument, get_ocr_provider
from settings import get_settings
from stack import load_rules
from tables import Member
from tests.conftest import FakeSms, sign_up
from tests.test_cases_and_bills import headers_for, new_member, page

RULES_FILE = Path(__file__).resolve().parents[2] / "data/rules/eligibility-maharashtra.json"


@pytest.fixture
def enabled(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(get_settings(), "enable_stack_optimizer", True)
    yield


@pytest.fixture
def unverified() -> Iterator[None]:
    app.dependency_overrides[get_eligibility_rules] = lambda: load_rules(RULES_FILE, allow_unverified=True)
    yield


def papa(client: TestClient, headers: dict, born: str | None = "1950-05-01") -> str:
    member = new_member(client, headers)
    if born:
        client.patch(f"/members/{member['id']}", json={"date_of_birth": born}, headers=headers)
    return member["id"]


# --- off by default ----------------------------------------------------------


def test_nothing_exists_until_switched_on(client: TestClient, auth_headers: dict):
    member_id = new_member(client, auth_headers)["id"]
    for method, path in (
        ("get", "facts"),
        ("put", "facts"),
        ("get", "eligibility"),
        ("post", "documents/read"),
    ):
        response = client.request(method, f"/members/{member_id}/{path}", json={}, headers=auth_headers)
        assert response.status_code == 404, path


# --- facts -------------------------------------------------------------------


def test_facts_are_saved_whole_and_a_null_clears(client: TestClient, auth_headers: dict, enabled):
    member_id = papa(client, auth_headers)
    saved = client.put(
        f"/members/{member_id}/facts",
        json={"state": "mh", "ration_card_type": "orange", "esic_status": "none"},
        headers=auth_headers,
    ).json()
    assert saved["state"] == "MH" and saved["ration_card_type"] == "orange" and saved["age"] is not None

    cleared = client.put(f"/members/{member_id}/facts", json={"state": "MH"}, headers=auth_headers).json()
    assert cleared["ration_card_type"] is None and cleared["esic_status"] is None


@pytest.mark.parametrize(
    "body", [{"state": "Maharashtra"}, {"ration_card_type": "pink"}, {"esic_status": "maybe"}]
)
def test_nonsense_facts_are_refused(client: TestClient, auth_headers: dict, enabled, body):
    member_id = papa(client, auth_headers)
    assert client.put(f"/members/{member_id}/facts", json=body, headers=auth_headers).status_code == 422


def test_a_stranger_cannot_read_or_change_facts(
    client: TestClient, auth_headers: dict, sms: FakeSms, enabled
):
    member_id = papa(client, auth_headers)
    stranger = headers_for(sign_up(client, sms, phone="+919123456782", name="Stranger"))
    assert client.get(f"/members/{member_id}/facts", headers=stranger).status_code == 404
    assert client.put(f"/members/{member_id}/facts", json={}, headers=stranger).status_code == 404
    assert client.get(f"/members/{member_id}/eligibility", headers=stranger).status_code == 404


# --- the check ---------------------------------------------------------------


def test_the_check_uses_the_members_facts_and_covers(
    client: TestClient, auth_headers: dict, enabled, unverified
):
    member_id = papa(client, auth_headers)
    client.put(
        f"/members/{member_id}/facts",
        json={"state": "MH", "ration_card_type": "white", "esic_status": "insured_person"},
        headers=auth_headers,
    )
    client.post(
        f"/members/{member_id}/covers",
        json={"kind": "group_policy", "source": "document"},
        headers=auth_headers,
    )

    result = client.get(f"/members/{member_id}/eligibility", headers=auth_headers).json()

    by_scheme = {f["scheme"]: f for f in result["findings"]}
    assert by_scheme["pmjay_70plus"]["status"] == "likely"
    assert by_scheme["mjpjay"]["status"] == "ask_desk"  # a white card is never called eligible or not
    assert by_scheme["esic"]["status"] == "likely"
    assert [h["source"] for h in result["held"]] == ["document"]
    assert result["questions"] == []
    assert result["other_schemes_note"] == "eligibility.reason.other_schemes"


def test_with_nothing_known_it_asks(client: TestClient, auth_headers: dict, enabled, unverified):
    member_id = papa(client, auth_headers, born=None)
    result = client.get(f"/members/{member_id}/eligibility", headers=auth_headers).json()
    assert result["questions"][0] == "eligibility.question.date_of_birth"
    assert {f["status"] for f in result["findings"]} == {"needs_info"}


def test_with_the_shipped_rules_nothing_reads_as_verified(client: TestClient, auth_headers: dict, enabled):
    member_id = papa(client, auth_headers)
    client.put(
        f"/members/{member_id}/facts",
        json={"state": "MH", "ration_card_type": "orange"},
        headers=auth_headers,
    )

    result = client.get(f"/members/{member_id}/eligibility", headers=auth_headers).json()

    ruled = [f for f in result["findings"] if any(r["rule_id"] for r in f["reasons"])]
    assert ruled and all(f["verified"] is False for f in ruled)
    assert all(r["verified_on"] is None and r["source"] == [] for f in ruled for r in f["reasons"])
    assert all(r["check_at"] for f in ruled for r in f["reasons"] if r["rule_id"])


# --- reading a document ------------------------------------------------------


def read(client: TestClient, headers: dict, member_id: str, kind: str):
    return client.post(
        f"/members/{member_id}/documents/read", files=[page()], data={"kind": kind}, headers=headers
    )


@pytest.mark.parametrize("kind", ["policy", "ration_card", "esic_card"])
def test_each_document_kind_is_read_into_facts(client: TestClient, auth_headers: dict, enabled, kind):
    member_id = papa(client, auth_headers)
    response = read(client, auth_headers, member_id, kind)
    assert response.status_code == 200, response.text
    assert response.json()["seen"] == kind


def test_reading_saves_nothing(client: TestClient, auth_headers: dict, enabled, db: Session):
    member_id = papa(client, auth_headers)
    read(client, auth_headers, member_id, "ration_card")
    read(client, auth_headers, member_id, "policy")

    assert client.get(f"/members/{member_id}/covers", headers=auth_headers).json() == []
    member = db.get(Member, uuid.UUID(member_id))
    assert member is not None and member.ration_card_type is None


def test_aadhaar_is_not_a_kind_that_can_be_read(client: TestClient, auth_headers: dict, enabled):
    member_id = papa(client, auth_headers)
    response = read(client, auth_headers, member_id, "aadhaar")
    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "unknown_document"


def test_no_pages_is_refused(client: TestClient, auth_headers: dict, enabled):
    member_id = papa(client, auth_headers)
    response = client.post(
        f"/members/{member_id}/documents/read", data={"kind": "policy"}, headers=auth_headers
    )
    assert response.status_code in (400, 422)


class Failing:
    def __init__(self, error: Exception) -> None:
        self.error = error

    def read_document(self, kind, pages):
        raise self.error


def test_a_wrong_document_is_told_apart_from_an_unreadable_one(
    client: TestClient, auth_headers: dict, enabled
):
    member_id = papa(client, auth_headers)
    app.dependency_overrides[get_ocr_provider] = lambda: Failing(WrongDocument("x", document="Ration Card"))
    wrong = read(client, auth_headers, member_id, "policy")
    assert wrong.status_code == 422
    assert wrong.json()["detail"] == {
        "code": "wrong_document",
        "message": "This doesn't look like the document you chose.",
        "document": "Ration Card",
    }

    app.dependency_overrides[get_ocr_provider] = lambda: Failing(OcrError("cut off"))
    unreadable = read(client, auth_headers, member_id, "policy")
    assert unreadable.json()["detail"]["code"] == "unreadable_document"


def test_a_stranger_cannot_read_a_document_into_someone_elses_member(
    client: TestClient, auth_headers: dict, sms: FakeSms, enabled
):
    member_id = papa(client, auth_headers)
    stranger = headers_for(sign_up(client, sms, phone="+919123456782", name="Stranger"))
    assert read(client, stranger, member_id, "policy").status_code == 404
