"""Live Supabase test: connect, create tables, write/read/delete round trip."""
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, "backend")
import os

os.environ["DATABASE_URL"] = (
    "postgresql://postgres:Sarrvesh%402007@db.xaimdtwotivvcidjjvsi.supabase.co:5432/postgres"
)

from sqlalchemy import inspect, text

from app.db import Base, engine, SessionLocal
from app.models import Exam, Question, StudentReport

print("connecting…")
Base.metadata.create_all(bind=engine)
tables = sorted(inspect(engine).get_table_names())
print("tables created:", tables)

db = SessionLocal()
try:
    exam = Exam(title="Supabase connectivity test", class_subject="11th-commerce", language="english", status="draft")
    db.add(exam)
    db.commit()
    q = Question(exam_id=exam.id, display_number="1", order_index=0, text="Round-trip check?", source="manual")
    db.add(q)
    db.commit()
    got = db.query(Question).filter_by(exam_id=exam.id, display_number="1").first()
    print("write/read OK:", got is not None and got.text == "Round-trip check?")
    db.delete(q)
    db.delete(exam)
    db.commit()
    count = db.execute(text("SELECT count(*) FROM exams")).scalar()
    print("cleanup OK, exams remaining:", count)
    if tables and set(tables) >= {"exams", "questions", "exam_sessions", "student_reports", "ai_usage_logs", "settings"}:
        print("ALL REQUIRED TABLES PRESENT")
finally:
    db.close()
