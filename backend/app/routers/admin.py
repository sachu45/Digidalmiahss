"""Administrator API. Every route except /login requires a valid bearer token."""
import base64
import hashlib
import hmac
import json
import time
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy import func, text
from sqlalchemy.orm import Session, joinedload

from .. import schemas
from ..db import get_db, engine
from ..config import (
    ALLOWED_KEY_EXT,
    ALLOWED_PAPER_EXT,
    MAX_UPLOAD_MB,
    UPLOAD_DIR,
)
from ..db import get_db
from ..models import (
    AIUsageLog,
    AnswerKeyEntry,
    Exam,
    ExamSession,
    Question,
    QuestionOption,
    StudentReport,
    iso_z,
    utcnow,
)
from ..security import AdminUser, check_credentials, create_admin_token
from ..services import extract, ollama_client, scoring
from ..services.report_pdf import build_report_pdf
from .. import settings as app_settings
from ..settings import (
    EDITABLE,
    get_float,
    get_int,
    get_setting,
    set_setting,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


# ---------------------------------------------------------------- helpers


def get_exam(db: Session, exam_id: int) -> Exam:
    exam = db.get(Exam, exam_id)
    if not exam:
        raise HTTPException(status_code=404, detail="Examination not found")
    return exam


def get_draft(db: Session) -> Exam | None:
    return db.query(Exam).filter(Exam.status == "draft").order_by(Exam.id.desc()).first()


def _clean_title(line: str) -> str:
    import re

    return re.sub(r"[_\-]{4,}", " ", line).strip()


def missing_key_count(db: Session, exam_id: int) -> int:
    q_ids = [q.id for q in db.query(Question).filter(Question.exam_id == exam_id).all()]
    if not q_ids:
        return 0
    with_key = (
        db.query(QuestionOption.question_id)
        .filter(QuestionOption.question_id.in_(q_ids), QuestionOption.is_correct.is_(True))
        .distinct()
    )
    covered = {row[0] for row in with_key}
    return len(set(q_ids) - covered)


def _read_text_file(path: Path, suffix: str) -> str:
    if suffix == ".docx":
        return extract.extract_text_from_docx(str(path))
    if suffix == ".pdf":
        return extract.extract_text_from_pdf(str(path))
    return path.read_text(encoding="utf-8", errors="ignore")


async def _parse_upload_into_text(path: Path, suffix: str, db: Session) -> str:
    """PDF/DOCX/TXT read directly; images require the Ollama vision model."""
    if suffix in {".png", ".jpg", ".jpeg"}:
        blob = base64.b64encode(path.read_bytes()).decode()
        result = await ollama_client.generate(
            db,
            purpose="image_ocr",
            prompt=(
                "Transcribe ALL text from this exam paper image verbatim. "
                "Keep every question number, line break and option label like (a). "
                "Output only the transcribed text."
            ),
            images=[blob],
        )
        if not result["ok"]:
            raise HTTPException(
                status_code=422,
                detail=result["error"]
                + " Image OCR needs a running Ollama vision model (e.g. llava). "
                "Alternatively upload PDF/DOCX/TXT or enter questions manually.",
            )
        return result["text"]
    return _read_text_file(path, suffix)


async def _save_and_validate_upload(file: UploadFile, allowed: set[str]) -> Path:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{suffix or 'unknown'}'. Allowed: {', '.join(sorted(allowed))}",
        )
    data = await file.read()
    limit = MAX_UPLOAD_MB * 1024 * 1024
    if len(data) > limit:
        raise HTTPException(status_code=400, detail=f"File too large (max {MAX_UPLOAD_MB} MB).")
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    path = UPLOAD_DIR / f"{uuid.uuid4().hex}{suffix}"
    path.write_bytes(data)
    return path


# ---------------------------------------------------------------- auth


def _admin_credentials(db: Session) -> tuple[str, str]:
    username = get_setting(db, "admin_username") or ADMIN_USERNAME
    password = get_setting(db, "admin_password") or ADMIN_PASSWORD
    return username, password


@router.post("/login")
def login(payload: schemas.LoginIn, db: Session = Depends(get_db)):
    stored_user, stored_password = _admin_credentials(db)
    if not check_credentials(payload.username, payload.password, stored_user, stored_password):
        raise HTTPException(status_code=401, detail="Invalid username or password")
    return {"access_token": create_admin_token(payload.username), "username": payload.username}


@router.post("/change-credentials")
def change_credentials(payload: schemas.ChangeCredentialsIn, db: Session = Depends(get_db)):
    """Available from the admin login page — requires the CURRENT credentials."""
    username, password = _admin_credentials(db)
    provided_user = payload.current_username.strip() == username
    try:
        provided_pass = hmac.compare_digest(payload.current_password.encode(), password.encode())
    except Exception:
        provided_pass = False
    if not (provided_user and provided_pass):
        raise HTTPException(status_code=401, detail="Current username or password is incorrect.")
    set_setting(db, "admin_username", payload.new_username.strip())
    set_setting(db, "admin_password", payload.new_password.strip())
    db.commit()
    return {"ok": True, "username": payload.new_username.strip()}


@router.get("/me")
def me(username: str = AdminUser):
    return {"username": username}


# ---------------------------------------------------------------- dashboard


