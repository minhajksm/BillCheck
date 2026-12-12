"""facts the scheme rules need, and where a cover came from

Revision ID: a7c2e94b1d05
Revises: e5a9c3d17b24
Create Date: 2026-12-12 15:00:00.000000

Three nullable columns on `members`: the state, the type of ration card, and
ESIC membership. What the scheme rules need and no more: a card's type, never
its number. Aadhaar is not read or stored.

One column on `covers`: whether the family typed it or confirmed it from a
policy document. The document is never kept either way.

Existing members and covers are untouched: every new column is null or defaults
to "entered".
"""

from collections.abc import Sequence
from typing import Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a7c2e94b1d05"
down_revision: Union[str, Sequence[str], None] = "e5a9c3d17b24"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("members", sa.Column("state", sa.String(length=2), nullable=True))
    op.add_column("members", sa.Column("ration_card_type", sa.String(length=12), nullable=True))
    op.add_column("members", sa.Column("esic_status", sa.String(length=16), nullable=True))
    op.add_column(
        "covers", sa.Column("source", sa.String(length=10), nullable=False, server_default="entered")
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("covers", "source")
    op.drop_column("members", "esic_status")
    op.drop_column("members", "ration_card_type")
    op.drop_column("members", "state")
