"""Profile of the extraction pipeline (local)."""
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, "backend")
import time

from app.services.extract import (
    extract_text_from_docx,
    parse_answer_key_text,
    parse_mcq_text,
    split_paper_and_key,
)

for name in [
    "sample_data/12th_Accountancy_English_98_MCQs.docx",
    "sample_data/12th_Accountancy_Tamil_98_MCQs.docx",
]:
    t0 = time.perf_counter()
    text = extract_text_from_docx(name)
    t1 = time.perf_counter()
    paper, key = split_paper_and_key(text)
    qs, warnings = parse_mcq_text(paper)
    t2 = time.perf_counter()
    entries = parse_answer_key_text(key)
    t3 = time.perf_counter()
    print(
        f"{name.split('/')[-1]}: docx={1000*(t1-t0):.0f}ms split+parse={1000*(t2-t1):.0f}ms "
        f"key={1000*(t3-t2):.0f}ms -> {len(qs)} questions, complete={sum(1 for q in qs if len(q.options)>=2)}"
    )