@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db), username: str = AdminUser):
    latest = db.query(Exam).order_by(Exam.id.desc()).first()
    students_total = db.query(ExamSession).filter(ExamSession.status == "submitted").count()
    active = db.query(ExamSession).filter(ExamSession.status == "active").count()
    avg_percentage = round(float(db.query(func.avg(StudentReport.percentage)).scalar() or 0.0), 1)

    breakdown_rows = (
        db.query(StudentReport.class_subject, StudentReport.language, func.avg(StudentReport.percentage), func.count(StudentReport.id))
        .group_by(StudentReport.class_subject, StudentReport.language)
        .all()
    )
    subject_breakdown = [
        {
            "class_subject": cs,
            "language": lang,
            "students": int(count),
            "avg_percentage": round(float(avg or 0), 1),
        }
        for cs, lang, avg, count in breakdown_rows
    ]

    exams = db.query(Exam).order_by(Exam.id.desc()).all()
    exam_list = []
    for e in exams:
        exam_list.append(
            {
                "id": e.id,
                "title": e.title,
                "class_subject": e.class_subject,
                "language": e.language,
                "status": e.status,
                "question_count": db.query(Question).filter(Question.exam_id == e.id).count(),
                "missing_keys": missing_key_count(db, e.id),
                "published_at": iso_z(e.published_at),
            }
        )

    recent = (
        db.query(ExamSession, StudentReport)
        .outerjoin(StudentReport, StudentReport.session_id == ExamSession.id)
        .join(Exam, Exam.id == ExamSession.exam_id)
        .add_entity(Exam)
        .order_by(ExamSession.id.desc())
        .limit(8)
        .all()
    )
    recent_students = [
        {
            "id": session.id,
            "name": session.student_name,
            "standard": session.standard,
            "section": session.section,
            "class_subject": session.class_subject,
            "language": session.language,
            "status": session.status,
            "percentage": report.percentage if report else None,
            "created_at": iso_z(session.created_at),
        }
        for session, report, exam in recent
    ]
    return {
        "draft_exam_id": get_draft(db).id if get_draft(db) else None,
        "students_total": students_total,
        "active_sessions": active,
        "avg_percentage": avg_percentage,
        "subject_breakdown": subject_breakdown,
        "exams": exam_list,
        "published_count": sum(1 for e in exams if e.status == "published"),
        "recent_students": recent_students,
    }


# ---------------------------------------------------------------- exams


@router.get("/exams")
def list_exams(db: Session = Depends(get_db), username: str = AdminUser):
    exams = db.query(Exam).order_by(Exam.id.desc()).all()
    return [
        {
            "id": e.id,
            "title": e.title,
            "subject": e.subject,
            "class_subject": e.class_subject,
            "language": e.language,
            "duration_minutes": e.duration_minutes,
            "shuffle_mode": e.shuffle_mode or "none",
            "status": e.status,
            "paper_filename": e.paper_filename,
            "created_at": iso_z(e.created_at),
            "published_at": iso_z(e.published_at),
            "question_count": db.query(Question).filter(Question.exam_id == e.id).count(),
            "missing_keys": missing_key_count(db, e.id),
        }
        for e in exams
    ]


@router.put("/exam/{exam_id}/meta")
def update_exam_meta(exam_id: int, payload: schemas.ExamMetaIn, db: Session = Depends(get_db), username: str = AdminUser):
    exam = get_exam(db, exam_id)
    if payload.title:
        exam.title = payload.title.strip()
    if payload.subject is not None:
        exam.subject = payload.subject.strip()
    if payload.duration_minutes is not None:
        exam.duration_minutes = payload.duration_minutes
    if payload.class_subject is not None:
        exam.class_subject = payload.class_subject
    if payload.language is not None:
        exam.language = payload.language
    if payload.shuffle_mode is not None:
        exam.shuffle_mode = payload.shuffle_mode
    db.commit()
    return {"ok": True}


@router.delete("/exam/{exam_id}")
def delete_exam(exam_id: int, db: Session = Depends(get_db), username: str = AdminUser):
    """Delete a paper without student sessions. Papers with student records are
    permanently safe — this archives them instead (status='archived')."""
    exam = get_exam(db, exam_id)
    sessions = db.query(ExamSession).filter(ExamSession.exam_id == exam_id).count()
    if sessions:
        exam.status = "archived"
        db.commit()
        return {
            "ok": True,
            "archived": True,
            "message": f"Archived instead of deleted — {sessions} student session(s)/reports are preserved and no longer visible to students.",
        }
    db.delete(exam)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- shuffle


@router.put("/exam/{exam_id}/shuffle")
def set_shuffle_mode(exam_id: int, payload: schemas.ShuffleIn, db: Session = Depends(get_db), username: str = AdminUser):
    """Decide HOW students taking this paper see it: uploaded order, or shuffled
    per student (questions / options / both). The admin panel itself always
    shows the paper exactly as uploaded."""
    exam = get_exam(db, exam_id)
    exam.shuffle_mode = payload.mode
    db.commit()
    return {"ok": True, "shuffle_mode": exam.shuffle_mode}


@router.get("/exam/{exam_id}/shuffle")
def get_shuffle_mode(exam_id: int, db: Session = Depends(get_db), username: str = AdminUser):
    exam = get_exam(db, exam_id)
    return {"shuffle_mode": exam.shuffle_mode or "none"}


# ---------------------------------------------------------------- AI engine


def _ai_cache_get(db: Session) -> dict:
    import json

    raw = get_setting(db, "ai_extract_cache")
    if raw:
        try:
            return json.loads(raw)
        except ValueError:
            pass
    return {}


def _ai_cache_put(db: Session, cache: dict) -> None:
    import json

    set_setting(db, "ai_extract_cache", json.dumps(cache))
    db.commit()


