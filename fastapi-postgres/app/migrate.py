"""Apply migrations/*.sql in name order, once each.

Jetway runs this as the pre-deploy command (`python -m app.migrate`) before a
new release takes traffic.
"""

import os
import time
from pathlib import Path

import psycopg

MIGRATIONS = Path(__file__).resolve().parent.parent / "migrations"


def connect() -> psycopg.Connection:
    """A new container may not reach the database for its first moments (the network is
    still being set up for it, or the database is restarting): try for half a minute."""
    end = time.monotonic() + 30
    while True:
        try:
            return psycopg.connect(os.environ["DATABASE_URL"], autocommit=True)
        except psycopg.OperationalError:
            if time.monotonic() > end:
                raise
            time.sleep(1)


def main() -> None:
    with connect() as conn:
        # Only one deploy migrates at a time.
        conn.execute("SELECT pg_advisory_lock(727274)")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS schema_migrations (
                   name       text PRIMARY KEY,
                   applied_at timestamptz NOT NULL DEFAULT now()
               )"""
        )
        applied = {row[0] for row in conn.execute("SELECT name FROM schema_migrations")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name in applied:
                continue
            with conn.transaction():
                conn.execute(path.read_text())
                conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (path.name,))
            print(f"applied {path.name}")
    print("migrations up to date")


if __name__ == "__main__":
    main()
