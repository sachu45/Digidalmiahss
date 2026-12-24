# QA report — visual update, upload engine, mobile exam

Every number below was measured on 24 December 2026, on a local PostgreSQL
database and installed Google Chrome. Nothing was estimated.

## 1. Baseline: what the previous version did

| Area | Observed before | Now |
|---|---|---|
| Upload | Every upload also left an empty draft, which blocked the next upload (409) | One transaction, one paper |
| Upload | A bad file with "Replace draft" deleted the old draft first | The file is read before anything is touched |
| Upload | Damaged Word file: server error 500 | Clear message, nothing changed |
| Upload | On SQLite every upload failed ("database is locked") | Works |
| Parser | `(a) 5.5 months` lost option A and created an option E | Correct |
| Parser | `1.What…` found nothing; options `1)`–`4)` became questions; "Answer:" lines were glued to option D; the words "answer key" in a question cut the paper off; Tamil key headings were not recognised | Correct |
| Exam | The correct option was in the page data before answering | Sent only after answering |
| Exam | Opening an exam after time was up: server error 500 | Submitted and shown |
| Exam | A lost connection lost answers, and could drop the running exam from the home page | Kept on the phone and re-sent |
| Exam | 28 px question buttons; no layout for 200+ questions on phones | 44 px or larger, with filters |
| Hosting | Without a database URL (every Vercel preview) the server crashed at start | Previews run on a throw-away database |
| Admin | Only the newest paper could be edited | Any paper can be selected |

## 2. Upload engine

Formats: **XLSX, CSV, DOCX, PDF with real text, TXT**. Not supported: scanned
PDFs, `.doc`, `.xls`; pictures inside a paper are reported, not imported.
"Difficulty" does not exist in this product; such a column is reported as ignored.

For each size the paper was uploaded through the API, read back through the API
and compared field by field (number, text, options, correct answer) with the source.

| Questions | 10 | 50 | 100 | 200 | 250 | 500 |
|---|---|---|---|---|---|---|
| Found / stored / read back identical, all five formats | 10 | 50 | 100 | 200 | 250 | 500 |
| Missing / unintended duplicates | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| XLSX: parse + database (ms) | 353 + 19 | 31 + 85 | 41 + 136 | 70 + 265 | 101 + 520 | 169 + 625 |
| DOCX (ms) | 263 + 816 | 50 + 75 | 64 + 170 | 118 + 293 | 105 + 437 | 241 + 587 |
| PDF (ms) | 275 + 655 | 324 + 65 | 687 + 166 | 1348 + 250 | 2000 + 391 | 3721 + 849 |

500 is the largest size tested. Small first uploads include start-up time, and
"database" includes removing the paper that is being replaced.

The school's own papers: 154 of 154 commerce questions (153 keyed; question 138
has no key in the file), 98 of 98 accountancy questions in English and Tamil, all keyed.

Messy files (missing text, options or keys, wrong keys, duplicates, gaps in the
numbering, damaged files, a database failure in the middle, four simultaneous
taps on Upload) are covered by `backend/tests/test_upload.py`.

## 3. Automated tests

| Suite | Result |
|---|---|
| Backend on PostgreSQL | 133 passed |
| Backend on SQLite | 129 passed, 4 PostgreSQL-only tests skipped |
| Frontend components (Vitest) | 28 passed |
| Type check and production build | passed |
| Chrome: 11 screen setups — 360×640, 360×740, 375×667, 390×844 (both themes), 412×915, 430×932, 740×360, 820×1180, 1440×900 (both themes) | passed |
| Same Chrome suite with the frontend served by the Vercel preview and the API by local PostgreSQL (previews have a separate throwaway database per server instance) | passed |
| API and CDN of the preview, `scripts/e2e_test.py --exam` | passed; second download of a paper came from the CDN |
| Chrome: complete ACC exam, 250 questions, and COM exam, 220 questions, with offline periods, reload while offline and submission while offline | passed, scores as expected |
| 60 simultaneous students, 20 answers each without pause | 1,441 requests, 0 errors, 0 lost answers, median 443 ms; the server sent 0.5 MB instead of 6.2 MB with the previous loading method |
| Upgrade of a database written by the previous version | all existing rows unchanged |

Production was checked after release with `scripts/e2e_test.py --exam` and in Chrome at
360×740 (ACC) and 1440×900 (COM): pages, database, themes, answering, a dropped
connection, reload, submission, score and PDF. Uploading was not repeated there.

The browser test fails on sideways scrolling, controls outside the screen, touch
targets under 44 px, console errors and failed requests. The COM exam ran with a
4× slower processor and a 1.6 Mbit/s, 150 ms connection.

The project has no ESLint configuration; TypeScript and pyflakes were used.

## 4. Known limits

- The first selected option is final. This is an existing product rule and was kept.
- Phones were emulated in Chrome; no physical Android device was used.
- An exam that has been opened once keeps working offline and can be reloaded
  offline, but verdicts need a connection (the key stays on the server) and answers that arrive after time is up are not counted.
- PDF reports use a Latin font: Tamil letters and ₹ do not display in them. The
  on-screen report shows them correctly.
- Login throttling is counted per server instance.