def _paper_quality(parsed) -> float:
    """Fraction of parsed questions that look usable (>=2 options)."""
    if not parsed:
        return 0.0
    usable = sum(1 for q in parsed if len(q.options) >= 2)
    return usable / len(parsed)


async def _ai_extract_questions(db: Session, text: str) -> tuple[list, list[str]]:
    """Ollama-powered fallback extraction: chunked, JSON-validated, cached by
    content hash so the same paper is never paid for twice."""
    import hashlib

    from dataclasses import dataclass, field as dc_field

    cfg = ollama_client.effective_config(db)
    if not cfg["enabled"] or not cfg["api_key_set"]:
        return [], []

    cache = _ai_cache_get(db)
    digest = hashlib.sha1(text.encode("utf-8", errors="ignore")).hexdigest()
    if digest in cache:
        return [], [f"Paper content hash {digest[:8]} was already processed by AI — cached result used, no new API spend."]

    CHUNK = 9000
    chunks = [text[i : i + CHUNK] for i in range(0, len(text), CHUNK)]
    recovered: list = []
    notes: list[str] = []
    for ci, chunk in enumerate(chunks, start=1):
        prompt = (
            "Extract EVERY multiple-choice question from this exam-paper fragment.\n"
            "Return ONLY a JSON object: {\"questions\": [{\"number\": \"1\", \"question\": \"text\", "
            "\"options\": {\"a\": \"...\", \"b\": \"...\", \"c\": \"...\", \"d\": \"...\"}}]}\n"
            "Rules: option labels may be (a)/(A)/(1)/(அ) etc — map them to a,b,c,d in order.\n"
            "Include a question ONLY if its text and at least 2 options are complete.\n"
            "Preserve the original language (English or Tamil) exactly. No commentary.\n\n"
            f"FRAGMENT {ci}/{len(chunks)}:\n{chunk}"
        )
        result = await ollama_client.generate(
            db,
            purpose="paper_extraction",
            prompt=prompt,
            system="You are a precise exam-paper parser. Output valid JSON only.",
            json_mode=True,
        )
        if not result["ok"]:
            notes.append(result["error"])
            continue

        parsed_obj = ollama_client.parse_json_loose(result["text"]) or {}
        items = parsed_obj.get("questions") or []
        keep = 0
        for item in items:
            try:
                text_q = str(item.get("question", "")).strip()
                options = item.get("options") or {}
                normalized = {
                    str(label).strip().lower()[:1]: str(opt_text).strip()
                    for label, opt_text in options.items()
                    if str(opt_text).strip()
                    and str(label).strip().lower()[:1] in {"a", "b", "c", "d"}
                }
                if len(text_q) < 3 or len(normalized) < 2:
                    continue
                number = str(item.get("number", "")).strip() or str(len(recovered) + 1)

                @dataclass
                class _PQ:
                    number: str
                    text: str
                    options: dict = dc_field(default_factory=dict)

                recovered.append(_PQ(number=number, text=text_q, options=normalized))
                keep += 1
            except Exception:
                continue
        notes.append(f"AI fragment {ci}/{len(chunks)}: {keep} valid question(s)")
    if recovered:
        cache[digest] = len(recovered)
        _ai_cache_put(db, cache)
    return recovered, notes


async def _ai_extract_key(db: Session, key_text: str) -> list[tuple[str, str]]:
    """Ollama fallback for answer keys the deterministic parser cannot read."""
    cfg = ollama_client.effective_config(db)
    if not cfg["enabled"] or not cfg["api_key_set"] or not key_text.strip():
        return []
    prompt = (
        "This is (part of) an ANSWER KEY for an exam. Extract every question's answer.\n"
        'Return ONLY a JSON object like {"1": "b", "2": "d"} mapping question number to the '
        "correct option label. Option labels may be (a)/(A)/(1)/(அ)/(ஆ)/(இ)/(ஈ) — map 1/அ→a, "
        "2/ஆ→b, 3/இ→c, 4/ஈ→d. Skip unanswerable rows.\n\n" + key_text[:12000]
    )
    result = await ollama_client.generate(
        db,
        purpose="answer_key_extraction",
        prompt=prompt,
        system="You are a precise answer-key reader. Output valid JSON only.",
        json_mode=True,
    )
    if not result["ok"]:
        return []
    parsed_obj = ollama_client.parse_json_loose(result["text"]) or {}
    entries = []
    for number, label in parsed_obj.items():
        label = str(label).strip().lower().replace("(", "").replace(")", "")
        label = {"1": "a", "2": "b", "3": "c", "4": "d", "அ": "a", "ஆ": "b", "இ": "c", "ஈ": "d"}.get(label, label)
        if label in {"a", "b", "c", "d"} and str(number).strip().isdigit():
            entries.append((str(number).strip(), label))
    return entries


# ---------------------------------------------------------------- paper upload


