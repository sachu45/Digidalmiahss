"""Schema upgrade, exposure and connection settings."""
import pytest
from sqlalchemy import text

from app import migrations
from app.db import _engine_url, engine

pg_only = pytest.mark.skipif(engine.dialect.name != "postgresql", reason="PostgreSQL only")


def test_health(client):
    assert client.get("/api/health/db").json() == {"status": "ok", "database": engine.dialect.name}


def test_upgrade_from_previous_schema_keeps_rows(client, db):
    db.execute(text("INSERT INTO exams(title,subject,class_subject,language,status,paper_filename,created_at,shuffle_mode) VALUES ('old','','11th-commerce','english','published','',CURRENT_TIMESTAMP,'both')"))
    db.execute(text("INSERT INTO questions(exam_id,display_number,order_index,text,topic,marks,source,created_at) SELECT id,'1',0,'kept?','',1,'upload',CURRENT_TIMESTAMP FROM exams"))
    db.commit()
    with engine.begin() as c:
        c.execute(text("ALTER TABLE questions DROP COLUMN explanation"))
        c.execute(text("ALTER TABLE exams DROP COLUMN content_version"))
    for _ in range(2):  # second run is a no-op
        migrations._ready = False
        migrations.ensure_schema()
    assert db.execute(text("SELECT text, explanation FROM questions")).all() == [("kept?", "")]
    assert db.execute(text("SELECT title, content_version FROM exams")).all() == [("old", 1)]


@pg_only
def test_rest_api_roles_cannot_read_anything(client, db):
    db.execute(text("INSERT INTO settings(key,value) VALUES ('probe','secret')"))
    db.commit()
    try:
        off = db.execute(text("SELECT relname FROM pg_class WHERE relkind='r' AND relnamespace='public'::regnamespace AND NOT relrowsecurity")).all()
        assert off == []
        db.execute(text("GRANT SELECT ON settings TO anon"))  # what Supabase grants by default
        db.commit()
        db.execute(text("SET LOCAL ROLE anon"))
        assert db.execute(text("SELECT count(*) FROM settings")).scalar() == 0
    finally:
        db.rollback()
        db.execute(text("DELETE FROM settings WHERE key='probe'"))
        db.commit()


@pg_only
def test_no_server_side_prepared_statements(client, db):
    for _ in range(12):
        db.execute(text("SELECT count(*) FROM exams WHERE id = :i"), {"i": 1})
    assert db.execute(text("SELECT count(*) FROM pg_prepared_statements")).scalar() == 0


def test_supabase_url_forms():
    u = "u:p@x.pooler.supabase.com:6543/postgres"
    want = f"postgresql+psycopg://{u}?sslmode=require"
    assert _engine_url("postgres://" + u) == _engine_url("postgresql://" + u) == _engine_url("postgresql+psycopg://" + u) == want


@pytest.mark.parametrize("extra,folder", [({}, "backend/data"), ({"VERCEL": "1"}, "/tmp/mcq-data"), ({"MCQ_DATA_DIR": "{tmp}"}, "{tmp}")])
def test_default_data_folder(tmp_path, extra, folder):
    """Never the current folder: on Vercel that is read-only."""
    import os
    import subprocess
    import sys
    from pathlib import Path

    backend = Path(__file__).resolve().parents[1]
    env = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL", "MCQ_DATA_DIR", "VERCEL")}
    env |= {k: v.replace("{tmp}", str(tmp_path)) for k, v in extra.items()} | {"PYTHONPATH": str(backend)}
    code = "from app.config import DATABASE_URL, MAX_UPLOAD_MB as m; print(DATABASE_URL, m)"
    out = subprocess.run([sys.executable, "-c", code], cwd=tmp_path, env=env, capture_output=True, text=True, check=True).stdout.split()
    assert out[0].endswith(folder.replace("{tmp}", tmp_path.as_posix()) + "/exam.db")
    assert out[1] == ("4" if "VERCEL" in extra else "20")
