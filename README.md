# AI-Powered MCQ Examination Platform

A complete, self-contained online MCQ examination platform with a Coursera-style
student experience, an authenticated admin console, deterministic answer-key
evaluation, individual PDF reports, and an optional Ollama AI assist layer with
hard budget enforcement.

Built and verified against the real sample paper `sample_data/11th_Commerce_154_Shuffled_MCQs.docx`
(154 questions; its embedded teacher answer key is auto-detected and matched).

## Architecture

```
mcq-exam-platform/
├── backend/                  # Python FastAPI + SQLAlchemy + SQLite
│   ├── app/
│   │   ├── main.py           # App assembly, static frontend serving
│   │   ├── config.py         # Environment configuration
│   │   ├── db.py             # Engine/session (SQLite now, PostgreSQL-ready)
│   │   ├── models.py         # Exams, questions, options, keys, sessions, reports, AI logs
│   │   ├── schemas.py        # Pydantic request models
│   │   ├── security.py       # Admin HMAC bearer tokens
│   │   ├── settings.py       # DB-backed key/value settings
│   │   ├── routers/
│   │   │   ├── public.py     # Student exam API
│   │   │   └── admin.py      # Admin API (upload, questions, keys, publish, reports, config)
│   │   └── services/
│   │       ├── extract.py    # Deterministic PDF/DOCX/TXT/image-text parser
│       ├── tabular.py    # XLSX/CSV reader
│       ├── paper_import.py # Validation, atomic storage, read-back verification
│   │       ├── ollama_client.py  # All AI calls (server-side, logged, budget-guarded)
│   │       ├── scoring.py    # Deterministic evaluation + report serialization
│   │       └── report_pdf.py # ReportLab PDF export
│   └── run_backend.py
├── frontend/                 # React + TypeScript + Vite + Tailwind + lucide-react
│   └── src/{pages,components,lib}
├── sample_data/              # The real 154-question commerce paper used in testing
├── scripts/e2e_test.py       # Live smoke test
└── .env.example              # Environment configuration template
```

## Quick start (Windows)

Prerequisites: Python 3.11+, Node 18+.

### 1. Backend

```bat
cd mcq-exam-platform\backend
pip install -r requirements.txt
python run_backend.py
```

Serving on http://localhost:8000 — the built frontend (if `frontend/dist` exists)
is served from the same port, with SPA fallback.

### 2. Frontend

Development (hot reload, proxies `/api` to :8000):

```bat
cd mcq-exam-platform\frontend
npm install
npm run dev        # http://localhost:5173
```

Production build (served by the backend on :8000):

```bat
npm run build
```

