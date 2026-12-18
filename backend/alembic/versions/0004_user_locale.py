"""user_locale

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op


revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('users', sa.Column('locale', sa.String(length=8), server_default='id', nullable=False))
    op.create_check_constraint(op.f('ck_users_locale'), 'users', "locale in ('id', 'en')")


def downgrade() -> None:
    op.drop_constraint(op.f('ck_users_locale'), 'users', type_='check')
    op.drop_column('users', 'locale')