@router.post("/upload/paper")
async def upload_paper(
    file: UploadFile = File(...),
    class_subject: str = Query(default=""),
    language: str = Query(default="english"),
    replace: bool = Query(default=False),
    shuffle: str = Query(default=""),
    db: Session = Depends(get_db),
    username: str = AdminUser,
):
    if class_subject not in {"11th-commerce", "12th-commerce", "11th-accountancy", "12th-accountancy"}:
        raise HTTPException(status_code=400, detail="Select a valid class/subject for the paper.")
    if language not in {"english", "tamil"}:
        raise HTTPException(status_code=400, detail="Language must be 'english' or 'tamil'.")
    shuffle_mode = (shuffle or "").strip()
    if shuffle_mode and shuffle_mode not in {"questions", "options", "both"}:
        raise HTTPException(
            status_code=400,
            detail="Student test shuffle must be 'questions', 'options', 'both' or empty (upload order).",
        )
    student_shuffle = shuffle_mode or "none"
    draft = get_draft(db)
    archived_note = ""
    if draft:
        if replace:
            sessions = db.query(ExamSession).filter(ExamSession.exam_id == draft.id).count()
            if sessions:
                # keep every session/report safe: archive instead of deleting
                draft.status = "archived"
                archived_note = (
                    f"Previous draft '{draft.title}' was archived with its {sessions} student "
                    "session(s) preserved — students cannot reach it and it no longer blocks uploads."
                )
            else:
                db.delete(draft)
                archived_note = ""
            db.commit()
        else:
            raise HTTPException(
                status_code=409,
                detail=f"A draft examination '{draft.title}' already exists. Publish, delete it, tick 'Replace draft', or delete it from the Exams list.",
            )

    path = await _save_and_validate_upload(file, ALLOWED_PAPER_EXT)
    try:
        raw_text = await _parse_upload_into_text(path, path.suffix.lower(), db)
    finally:
        path.unlink(missing_ok=True)

    paper_text, key_text = extract.split_paper_and_key(raw_text)
    parsed, warnings = extract.parse_mcq_text(paper_text)

    # ---- AI fallback (Ollama / Ollama Cloud via API key) ---------------------
    # PRIMARY = offline engine (always runs first, free).
    # Ollama AI is ONLY used when the engine is clearly unsatisfied (nothing
    # extracted, or most extracted questions unusable), and never pays twice
    # for the same paper content (hash cache).
    ai_notes: list[str] = []
    deterministic_count = len(parsed)
    if (not parsed) or _paper_quality(parsed) < 0.6:
        ai_questions, ai_notes = await _ai_extract_questions(db, paper_text)
        if len(ai_questions) >= max(deterministic_count, 1):
            warnings.append(
                f"Offline parser produced {deterministic_count} usable question(s) — Ollama AI extraction was used instead "
                f"({len(ai_questions)} question(s) recovered)."
            )
            parsed = ai_questions
        elif ai_notes:
            warnings.append("AI fallback attempted: " + " | ".join(ai_notes[:4]))

    if not parsed:
        raise HTTPException(
            status_code=422,
            detail=(
                "No questions could be extracted (offline parser failed and the Ollama AI fallback could not recover them: "
                + " | ".join(ai_notes[:3])
                + "). "
                "Check the Ollama API key in Examination Config, or add questions manually."
            ),
        )

    title = ""
    for line in paper_text.split("\n"):
        line = _clean_title(line)
        if 10 < len(line) < 160 and not line.lstrip()[0].isdigit():
            title = line
            break
    exam = Exam(
        title=title or f"Examination — {file.filename}",
        class_subject=class_subject,
        language=language,
        paper_filename=file.filename or "",
    )
    db.add(exam)
    db.flush()

    marks = get_float(db, "marks_per_question", 1.0)

    # ---- BULK INSERTS ------------------------------------------------------
    # one multi-row INSERT per table (~4 network round trips total) instead of
    # 98+400 single-row INSERTs — this is what made uploads take ~a minute.
    t_db0 = time.perf_counter()
    with engine.begin() as bulk:
        exam_id = bulk.execute(
            text(
                'INSERT INTO exams (title, subject, class_subject, language, status, paper_filename, created_at, shuffle_mode) '
                "VALUES (:title, :subject, :class_subject, :language, 'draft', :paper_filename, :created_at, :shuffle_mode) RETURNING id"
            ),
            {
                "title": title or f"Examination — {file.filename}",
                "subject": "",
                "class_subject": class_subject,
                "language": language,
                "paper_filename": file.filename or "",
                "created_at": utcnow(),
                "shuffle_mode": student_shuffle,
            },
        ).scalar_one()

        q_params = [
            {
                "exam_id": exam_id,
                "display_number": pq.number,
                "order_index": index,
                "text": pq.text,
                "topic": pq.topic if hasattr(pq, "topic") else "",
                "marks": marks,
                "source": "upload",
                "created_at": utcnow(),
            }
            for index, pq in enumerate(parsed)
        ]
        cols = "exam_id, display_number, order_index, text, topic, marks, source, created_at"
        value_rows = ", ".join(
            f"({', '.join(f':q{i}_{k}' for k in q_params[0])})" for i in range(len(q_params))
        )
        qid_params: dict = {}
        for i, para in enumerate(q_params):
            for k, v in para.items():
                qid_params[f"q{i}_{k}"] = v
        question_ids = bulk.execute(
            text(f'INSERT INTO questions ({cols}) VALUES {value_rows} RETURNING id, order_index'),
            qid_params,
        ).fetchall()
        qid_by_index = {oidx: qid for qid, oidx in question_ids}

        o_params: list[dict] = []
        for index, pq in enumerate(parsed):
            for label, option_text in sorted(pq.options.items()):
                o_params.append(
                    {
                        "question_id": qid_by_index[index],
                        "label": label,
                        "text": option_text,
                        "is_correct": False,
                    }
                )
        if o_params:
            oc_bind = "question_id, label, text, is_correct"
            o_value_rows = ", ".join(
                f"({', '.join(f':o{i}_{k}' for k in o_params[0])})" for i in range(len(o_params))
            )
            o_bind_params: dict = {}
            for i, para in enumerate(o_params):
                for k, v in para.items():
                    o_bind_params[f"o{i}_{k}"] = v
            bulk.execute(
                text(f'INSERT INTO question_options ({oc_bind}) VALUES {o_value_rows}'),
                o_bind_params,
            )
    db_ms = time.perf_counter() - t_db0
    exam_id_int = int(exam_id)

    # Auto-import an embedded answer key (teacher-copy block in the same
    # document, table or list styles) so scoring works without a second upload.
    answer_key_info: dict = {}
    if key_text.strip():
        key_entries = extract.parse_answer_key_text(key_text)
        if not key_entries:
            # AI rescue for table/odd formats the offline parser cannot read
            key_entries = await _ai_extract_key(db, key_text)
            if key_entries:
                warnings.append("Answer key was read by Ollama AI (offline parser could not).")
        if key_entries:
            db.query(AnswerKeyEntry).filter(AnswerKeyEntry.exam_id == exam_id_int).delete()
            db.flush()
            key_params = [
                {
                    "exam_id": exam_id_int,
                    "question_number": number,
                    "answer_label": label,
                    "source": "upload",
                    "created_at": utcnow(),
                }
                for number, label in key_entries
            ]
            k_bind = "exam_id, question_number, answer_label, source, created_at"
            k_rows = ", ".join(
                f"({', '.join(f':k{i}_{kk}' for kk in key_params[0])})" for i in range(len(key_params))
            )
            k_bind_params: dict = {}
            for i, para in enumerate(key_params):
                for kk, vv in para.items():
                    k_bind_params[f"k{i}_{kk}"] = vv
            with engine.begin() as bulk2:
                bulk2.execute(
                    text(f'INSERT INTO answer_key_entries ({k_bind}) VALUES {k_rows}'),
                    k_bind_params,
                )
            result = _match_keys(db, exam_id_int)
            answer_key_info = {"auto_imported": True, "entries": len(key_entries), **result}
        else:
            warnings.append(
                "Embedded answer key detected but could not be read (offline + AI). Import it manually on the Answer Key page."
            )

    db.commit()

    response = {
        "exam_id": exam_id_int,
        "title": title or f"Examination — {file.filename}",
        "class_subject": class_subject,
        "language": language,
        "question_count": len(parsed),
        "total_marks": len(parsed) * marks,
        "warnings": warnings,
        "answer_key": answer_key_info,
        "shuffle_mode": student_shuffle,
        "timings_ms": {"database": int(db_ms * 1000)},
    }
    if archived_note:
        response["archived_draft"] = True
        response["warnings"].append(archived_note)
    if answer_key_info:
        response["warnings"].append(
            f"Embedded answer key detected and imported: {answer_key_info['matched']} matched, "
            f"{answer_key_info['unmatched']} unmatched."
        )
    if student_shuffle != "none":
        response["shuffle_mode_note"] = (
            f"Students taking this paper will see it {'shuffled: ' + student_shuffle if student_shuffle != 'none' else 'as uploaded'}."
        )
        response["warnings"].append(
            f"Student test shuffle set to '{student_shuffle}' — the admin panel keeps the uploaded order."
        )
    return response


