"""Tests run against a throw-away database only.

Default: a temporary SQLite file. Set TEST_DATABASE_URL to an EMPTY LOCAL
PostgreSQL database to run the same suite on the engine used in production."""
import os
import sys
import tempfile
from pathlib import Path

TEST_URL = os.environ.get("TEST_DATABASE_URL") or f"sqlite:///{Path(tempfile.mkdtemp()).as_posix()}/test.db"
if not TEST_URL.startswith("sqlite") and not any(h in TEST_URL for h in ("@localhost", "@127.0.0.1")):
    sys.exit("Refusing to run: TEST_DATABASE_URL must be a local database.")
os.environ.update(
    DATABASE_URL=TEST_URL,
    MCQ_DATA_DIR=tempfile.mkdtemp(),
    ADMIN_USERNAME="test-admin",
    ADMIN_PASSWORD="test-password",
    SECRET_KEY="test-secret",
)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import security  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402

SAMPLES = Path(__file__).resolve().parents[2] / "sample_data"


@pytest.fixture(scope="session")
def _client():
    Base.metadata.drop_all(engine)
    with TestClient(app, raise_server_exceptions=bool(os.environ.get("SHOW_ERRORS"))) as c:
        yield c


@pytest.fixture
def client(_client):
    """Anonymous (student) client on an empty database."""
    with SessionLocal() as db:
        for table in reversed(Base.metadata.sorted_tables):
            if table.name != "settings":
                db.execute(table.delete())
        db.commit()
    security._failures.clear()
    _client.headers.pop("Authorization", None)
    return _client


class Admin:
    def __init__(self, client):
        r = client.post("/api/admin/login", json={"username": "test-admin", "password": "test-password"})
        assert r.status_code == 200, r.text
        self.c = client
        self.h = {"Authorization": "Bearer " + r.json()["access_token"]}

    def __getattr__(self, method):
        return lambda path, **kw: getattr(self.c, method)("/api/admin" + path, headers=self.h, **kw)

    def upload(self, name, data, subject="11th-commerce", language="english", **q):
        return self.post(
            "/upload/paper", params={"class_subject": subject, "language": language, **q}, files={"file": (name, data)}
        )

    def questions(self, exam_id):
        return self.get(f"/exam/{exam_id}/questions").json()["questions"]


@pytest.fixture
def admin(client):
    return Admin(client)


@pytest.fixture
def db():
    with SessionLocal() as s:
        yield s
