"""What the document reader returns: a few facts, never the document.

Three kinds of document in the first release: an insurance policy, a ration
card and an ESIC card. Aadhaar is not read: the family gives a date of birth
and a state instead.

The reader returns only the facts the eligibility rules need. It is told never
to transcribe an identifying number, and this module drops one anyway: any run
of nine or more digits in a text field is removed on the way in, so a card
number the reader copied by mistake is never returned, kept or logged
downstream. The pages themselves are never kept, as with bills.

Forgiving like `analysis.py`: a null where text was asked for is kept as "",
and a field the reader adds is ignored. A document is not worth failing over
one missing field.
"""

import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, Field, field_validator

DocumentKind = Literal["policy", "ration_card", "esic_card"]
DOCUMENT_KINDS: tuple[str, ...] = ("policy", "ration_card", "esic_card")

PolicyKind = Literal["group_policy", "personal_policy", "super_topup", "unknown"]
RoomRent = Literal["capped", "not_capped", "unknown"]
CardType = Literal["antyodaya", "annapurna", "yellow", "orange", "white", "other", "unknown"]
EsicRole = Literal["insured_person", "dependant", "unknown"]

# An identifying number: a card, a policy, an IP number. Nothing a fact needs
# is this long, so any such run is removed rather than trusted to be harmless.
_LONG_NUMBER = re.compile(r"\d[\d\s-]{7,}\d")


def scrub(value: str) -> str:
    return _LONG_NUMBER.sub("", value).strip()


def _as_clean_text(value: Any) -> str:
    return "" if value is None else scrub(str(value))


def _as_number(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(str(value).replace(",", "").strip())
    except ValueError:
        return None
    return number if number >= 0 else None


CleanText = Annotated[str, BeforeValidator(_as_clean_text)]
Amount = Annotated[float | None, BeforeValidator(_as_number)]


class PolicyFacts(BaseModel):
    kind: PolicyKind = "unknown"
    insurer: CleanText = ""
    sum_insured: Amount = None
    room_rent: RoomRent = "unknown"
    # Verbatim, so the family can check the reader's "capped": "1% of sum insured per day".
    room_rent_text: CleanText = ""
    co_pay_percent: Amount = None
    deductible: Amount = None
    # Names as printed, shown on the confirm screen so the family can see whose it is.
    insured_names: list[CleanText] = Field(default_factory=list)
    period_end: CleanText = ""

    @field_validator("co_pay_percent")
    @classmethod
    def _percent(cls, value: float | None) -> float | None:
        return value if value is None or value <= 100 else None


class RationCardFacts(BaseModel):
    card_type: CardType = "unknown"
    # As printed: "Orange", "APL (Saffron)". For the family to check.
    card_text: CleanText = ""
    state: CleanText = ""


class EsicFacts(BaseModel):
    role: EsicRole = "unknown"


class DocumentFacts(BaseModel):
    """What the reader saw, and the facts for that kind of document."""

    # What the pages are, as the reader judges them. A mismatch with what the
    # family said it was is how a ration card sent as a policy is caught.
    seen: Literal["policy", "ration_card", "esic_card", "other"] = "other"
    title: CleanText = ""
    policy: PolicyFacts | None = None
    ration_card: RationCardFacts | None = None
    esic_card: EsicFacts | None = None