def _match_keys(db: Session, exam) -> dict:
    """Deterministically link key entries to questions by question number and
    apply is_correct on options. Returns match statistics."""
    exam_id = exam.id if isinstance(exam, Exam) else int(exam)
    db.flush()  # make pending entries visible (session autoflush is off)
    questions = (
        db.query(Question)
        .options(joinedload(Question.options))
        .filter(Question.exam_id == exam_id)
        .all()
    )
    by_number: dict[str, Question] = {}
    for q in questions:
        numeric = (q.display_number or "").split(".")[0]
        by_number.setdefault(numeric, q)
    matched = unmatched = 0
    unmatched_numbers: list[str] = []
    for entry in db.query(AnswerKeyEntry).filter(AnswerKeyEntry.exam_id == exam_id).all():
        q = by_number.get(entry.question_number)
        if not q:
            unmatched += 1
            unmatched_numbers.append(entry.question_number)
            continue
        entry.matched_question_id = q.id
        option = next((o for o in q.options if o.label == entry.answer_label), None)
        if option:
            for o in q.options:
                o.is_correct = o.id == option.id
            matched += 1
        else:
            unmatched += 1
            unmatched_numbers.append(entry.question_number)
    db.commit()
    return {"matched": matched, "unmatched": unmatched, "unmatched_numbers": unmatched_numbers}


# ---------------------------------------------------------------- questions


def _serialize_question(item: Question) -> dict:
    return {
        "id": item.id,
        "display_number": item.display_number,
        "text": item.text,
        "topic": item.topic,
        "marks": item.marks,
        "source": item.source,
        "options": [{"id": o.id, "label": o.label, "text": o.text, "is_correct": o.is_correct} for o in item.options],
    }


@router.get("/exam/{exam_id}/questions")
def list_questions(
    exam_id: int,
    q: str = Query(default=""),
    db: Session = Depends(get_db),
    username: str = AdminUser,
):
    exam = get_exam(db, exam_id)
    query = (
        db.query(Question)
        .options(joinedload(Question.options))
        .filter(Question.exam_id == exam_id)
        .order_by(Question.order_index, Question.id)
    )
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(Question.text.ilike(like) | Question.display_number.ilike(like))
    total = query.count()
    items = query.all()
    return {
        "exam": {
            "id": exam.id,
            "title": exam.title,
            "status": exam.status,
            "class_subject": exam.class_subject,
            "language": exam.language,
            "duration_minutes": exam.duration_minutes,
            "shuffle_mode": exam.shuffle_mode or "none",
            "question_count": len(db.query(Question).filter(Question.exam_id == exam_id).all() or []),
        },
        "total": total,
        "missing_keys": missing_key_count(db, exam_id),
        "questions": [_serialize_question(item) for item in items],
    }


