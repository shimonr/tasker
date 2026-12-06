import os

from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import declarative_base, sessionmaker


def normalize_database_url(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql://" + url[len("postgres://"):]
    return url


def engine_options(url: str) -> dict:
    if url.startswith("sqlite"):
        return {"connect_args": {"check_same_thread": False}}
    return {"pool_pre_ping": True}


DATABASE_URL = normalize_database_url(os.getenv("DATABASE_URL", "sqlite:///./tasker.db"))
engine = create_engine(DATABASE_URL, **engine_options(DATABASE_URL))
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

# Columns added after the first release. create_all() never alters existing tables,
# so older databases get them here. Types are valid on both SQLite and PostgreSQL.
ADDED_COLUMNS = [
    ("tasks", "recurrence", "VARCHAR"),
    ("tasks", "start_date", "TIMESTAMP WITH TIME ZONE"),
    ("tasks", "task_type", "VARCHAR(9) DEFAULT 'adhoc'"),
    ("task_assignments", "rotation_order", "INTEGER"),
    ("task_assignments", "is_active", "BOOLEAN DEFAULT TRUE"),
    ("users", "token_version", "INTEGER NOT NULL DEFAULT 0"),
    ("task_occurrences", "completed_by", "INTEGER"),
    ("users", "family_id", "INTEGER"),
    ("users", "avatar", "VARCHAR(8)"),
    ("users", "color", "VARCHAR(7)"),
    ("tasks", "requires_approval", "BOOLEAN NOT NULL DEFAULT FALSE"),
    ("task_assignments", "awaiting_approval", "BOOLEAN NOT NULL DEFAULT FALSE"),
    ("task_assignments", "reminded_at", "TIMESTAMP WITH TIME ZONE"),
    ("task_occurrences", "awaiting_approval", "BOOLEAN NOT NULL DEFAULT FALSE"),
    ("task_occurrences", "reminded_at", "TIMESTAMP WITH TIME ZONE"),
    # Accounts that existed before email confirmation are treated as confirmed.
    ("users", "email_verified", "BOOLEAN NOT NULL DEFAULT TRUE"),
    ("tasks", "stars", "INTEGER NOT NULL DEFAULT 1"),
    ("users", "allowance_target", "INTEGER"),
    ("users", "allowance_period", "VARCHAR(5) NOT NULL DEFAULT 'week'"),
    ("users", "avatar_photo", "TEXT"),
    ("users", "email_mission_done", "BOOLEAN NOT NULL DEFAULT TRUE"),
    ("users", "email_approval_requests", "BOOLEAN NOT NULL DEFAULT TRUE"),
    ("users", "email_reward_requests", "BOOLEAN NOT NULL DEFAULT TRUE"),
    ("users", "email_announcements", "BOOLEAN NOT NULL DEFAULT TRUE"),
    ("users", "email_allowance", "BOOLEAN NOT NULL DEFAULT TRUE"),
    ("notifications", "quote", "TEXT"),
    ("families", "avatar_photo", "TEXT"),
    ("users", "allowance_amount", "BIGINT"),
    ("users", "currency", "VARCHAR(3) NOT NULL DEFAULT 'HUF'"),
    ("notifications", "redemption_id", "INTEGER"),
    ("notifications", "occurrence_id", "INTEGER"),
    ("notifications", "transaction_id", "INTEGER"),
    ("money_transactions", "source", "VARCHAR(40)"),
    ("users", "unverified_since", "TIMESTAMP WITH TIME ZONE"),
    ("families", "owner_id", "INTEGER"),
]


def upgrade_schema(bind: Engine) -> None:
    with bind.begin() as conn:
        # Inspect through the same connection so nothing else resets this transaction.
        inspector = inspect(conn)
        for table, column, ddl in ADDED_COLUMNS:
            if column in {c["name"] for c in inspector.get_columns(table)}:
                continue
            conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}"))
            if (table, column) == ("tasks", "task_type"):
                conn.execute(text("UPDATE tasks SET task_type = 'recurring' WHERE recurrence IS NOT NULL"))
            if (table, column) == ("tasks", "stars"):
                # Tasks made before reward sizes kept the old priority-based star count.
                conn.execute(text("UPDATE tasks SET stars = CASE priority WHEN 'High' THEN 3 WHEN 'Medium' THEN 2 ELSE 1 END"))
            if (table, column) == ("users", "unverified_since"):
                # The seven days before an unconfirmed sign-up is removed start now, not at the account's creation.
                conn.execute(text("UPDATE users SET unverified_since = CURRENT_TIMESTAMP WHERE email_verified = FALSE"))
            if (table, column) == ("families", "owner_id"):
                # The first parent of each family (the lowest id) becomes its owner.
                conn.execute(text("UPDATE families SET owner_id = (SELECT MIN(id) FROM users WHERE users.family_id = families.id AND users.role = 'parent')"))
        # Kids may have no email. PostgreSQL needs the NOT NULL dropped; SQLite cannot alter columns,
        # and a fresh SQLite table is already nullable.
        if conn.dialect.name == "postgresql":  # pragma: no cover
            conn.execute(text("ALTER TABLE users ALTER COLUMN email DROP NOT NULL"))
        # Older releases stored plaintext copies of passwords. Wipe them.
        if "display_password" in {c["name"] for c in inspector.get_columns("users")}:
            conn.execute(text("UPDATE users SET display_password = NULL WHERE display_password IS NOT NULL"))


def init_db(bind: Engine | None = None) -> None:
    from . import models  # noqa: F401  (registers tables)

    bind = bind or engine
    Base.metadata.create_all(bind=bind)
    upgrade_schema(bind)
