"""Generate a 10-question mock MCQ paper with an embedded answer key."""
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
import docx

QUESTIONS = [
    ("Which data structure uses FIFO order?", ["Stack", "Queue", "Tree", "Graph"], "Queue"),
    ("What is the capital of Tamil Nadu?", ["Chennai", "Coimbatore", "Madurai", "Salem"], "Chennai"),
    ("2 × 15 = ?", ["25", "35", "30", "20"], "30"),
    ("Which planet is known as the Red Planet?", ["Venus", "Mars", "Jupiter", "Mercury"], "Mars"),
    ("The process of photosynthesis requires", ["Oxygen", "Sunlight", "Nitrogen", "Argon"], "Sunlight"),
    ("Who wrote the National Anthem of India?", ["Tagore", "Bharathiyar", "Gandhi", "Nehru"], "Tagore"),
    ("HTML stands for", ["Hyper Tool Multi Language", "High Text Machine Language", "HyperText Markup Language", "Home Tool Markup Language"], "HyperText Markup Language"),
    ("Which of these is a prime number?", ["21", "27", "31", "33"], "31"),
    ("Water boils at (at sea level)", ["90 °C", "100 °C", "110 °C", "80 °C"], "100 °C"),
    ("How many days are there in a leap year?", ["364", "365", "366", "367"], "366"),
]

LABELS = "abcd"
doc = docx.Document()
doc.add_paragraph("MOCK TEST PAPER – DEMO VERIFICATION (10 QUESTIONS)")
doc.add_paragraph("Subject: General Knowledge / Mixed | Marks: 10 x 1 = 10")
doc.add_paragraph("Instructions: Choose the correct answer. The answer key is given on the last page.")

key_lines = []
for i, (question, options, correct_text) in enumerate(QUESTIONS, start=1):
    doc.add_paragraph(f"{i}. {question}")
    correct_key_label = next(
        LABELS[j] for j, option_text in enumerate(options) if option_text == correct_text
    )
    for j, option_text in enumerate(options):
        doc.add_paragraph(f"({LABELS[j]}) {option_text}")
    key_lines.append(f"{i} | ({correct_key_label})")

doc.add_paragraph("ANSWER KEY")
doc.add_paragraph("  |  ".join(key_lines))
doc.save("sample_data/Mock_10_Questions.docx")
print("mock paper written: sample_data/Mock_10_Questions.docx")
print("key:", "  |  ".join(key_lines))
