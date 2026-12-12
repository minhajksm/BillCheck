"""Covers a member holds, and which one to use for an admission.

Behind `ENABLE_STACK_OPTIMIZER`: off, every route here answers 404 as if it
did not exist. The plan itself is `stack.py`; this is who may read and write
what it is given.

A member's covers are shared like everything else about them: whoever follows
the member sees them and can change them.
"""

import uuid
from datetime import date
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from access import load_member
from auth import CurrentUser, Db
from db import india_today
from members import age_on
from settings import get_settings
from stack import AdmissionType, CoverKind, RuleBook, StackFacts, StackPlan, load_rules, plan_stack
from stack import Cover as StackCover
from tables import Cover

ERRORS = {
    "not_available": "This isn't available yet.",
    "cover_not_found": "This cover isn't available.",
    "member_age_needed": "Add this person's date of birth so the right options can be shown.",
}


def cover_error(status_code: int, code: str) -> HTTPException:
    return HTTPException(status_code, detail={"code": code, "message": ERRORS[code]})


def require_enabled() -> None:
    if not get_settings().enable_stack_optimizer:
        raise cover_error(status.HTTP_404_NOT_FOUND, "not_available")


router = APIRouter(prefix="/members/{member_id}", tags=["covers"], dependencies=[Depends(require_enabled)])


@lru_cache
def get_rules() -> RuleBook:
    """FastAPI dependency. Loaded once; the rules only change on deploy."""
    settings = get_settings()
    return load_rules(Path(settings.stack_rules_path), allow_unverified=settings.allow_unverified_stack_rules)


class CoverCreate(BaseModel):
    kind: CoverKind
    provider: Annotated[str, Field(max_length=80)] | None = None
    room_rent_capped: bool | None = None
    deductible: Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)] | None = None
    copay_percent: Annotated[Decimal, Field(ge=0, le=100, max_digits=5, decimal_places=2)] | None = None
    # Whether the family typed it or confirmed it from a policy document.
    source: Literal["entered", "document"] = "entered"


class CoverOut(CoverCreate):
    id: uuid.UUID


class StackRequest(BaseModel):
    # Phase 1 knows Maharashtra only; any other state is answered as out of scope.
    state: Annotated[str, Field(min_length=2, max_length=2)] = "MH"
    admission_type: AdmissionType
    wants_private_room: bool | None = None


class StepOut(BaseModel):
    """One line of the plan. `key` is the i18n key the app writes the line from."""

    key: str
    confirmed: bool
    params: dict[str, str]
    # What the line rests on, so the family can see where it came from. The
    # words for each rule are in the app, in three languages.
    rule_id: str | None
    source: list[str]
    verified_on: date | None
    check_at: list[str]


class StackPlanOut(BaseModel):
    mode: Literal["out_of_scope", "emergency", "ask_room_preference", "scheme_package", "private_policy"]
    steps: list[StepOut]
    questions: list[str]


@router.get("/covers", response_model=list[CoverOut])
def list_covers(member_id: uuid.UUID, db: Db, user: CurrentUser) -> list[Cover]:
    load_member(db, member_id, user)
    return list(db.scalars(select(Cover).where(Cover.member_id == member_id).order_by(Cover.created_at)))


@router.post("/covers", status_code=status.HTTP_201_CREATED, response_model=CoverOut)
def add_cover(member_id: uuid.UUID, body: CoverCreate, db: Db, user: CurrentUser) -> Cover:
    load_member(db, member_id, user)
    cover = Cover(member_id=member_id, created_by=user.id, **body.model_dump())
    db.add(cover)
    db.commit()
    return cover


@router.delete("/covers/{cover_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_cover(member_id: uuid.UUID, cover_id: uuid.UUID, db: Db, user: CurrentUser) -> Response:
    load_member(db, member_id, user)
    cover = db.scalar(select(Cover).where(Cover.id == cover_id, Cover.member_id == member_id))
    if cover is None:
        raise cover_error(status.HTTP_404_NOT_FOUND, "cover_not_found")
    db.delete(cover)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/stack", response_model=StackPlanOut)
def stack_plan(
    member_id: uuid.UUID,
    body: StackRequest,
    db: Db,
    user: CurrentUser,
    rules: Annotated[RuleBook, Depends(get_rules)],
) -> StackPlanOut:
    """Which cover to use for an admission, from the member's covers and how they will be admitted."""
    member = load_member(db, member_id, user)
    age = age_on(member.date_of_birth, india_today())
    if age is None:
        raise cover_error(status.HTTP_400_BAD_REQUEST, "member_age_needed")
    held = db.scalars(select(Cover).where(Cover.member_id == member_id).order_by(Cover.created_at))
    facts = StackFacts(
        age=age,
        state=body.state.upper(),
        admission_type=body.admission_type,
        wants_private_room=body.wants_private_room,
        covers=tuple(
            StackCover(
                kind=c.kind,  # type: ignore[arg-type]  # validated on the way in
                room_rent_capped=c.room_rent_capped,
                deductible=c.deductible,
                copay_percent=c.copay_percent,
            )
            for c in held
        ),
    )
    return plan_out(plan_stack(facts, rules), rules)


def plan_out(plan: StackPlan, rules: RuleBook) -> StackPlanOut:
    steps = []
    for step in plan.steps:
        rule = rules.get(step.rule_id) if step.rule_id else None
        steps.append(
            StepOut(
                key=step.key,
                confirmed=step.confirmed,
                params=step.params,
                rule_id=step.rule_id,
                source=list(rule.source) if rule else [],
                verified_on=rule.verified_on if rule else None,
                check_at=list(rule.check_at) if rule else [],
            )
        )
    return StackPlanOut(mode=plan.mode, steps=steps, questions=list(plan.questions))
