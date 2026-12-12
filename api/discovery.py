"""Finding out which schemes a member may be able to use, from documents.

Three parts, all behind `ENABLE_STACK_OPTIMIZER`:

- the few facts the scheme rules need that are not already on the member:
  state, ration card type, ESIC membership. The date of birth is the member's
  own, edited where the other details are;
- reading a document (a policy, a ration card, an ESIC card) into proposed
  facts. Nothing is saved by reading: the family sees what was found, corrects
  it, and the app saves it with the calls above and `POST .../covers`. The
  pages are held in memory and dropped, and no identifying number is returned;
- the eligibility check itself.

Aadhaar is not read. The family gives a date of birth and a state.
"""

import logging
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy import select

from access import load_member
from auth import CurrentUser, Db
from bills import MAX_PAGES, check_upload_limit, read_page
from covers import require_enabled
from db import india_today
from device import AndroidIdHash
from document_facts import DOCUMENT_KINDS, DocumentFacts, DocumentKind
from eligibility import Eligibility, EligibilityFacts, check_eligibility
from members import age_on
from ocr import OcrError, OcrProvider, WrongDocument, get_ocr_provider
from settings import get_settings
from stack import Cover as StackCover
from stack import RuleBook, load_rules
from tables import Cover, Member

logger = logging.getLogger("faircare.discovery")

ERRORS = {
    "no_pages": "Add at least one page of the document.",
    "too_many_pages": f"A document can have up to {MAX_PAGES} pages.",
    "unknown_document": "That kind of document isn't read yet.",
    "unreadable_document": "This document couldn't be read. Try again in better light.",
    "wrong_document": "This doesn't look like the document you chose.",
}

router = APIRouter(prefix="/members/{member_id}", tags=["schemes"], dependencies=[Depends(require_enabled)])


def get_eligibility_rules() -> RuleBook:
    """FastAPI dependency. Loaded per call: the file is tiny and tests swap it."""
    settings = get_settings()
    from pathlib import Path

    return load_rules(
        Path(settings.eligibility_rules_path), allow_unverified=settings.allow_unverified_stack_rules
    )


def document_error(status_code: int, code: str, **extra: str) -> HTTPException:
    return HTTPException(status_code, detail={"code": code, "message": ERRORS[code], **extra})


# --- facts -------------------------------------------------------------------


class FactsBody(BaseModel):
    """What the scheme rules need that the member does not already have.

    The whole set: a field sent as null is cleared, as with member details.
    """

    state: Annotated[str, Field(pattern=r"^[A-Za-z]{2}$")] | None = None
    ration_card_type: (
        Literal["antyodaya", "annapurna", "yellow", "orange", "white", "other", "none"] | None
    ) = None
    esic_status: Literal["insured_person", "dependant", "none"] | None = None


class FactsOut(FactsBody):
    date_of_birth: str | None = None
    age: int | None = None


def facts_out(member: Member) -> FactsOut:
    return FactsOut(
        state=member.state,
        ration_card_type=member.ration_card_type,  # type: ignore[arg-type]  # validated on the way in
        esic_status=member.esic_status,  # type: ignore[arg-type]
        date_of_birth=member.date_of_birth.isoformat() if member.date_of_birth else None,
        age=age_on(member.date_of_birth, india_today()),
    )


@router.get("/facts", response_model=FactsOut)
def read_facts(member_id: uuid.UUID, db: Db, user: CurrentUser) -> FactsOut:
    return facts_out(load_member(db, member_id, user))


@router.put("/facts", response_model=FactsOut)
def save_facts(member_id: uuid.UUID, body: FactsBody, db: Db, user: CurrentUser) -> FactsOut:
    member = load_member(db, member_id, user)
    member.state = body.state.upper() if body.state else None
    member.ration_card_type = body.ration_card_type
    member.esic_status = body.esic_status
    db.commit()
    return facts_out(member)


# --- reading a document ------------------------------------------------------


