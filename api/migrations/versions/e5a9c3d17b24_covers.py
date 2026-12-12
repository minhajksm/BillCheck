"""covers a member holds

Revision ID: e5a9c3d17b24
Revises: d83105965fb1
Create Date: 2026-12-12 12:00:00.000000

What a member is covered by: a scheme card, a group or personal policy, a
super top-up. Only what the cover decision helper needs: the kind, who
provides it, and the few terms that change which one to use (a room-rent cap,
a deductible, a co-pay). No policy number, no Aadhaar and no ration-card
number are stored.

Cascades from the member, so deleting a member deletes their covers, as it
does their admissions and lab reports. Locked down like every other table.
"""

from collections.abc import Sequence
from typing import Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e5a9c3d17b24"
down_revision: Union[str, Sequence[str], None] = "d83105965fb1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Read by tests/test_db_connection.py, which fails while a table is missing.
TABLES: tuple[str, ...] = ("covers",)


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "covers",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("member_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("provider", sa.String(length=80), nullable=True),
        sa.Column("room_rent_capped", sa.Boolean(), nullable=True),
        sa.Column("deductible", sa.Numeric(precision=12, scale=2), nullable=True),
        sa.Column("copay_percent", sa.Numeric(precision=5, scale=2), nullable=True),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["member_id"], ["members.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_covers_member_id"), "covers", ["member_id"], unique=False)

    if op.get_bind().dialect.name != "postgresql":
        return
    for table in TABLES:
        op.execute(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY')


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f("ix_covers_member_id"), table_name="covers")
    op.drop_table("covers")