@router.post("/exam/{exam_id}/questions")
def create_question(
    exam_id: int, payload: schemas.QuestionUpsertIn, db: Session = Depends(get_db), username: str = AdminUser
):
    get_exam(db, exam_id)
    max_order = db.query(func.max(Question.order_index)).filter(Question.exam_id == exam_id).scalar() or 0
    number = payload.display_number or str(max_order + 1)
    existing_count = (
        db.query(Question).filter(Question.exam_id == exam_id, Question.display_number == number).count()
    )
    if existing_count:
        number = f"{number}.{existing_count + 1}"
    q = Question(
        exam_id=exam_id,
        display_number=number,
        order_index=max_order + 1,
        text=payload.text.strip(),
        topic=payload.topic.strip(),
        marks=payload.marks,
        source="manual",
    )
    db.add(q)
    db.flush()
    _apply_options(db, q, payload.options, payload.correct_label)
    db.commit()
    return {"ok": True, "id": q.id}


def _apply_options(db: Session, q: Question, options: list, correct_label: str) -> None:
    q.options.clear()
    db.flush()
    correct = correct_label.strip().lower()
    correct = {"1": "a", "2": "b", "3": "c", "4": "d", "அ": "a", "ஆ": "b", "இ": "c", "ஈ": "d"}.get(correct, correct)
    for entry in options:
        label = {"1": "a", "2": "b", "3": "c", "4": "d", "அ": "a", "ஆ": "b", "இ": "c", "ஈ": "d"}.get(entry.label, entry.label)
        db.add(
            QuestionOption(
                question_id=q.id,
                label=label,
                text=entry.text.strip(),
                is_correct=(label == correct),
            )
        )
    db.flush()


@router.put("/questions/{question_id}")
def update_question(
    question_id: int, payload: schemas.QuestionUpsertIn, db: Session = Depends(get_db), username: str = AdminUser
):
    question = db.get(Question, question_id)
    if not question:
        raise HTTPException(status_code=404, detail="Question not found")
    question.text = payload.text.strip()
    question.topic = payload.topic.strip()
    question.marks = payload.marks
    if payload.display_number:
        question.display_number = payload.display_number.strip()
    _apply_options(db, question, payload.options, payload.correct_label)
    db.commit()
    return {"ok": True}


@router.delete("/questions/{question_id}")
def delete_question(question_id: int, db: Session = Depends(get_db), username: str = AdminUser):
    question = db.query(Question).filter(Question.id == question_id).first()
    if not question:
        raise HTTPException(status_code=404, detail="Question not found")
    db.delete(question)
    db.commit()
    return {"ok": True}


@router.post("/questions/{question_id}/key")
def set_question_key(
    question_id: int, payload: schemas.ManualKeyIn, db: Session = Depends(get_db), username: str = AdminUser
):
    question = db.query(Question).options(joinedload(Question.options)).filter(Question.id == question_id).first()
    if not question:
        raise HTTPException(status_code=404, detail="Question not found")
    label = {"1": "a", "2": "b", "3": "c", "4": "d", "அ": "a", "ஆ": "b", "இ": "c", "ஈ": "d"}.get(
        payload.answer_label, payload.answer_label
    )
    for option in question.options:
        option.is_correct = option.label == label
    if not any(o.is_correct for o in question.options):
        raise HTTPException(status_code=400, detail=f"Option '{label}' does not exist for this question.")
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- answer key


@router.post("/upload/answer-key/{exam_id}")
async def upload_answer_key(
    exam_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    username: str = AdminUser,
):
    exam = get_exam(db, exam_id)
    path = await _save_and_validate_upload(file, ALLOWED_KEY_EXT)
    try:
        text = await _parse_upload_into_text(path, path.suffix.lower(), db)
    finally:
        path.unlink(missing_ok=True)
    _, key_text = extract.split_paper_and_key(text)
    entries = extract.parse_answer_key_text(key_text or text)
    if not entries:
        entries = await _ai_extract_key(db, key_text or text)
        if entries:
            warnings_note = f"Answer key read by Ollama AI ({len(entries)} entries)."
        else:
            warnings_note = None
    if not entries:
        raise HTTPException(
            status_code=422,
            detail="No answer key entries detected (offline parser + Ollama AI). Expected formats like '1. (b)', '1 - c', '1 | (d) | 18 | (d)', or '1 b 2 d 3 a'. Enter the key manually on the Answer Key page.",
        )
    db.query(AnswerKeyEntry).filter(AnswerKeyEntry.exam_id == exam.id).delete()
    for number, label in entries:
        db.add(AnswerKeyEntry(exam_id=exam.id, question_number=number, answer_label=label, source="upload"))
    db.commit()
    result = _match_keys(db, exam)
    result["note"] = "Answer key read by Ollama AI." if entries and not extract.parse_answer_key_text(key_text or text) else ""
    return {"ok": True, "entries": len(entries), **result}