@router.post("/documents/read", response_model=DocumentFacts)
async def read_document(
    member_id: uuid.UUID,
    db: Db,
    user: CurrentUser,
    ocr: Annotated[OcrProvider, Depends(get_ocr_provider)],
    pages: Annotated[list[UploadFile], File(description="Photos or a PDF of the document, in order.")],
    android_id: AndroidIdHash,
    kind: Annotated[str, Form(description="policy, ration_card or esic_card")],
) -> DocumentFacts:
    """Reads a document into proposed facts. Saves nothing and keeps nothing.

    Counts against the daily allowance shared with bills: it is a paid read.
    """
    load_member(db, member_id, user)
    if kind not in DOCUMENT_KINDS:
        raise document_error(status.HTTP_400_BAD_REQUEST, "unknown_document")
    if not pages:
        raise document_error(status.HTTP_400_BAD_REQUEST, "no_pages")
    if len(pages) > MAX_PAGES:
        raise document_error(status.HTTP_400_BAD_REQUEST, "too_many_pages")

    images = [await read_page(page, index) for index, page in enumerate(pages, start=1)]
    check_upload_limit(db, user.id, android_id)
    document_kind: DocumentKind = kind  # type: ignore[assignment]  # checked above
    try:
        return await run_in_threadpool(ocr.read_document, document_kind, images)
    except WrongDocument as exc:
        logger.warning("Wrong document for member %s: %s", member_id, exc)
        raise document_error(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "wrong_document", document=exc.document
        ) from exc
    except OcrError as exc:
        logger.warning("Couldn't read a %s for member %s: %s", kind, member_id, exc)
        raise document_error(status.HTTP_422_UNPROCESSABLE_CONTENT, "unreadable_document") from exc
    finally:
        del images


# --- the check ---------------------------------------------------------------


class ReasonOut(BaseModel):
    key: str
    confirmed: bool
    params: dict[str, str]
    rule_id: str | None
    source: list[str]
    verified_on: str | None
    check_at: list[str]


class FindingOut(BaseModel):
    scheme: Literal["pmjay_70plus", "mjpjay", "esic"]
    status: Literal["likely", "not_indicated", "needs_info", "ask_desk"]
    verified: bool
    reasons: list[ReasonOut]


class HeldCoverOut(BaseModel):
    id: uuid.UUID
    kind: str
    provider: str | None
    source: str


class EligibilityOut(BaseModel):
    findings: list[FindingOut]
    held: list[HeldCoverOut]
    questions: list[str]
    # Always present: the first release names three schemes, not every one.
    other_schemes_note: str = "eligibility.reason.other_schemes"


def eligibility_out(result: Eligibility, rules: RuleBook, held: list[Cover]) -> EligibilityOut:
    findings = []
    for finding in result.findings:
        reasons = []
        for reason in finding.reasons:
            rule = rules.get(reason.rule_id) if reason.rule_id else None
            reasons.append(
                ReasonOut(
                    key=reason.key,
                    confirmed=reason.confirmed,
                    params=reason.params,
                    rule_id=reason.rule_id,
                    source=list(rule.source) if rule else [],
                    verified_on=rule.verified_on.isoformat() if rule and rule.verified_on else None,
                    check_at=list(rule.check_at) if rule else [],
                )
            )
        findings.append(
            FindingOut(
                scheme=finding.scheme, status=finding.status, verified=finding.verified, reasons=reasons
            )
        )
    return EligibilityOut(
        findings=findings,
        held=[HeldCoverOut(id=c.id, kind=c.kind, provider=c.provider, source=c.source) for c in held],
        questions=list(result.questions),
    )


@router.get("/eligibility", response_model=EligibilityOut)
def eligibility(
    member_id: uuid.UUID,
    db: Db,
    user: CurrentUser,
    rules: Annotated[RuleBook, Depends(get_eligibility_rules)],
) -> EligibilityOut:
    """Which of the first release's schemes the member's facts and documents point to."""
    member = load_member(db, member_id, user)
    held = list(db.scalars(select(Cover).where(Cover.member_id == member_id).order_by(Cover.created_at)))
    facts = EligibilityFacts(
        age=age_on(member.date_of_birth, india_today()),
        state=member.state,
        ration_card=member.ration_card_type,  # type: ignore[arg-type]
        esic=member.esic_status,  # type: ignore[arg-type]
        covers=tuple(
            StackCover(
                kind=c.kind,  # type: ignore[arg-type]
                room_rent_capped=c.room_rent_capped,
                deductible=c.deductible,
                copay_percent=c.copay_percent,
            )
            for c in held
        ),
    )
    return eligibility_out(check_eligibility(facts, rules), rules, held)