## Admin login

Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` as environment variables. Only a local
development run falls back to `admin` / `admin123`; a hosted instance without
them refuses logins. Credentials changed on the login page are stored hashed in
the database and take priority over the environment.

## Workflow

### Admin
1. Log in at `/admin/login` (admins only — all `/api/admin` routes require a token).
2. **Questions**: pick the **class/subject**, **medium** and timer, then upload the
   file. Supported: **XLSX, CSV** (one question per row; headings Question,
   Option A–D, Answer, optional Explanation, Topic, Marks, No), **DOCX, PDF with
   real text, TXT** (`1.` / `Q1.` / `1)` questions and `(a)`, `A.`, `1)`, `(3)`
   or `(அ) (ஆ) (இ) (ஈ)` options, plus an answer key section or `Answer: b` lines).
   Scanned PDFs, `.doc` and `.xls` are rejected with an explanation.
   Each upload is stored completely or not at all, read back from the database
   and compared with the file; the report lists found, saved and verified
   questions and every problem. Review, then **Publish**.
3. **Answer Key**: import a key file (`1. (b)`, `1 - c`, `1 b 2 d 3 a` …) or set
   correct options per question directly — this is the authoritative scoring source.
4. **Examination Config**: timer minutes per difficulty, marks per question,
   Ollama connection, cost rates, hard AI budget (default $5).
5. **Student Results**: searchable/filterable list; view the full report, download
   PDF, or print.
6. **AI Usage**: connection status, call/token totals, estimated spend vs budget,
   per-purpose breakdown, and the full call log.

### Student
1. **Register**: full name + one dropdown with the 8 class/subject–medium options
   (11th/12th Commerce & Accountancy × English/Tamil). Combos without a published
   paper are shown as unavailable.
2. **Warning page**: exam summary (question count, timer, rules) — the student
   clicks **Confirm**; only then does the countdown start.
3. **All questions** of the uploaded paper are served — there are no
   Easy/Medium/Hard levels any more. Selecting an option gives **instant
   on-spot feedback** (green ✓ correct / red ✗ incorrect with the right answer
   shown). Mark-for-review, navigator, autosave and refresh-resume still work.
4. Submit → deterministic evaluation → completion screen → permanent report
   (student info, summary, question analysis, insights) with PDF and print.

## What the phone does, and what the server keeps

| On the student's phone | On the server |
|---|---|
| The app itself (`frontend/public/sw.js`): opens and reloads without a connection | The clock and the deadline |
| The paper, downloaded once from the CDN (`/api/public/paper/...`, no answers in it) | The answer key: checking each answer |
| Order of the options, timer display, question list, place in the exam | The final score and the stored report |
| Answers, marks and verdicts so far; unsent answers are re-sent automatically | One small reply (`/state`) when the exam is opened again |
| Name, standard and section for the next exam; the last report | |

The key is deliberately not sent to the phone: anybody could read it there. The
address of a paper contains a signature and changes whenever a question is
edited (`exams.content_version`), so nobody keeps an outdated copy. The browser
side lives in `frontend/src/lib/phoneStore.ts` and `answerSync.ts`.

## Key guarantees

- **Scoring never uses AI.** Correctness is decided exclusively by the stored
  answer key (deterministic comparison of stored option IDs).
- **AI never breaks the exam.** Every call is optional, logged, and degrades to
  offline heuristics on failure.
- **Budget enforcement.** The estimated spend (computed from configurable
  per-1k-token rates, including an infra rate for hosting, since local inference
  is not free) is tracked per call. Paid providers (non-localhost endpoints or
  keyed proxies) are hard-blocked once spend reaches the configured limit
  (default **$5**), and the block is logged.
- **The answer key stays on the server** until a question has been answered.
- **Uploads are atomic**: a failed upload leaves the previous draft untouched.
- **Answers survive bad connections**: they are kept on the phone and re-sent
  until the server confirms; submission carries anything still unsent.
- **No duplicate submissions**: submitting twice returns the same stored report;
  post-submission answers are locked.
- **Duplicate question numbers** in papers are preserved with suffixes
  (e.g. `12.2`) and flagged in the upload warnings.

## Environment configuration

Copy `.env.example` and adjust, or set the variables directly:

| Variable | Default | Purpose |
|----------|---------|---------|
| `DATABASE_URL` | `sqlite:///./backend/data/exam.db` | SQLite now; point at PostgreSQL later |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | local development only | Admin login |
| `SECRET_KEY` | random per machine | Signs admin tokens; set a fixed random value when hosted |
| `UPLOAD_BATCH_SIZE` | `100` | Questions per INSERT statement |
| `MAX_UPLOAD_MB` | `20` (capped at 4 on Vercel) | Upload limit |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama endpoint (backend-only) |
| `OLLAMA_MODEL` | `llama3.2` | Text model for classification |
| `OLLAMA_VISION_MODEL` | `llava` | Image OCR model |
| `OLLAMA_API_KEY` | *(empty)* | Only for remote/proxied endpoints |
| `AI_BUDGET_LIMIT_USD` | `5.0` | Hard spend cap for paid providers |
| `OLLAMA_INPUT_COST_PER_1K` / `...OUTPUT...` / `INFRA_COST_PER_1K` | `0` | Cost rates for spend estimation |

## Database

SQLite tables: `exams`, `questions`, `question_options`, `answer_key_entries`,
`exam_sessions`, `student_answers`, `student_reports`, `ai_usage_logs`,
`settings` — all linked by foreign keys with proper relationships. The ORM layer
(SQLAlchemy 2.x) works unchanged against PostgreSQL via `DATABASE_URL`.

## Hosted architecture (production)

| Piece | Host | Notes |
|---|---|---|
| Frontend | **Vercel** (repo root `vercel.json`, static Vite build, SPA fallback) | Set env `VITE_API_URL` to the backend URL before build |
| API + exam logic | **Render** (Python) using `render.yaml` blueprint | start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`, health path `/api/health` |
| Database | **Supabase PostgreSQL** | set `DATABASE_URL` in the Render env (transaction pooler URI recommended) |

Env vars on Render: `DATABASE_URL`, `SECRET_KEY`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, optional `OLLAMA_API_KEY`.
On Vercel: `VITE_API_URL` = the Render service URL (e.g. `https://digidalmia-mcq-api.onrender.com`).

Any Python host works with the same commands (Railway/Koyeb/Fly: build `pip install -r requirements.txt`, start `uvicorn app.main:app --host 0.0.0.0 --port $PORT`). `CORS_ORIGINS` defaults to `*` — restrict it to the Vercel domain in production.

## Testing

```bash
cd backend && pip install pytest && python -m pytest tests    # temporary SQLite
TEST_DATABASE_URL=postgresql://user@localhost/empty_db python -m pytest tests

cd frontend && npm run typecheck && npm test                   # components
BASE=http://127.0.0.1:8000 ADMIN_USERNAME=… ADMIN_PASSWORD=… npm run e2e   # Chrome

python scripts/e2e_test.py https://your-site                   # live smoke test
```

The first three never touch real data (the browser test uploads and publishes
papers: use a test instance). Results and known limits: `docs/QA_REPORT.md`.