@router.post("/exam/{exam_id}/answer-key")
def manual_answer_key(
    exam_id: int, payload: schemas.AnswerKeyIn, db: Session = Depends(get_db), username: str = AdminUser
):
    exam = get_exam(db, exam_id)
    db.query(AnswerKeyEntry).filter(AnswerKeyEntry.exam_id == exam.id).delete()
    for entry in payload.entries:
        label = {"1": "a", "2": "b", "3": "c", "4": "d", "அ": "a", "ஆ": "b", "இ": "c", "ஈ": "d"}.get(
            entry.answer_label, entry.answer_label
        )
        db.add(
            AnswerKeyEntry(
                exam_id=exam.id,
                question_number=entry.question_number.strip(),
                answer_label=label,
                source="manual",
            )
        )
    db.commit()
    result = _match_keys(db, exam)
    return {"ok": True, "entries": len(payload.entries), **result}


@router.get("/exam/{exam_id}/answer-key")
def get_answer_key(exam_id: int, db: Session = Depends(get_db), username: str = AdminUser):
    exam = get_exam(db, exam_id)
    entries = (
        db.query(AnswerKeyEntry)
        .filter(AnswerKeyEntry.exam_id == exam_id)
        .order_by(AnswerKeyEntry.id)
        .all()
    )
    questions = (
        db.query(Question)
        .options(joinedload(Question.options))
        .filter(Question.exam_id == exam_id)
        .order_by(Question.order_index, Question.id)
        .all()
    )
    return {
        "exam": {"id": exam.id, "title": exam.title, "status": exam.status, "class_subject": exam.class_subject, "language": exam.language},
        "entries": [
            {
                "id": e.id,
                "question_number": e.question_number,
                "answer_label": e.answer_label,
                "source": e.source,
                "matched_question_id": e.matched_question_id,
                "matched_question": next((q.text[:120] for q in questions if q.id == e.matched_question_id), None),
            }
            for e in entries
        ],
        "questions": [
            {
                "id": q.id,
                "display_number": q.display_number,
                "text": q.text[:120],
                "correct_label": next((o.label for o in q.options if o.is_correct), None),
                "labels": [o.label for o in q.options],
            }
            for q in questions
        ],
        "missing_keys": missing_key_count(db, exam_id),
    }


