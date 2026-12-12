"""What the document reader may return: facts, never an identifying number."""

import json

import pytest

from document_facts import DocumentFacts, scrub
from ocr import OcrError, WrongDocument, _parse_document


@pytest.mark.parametrize(
    ("text", "kept"),
    [
        ("Orange", "Orange"),
        ("Ration card 2701 5566 8899 7", "Ration card"),
        ("123456789012", ""),
        ("Policy No 123-456-789-01", "Policy No"),
        ("1% of sum insured, Rs 5,000 per day", "1% of sum insured, Rs 5,000 per day"),
    ],
)
def test_a_long_number_is_removed_from_text(text, kept):
    assert scrub(text) == kept


def test_a_card_number_the_reader_copied_never_comes_back():
    facts = DocumentFacts.model_validate(
        {
            "seen": "policy",
            "title": "Health policy 1234567890123",
            "policy": {"insurer": "Acme 9876543210", "insured_names": ["Papa 555555555555"]},
        }
    )
    assert facts.title == "Health policy"
    assert facts.policy is not None
    assert facts.policy.insurer == "Acme"
    assert facts.policy.insured_names == ["Papa"]


def test_figures_are_forgiven_but_not_invented():
    facts = DocumentFacts.model_validate(
        {
            "seen": "policy",
            "policy": {"sum_insured": "5,00,000", "co_pay_percent": 150, "deductible": "none"},
        }
    )
    assert facts.policy is not None
    assert facts.policy.sum_insured == 500000
    assert facts.policy.co_pay_percent is None  # over 100 is not a percentage
    assert facts.policy.deductible is None


def test_a_document_the_reader_calls_something_else_is_the_wrong_document():
    answer = json.dumps(
        {"seen": "ration_card", "title": "Ration Card", "ration_card": {"card_type": "orange"}}
    )
    with pytest.raises(WrongDocument) as caught:
        _parse_document(answer, "policy")
    assert caught.value.document == "Ration Card"


def test_the_right_document_is_read_even_with_a_fence_around_it():
    answer = '```json\n{"seen": "esic_card", "esic_card": {"role": "insured_person"}}\n```'
    assert _parse_document(answer, "esic_card").esic_card.role == "insured_person"


def test_an_error_answer_and_a_malformed_one_are_different_failures():
    with pytest.raises(OcrError) as unreadable:
        _parse_document('{"error": "unreadable"}', "policy")
    assert unreadable.value.retryable is False
    with pytest.raises(OcrError) as malformed:
        _parse_document('{"seen": "policy", "policy": {"kind": "gold"}}', "policy")
    assert malformed.value.retryable is True