@router.delete("/answer-key/{entry_id}")
def delete_key_entry(entry_id: int, db: Session = Depends(get_db), username: str = AdminUser):
    entry = db.get(AnswerKeyEntry, entry_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Key entry not found")
    db.delete(entry)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- publish


@router.post("/exam/{exam_id}/publish")
def publish_exam(exam_id: int, db: Session = Depends(get_db), username: str = AdminUser):
    exam = get_exam(db, exam_id)
    total = db.query(Question).filter(Question.exam_id == exam_id).count()
    if total == 0:
        raise HTTPException(status_code=400, detail="Cannot publish an examination with no questions.")
    missing = missing_key_count(db, exam_id)
    exam.status = "published"
    exam.published_at = utcnow()
    db.commit()
    warnings = []
    if missing:
        warnings.append(f"{missing} question(s) have no answer key; they will be scored as unanswered.")
    warnings.append("Students selecting this class/subject + language will receive ALL questions of this paper.")
    return {"ok": True, "question_count": total, "missing_keys": missing, "warnings": warnings}


@router.post("/exam/{exam_id}/unpublish")
def unpublish_exam(exam_id: int, db: Session = Depends(get_db), username: str = AdminUser):
    exam = get_exam(db, exam_id)
    exam.status = "draft"
    exam.published_at = None
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- students


@router.get("/students")
def list_students(
    q: str = Query(default=""),
    class_subject: str = Query(default=""),
    language: str = Query(default=""),
    status: str = Query(default=""),
    db: Session = Depends(get_db),
    username: str = AdminUser,
):
    query = (
        db.query(ExamSession, StudentReport)
        .outerjoin(StudentReport, StudentReport.session_id == ExamSession.id)
        .join(Exam, Exam.id == ExamSession.exam_id)
        .order_by(ExamSession.id.desc())
    )
    if q:
        query = query.filter(ExamSession.student_name.ilike(f"%{q.strip()}%"))
    if class_subject:
        query = query.filter(ExamSession.class_subject == class_subject)
    if language:
        query = query.filter(ExamSession.language == language)
    if status in {"active", "submitted"}:
        query = query.filter(ExamSession.status == status)
    rows = query.all()
    return {
        "total": len(rows),
        "students": [
            {
                "session_id": session.id,
                "name": session.student_name,
                "standard": session.standard,
                "section": session.section,
                "class_subject": session.class_subject,
                "language": session.language,
                "exam_title": session.exam.title,
                "exam_date": iso_z(session.created_at),
                "status": session.status,
                "auto_submitted": session.auto_submitted,
                "started_at": iso_z(session.started_at),
                "submitted_at": iso_z(session.submitted_at),
                "report": {
                    "total_questions": report.total_questions,
                    "score": report.marks_obtained,
                    "total_marks": report.total_marks,
                    "percentage": report.percentage,
                    "correct": report.correct,
                    "incorrect": report.incorrect,
                    "unanswered": report.unanswered,
                    "key_missing": report.key_missing,
                    "performance_level": report.performance_level,
                }
                if report
                else None,
            }
            for session, report in rows
        ],
    }


@router.get("/students/report/{session_id}")
def student_report(session_id: int, db: Session = Depends(get_db), username: str = AdminUser):
    session = db.get(ExamSession, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Student session not found")
    report = db.query(StudentReport).filter_by(session_id=session_id).first()
    if not report:
        raise HTTPException(status_code=400, detail="Examination not submitted yet — no report available.")
    return scoring.serialize_full_report(db, report)


@router.get("/students/report/{session_id}/pdf")
def student_report_pdf(session_id: int, db: Session = Depends(get_db), username: str = AdminUser):
    session = db.get(ExamSession, session_id)
    report = db.query(StudentReport).filter_by(session_id=session_id).first()
    if not session or not report:
        raise HTTPException(status_code=404, detail="Report not available yet.")
    data = scoring.serialize_full_report(db, report)
    pdf = build_report_pdf(data)
    safe_name = "".join(ch for ch in session.student_name if ch.isalnum() or ch in "-_ ").strip() or "student"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="report_{safe_name}.pdf"'},
    )


# ---------------------------------------------------------------- AI usage


@router.get("/ai/usage")
def ai_usage(db: Session = Depends(get_db), username: str = AdminUser):
    calls, p_tok, c_tok, spend = db.query(
        func.count(AIUsageLog.id),
        func.sum(AIUsageLog.prompt_tokens),
        func.sum(AIUsageLog.completion_tokens),
        func.sum(AIUsageLog.estimated_cost),
    ).first()
    by_status = dict(
        db.query(AIUsageLog.status, func.count(AIUsageLog.id)).group_by(AIUsageLog.status).all()
    )
    by_purpose = [
        {"purpose": purpose, "calls": calls_, "tokens": int(tokens or 0), "cost": float(cost or 0)}
        for purpose, calls_, tokens, cost in db.query(
            AIUsageLog.purpose,
            func.count(AIUsageLog.id),
            func.sum(AIUsageLog.total_tokens),
            func.sum(AIUsageLog.estimated_cost),
        )
        .group_by(AIUsageLog.purpose)
        .all()
    ]
    cfg = ollama_client.effective_config(db)
    spend_f = float(spend or 0.0)
    budget = get_float(db, "ai_budget_limit", 0) or cfg["budget_limit"]
    logs = db.query(AIUsageLog).order_by(AIUsageLog.created_at.desc()).limit(100).all()
    return {
        "enabled": cfg["enabled"],
        "provider": "ollama",
        "base_url": cfg["base_url"],
        "model": cfg["model"],
        "paid_provider": cfg["paid"],
        "total_calls": int(calls or 0),
        "total_tokens": int((p_tok or 0) + (c_tok or 0)),
        "estimated_spend": round(spend_f, 4),
        "budget_limit": budget,
        "remaining_budget": round(max(0.0, budget - spend_f), 4),
        "budget_exceeded": spend_f >= budget,
        "by_status": by_status,
        "by_purpose": by_purpose,
        "logs": [
            {
                "id": log.id,
                "created_at": iso_z(log.created_at),
                "purpose": log.purpose,
                "model": log.model,
                "prompt_tokens": log.prompt_tokens,
                "completion_tokens": log.completion_tokens,
                "estimated_cost": log.estimated_cost,
                "status": log.status,
                "detail": log.detail,
            }
            for log in logs
        ],
    }


@router.get("/ai/status")
def ai_status(db: Session = Depends(get_db), username: str = AdminUser):
    import httpx as _httpx

    cfg = ollama_client.effective_config(db)
    reachable = False
    models: list[str] = []
    try:
        headers = {"Authorization": f"Bearer {cfg['api_key']}"} if cfg["api_key"] else {}
        resp = _httpx.get(f"{cfg['base_url']}/api/tags", timeout=4, headers=headers)
        reachable = resp.status_code == 200
        if reachable:
            models = [m.get("name", "") for m in resp.json().get("models", [])][:20]
    except Exception:
        reachable = False
    spend = ollama_client.current_spend(db)
    budget = get_float(db, "ai_budget_limit", 0) or cfg["budget_limit"]
    return {
        "provider": "ollama",
        "base_url": cfg["base_url"],
        "api_base_url": cfg.get("api_base_url", ""),
        "model": cfg["model"],
        "reachable": reachable,
        "models": models,
        "enabled": cfg["enabled"],
        "paid_provider": cfg["paid"],
        "api_key_set": cfg["api_key_set"],
        "estimated_spend": round(spend, 4),
        "budget_limit": budget,
        "remaining_budget": round(max(0.0, budget - spend), 4),
    }


# ---------------------------------------------------------------- config


@router.get("/config")
def get_config(db: Session = Depends(get_db), username: str = AdminUser):
    cfg = ollama_client.effective_config(db)
    values = {key: get_setting(db, key) for key in EDITABLE if key != "ollama_api_key"}
    values["ollama_api_key"] = ""  # never echo the key back
    return {
        "values": values,
        "api_key_set": cfg["api_key_set"],
        "effective": {**cfg, "api_key": "", "api_key_set": cfg["api_key_set"]},
    }


@router.put("/config")
def update_config(payload: schemas.ConfigUpdateIn, db: Session = Depends(get_db), username: str = AdminUser):
    updates = payload.model_dump(exclude_none=True)
    for key, value in updates.items():
        if key not in EDITABLE:
            continue
        if key == "ai_enabled":
            set_setting(db, key, "true" if value else "false")
        elif key == "ollama_base_url":
            set_setting(db, key, str(value).strip().rstrip("/"))
        elif key == "ollama_api_key":
            key_value = str(value).strip()
            if key_value == "(keep current)":
                continue  # unchanged
            set_setting(db, key, key_value)  # empty string clears the key
        else:
            set_setting(db, key, str(value))
    db.commit()
    return {"ok": True, "updated": [k for k in updates.keys() if k != "ollama_api_key" or updates[k] != "(keep current)"]}
