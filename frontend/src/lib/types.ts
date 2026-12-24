export type Difficulty = string;

export interface Option {
  id: number;
  label: string;
  text: string;
  is_correct?: boolean;
}

export interface ExamQuestion {
  id: number;
  display_number: string;
  text: string;
  topic: string;
  marks: number;
  options: Option[]; // is_correct is only present once the question is answered
  explanation?: string;
}

/** Category of the paper, stored in the database. Selects the visual theme. */
export type SubjectCode = "ACC" | "COM";

export const EXAM_COMBOS: { key: string; label: string }[] = [
  { key: "11th-commerce-english", label: "11th Commerce (English)" },
  { key: "11th-commerce-tamil", label: "11th Commerce (Tamil)" },
  { key: "12th-commerce-english", label: "12th Commerce (English)" },
  { key: "12th-commerce-tamil", label: "12th Commerce (Tamil)" },
  { key: "11th-accountancy-english", label: "11th Accountancy (English)" },
  { key: "11th-accountancy-tamil", label: "11th Accountancy (Tamil)" },
  { key: "12th-accountancy-english", label: "12th Accountancy (English)" },
  { key: "12th-accountancy-tamil", label: "12th Accountancy (Tamil)" },
];

export interface SessionInfo {
  token: string;
  student_name: string;
  class_subject: string;
  language: string;
  status: "active" | "submitted";
  started_at: string | null;
  expires_at: string | null;
  submitted_at: string | null;
  auto_submitted: boolean;
  answered_count: number;
  total_questions: number;
  remaining_seconds: number | null;
  duration_minutes: number;
  exam_title: string;
  exam_subject: string;
  subject_code: SubjectCode;
}

export interface ExamInfo {
  available: boolean;
  combos: Record<
    string,
    { title: string; subject?: string; subject_code: SubjectCode; question_count: number; duration_minutes?: number | null }
  >;
  valid_keys: string[];
}

export interface ReportSummary {
  subject_code: SubjectCode;
  session_token: string;
  student_name: string;
  exam_title: string;
  class_subject: string;
  language: string;
  submitted_at: string | null;
  total_questions: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  total_marks: number;
  marks_obtained: number;
  percentage: number;
  accuracy: number;
  duration_seconds: number;
  performance_level: string;
}

export interface QuestionAnalysisRow {
  question_id: number;
  display_number: string;
  question: string;
  topic: string;
  marks: number;
  student_label: string | null;
  student_text: string | null;
  correct_label: string | null;
  correct_text: string | null;
  result: "correct" | "incorrect" | "unanswered" | "key_missing";
}

export interface TopicStat {
  topic: string;
  correct: number;
  total: number;
  accuracy: number;
}

export interface FullReport extends ReportSummary {
  exam_id: number;
  exam_date: string;
  exam_subject: string;
  class_subject: string;
  language: string;
  standard: string;
  section: string;
  key_missing: number;
  strong_topics: TopicStat[];
  weak_topics: TopicStat[];
  question_analysis: QuestionAnalysisRow[];
}

export interface AdminQuestion {
  id: number;
  display_number: string;
  text: string;
  topic: string;
  marks: number;
  explanation: string;
  source: string;
  options: (Option & { is_correct: boolean })[];
}

export interface AdminExam {
  id: number;
  title: string;
  status: string;
  subject?: string;
  class_subject?: string;
  language?: string;
  duration_minutes?: number | null;
  paper_filename?: string;
  question_count?: number;
  missing_keys?: number;
}

export interface KeyEntry {
  id: number;
  question_number: string;
  answer_label: string;
  source: string;
  matched_question_id: number | null;
  matched_question: string | null;
}

export interface StudentRow {
  session_id: number;
  name: string;
  standard: string;
  section: string;
  class_subject: string;
  language: string;
  exam_title: string;
  exam_date: string;
  status: "active" | "submitted";
  auto_submitted: boolean;
  started_at: string | null;
  submitted_at: string | null;
  report: {
    total_questions: number;
    score: number;
    total_marks: number;
    percentage: number;
    correct: number;
    incorrect: number;
    unanswered: number;
    key_missing: number;
    performance_level: string;
  } | null;
}

export interface AiUsageData {
  enabled: boolean;
  provider: string;
  base_url: string;
  model: string;
  paid_provider: boolean;
  total_calls: number;
  total_tokens: number;
  estimated_spend: number;
  budget_limit: number;
  remaining_budget: number;
  budget_exceeded: boolean;
  by_status: Record<string, number>;
  by_purpose: { purpose: string; calls: number; tokens: number; cost: number }[];
  logs: {
    id: number;
    created_at: string;
    purpose: string;
    model: string;
    prompt_tokens: number;
    completion_tokens: number;
    estimated_cost: number;
    status: string;
    detail: string;
  }[];
}

export interface AiStatus {
  provider: string;
  base_url: string;
  model: string;
  reachable: boolean;
  models: string[];
  enabled: boolean;
  paid_provider: boolean;
  estimated_spend: number;
  budget_limit: number;
  remaining_budget: number;
}

export interface UploadIssue {
  number: string;
  code: string;
  blocking: boolean;
  message: string;
}

export interface UploadResult {
  exam_id: number;
  title: string;
  question_count: number;
  warnings: string[];
  answer_key: { entries?: number; matched?: number; unmatched?: number; unmatched_numbers?: string[] };
  timings_ms: { parse: number; database: number };
  report: {
    found: number;
    saved: number;
    verified: number;
    options_saved: number;
    with_answer: number;
    skipped_duplicates: number;
    needs_attention: string[];
    issues: UploadIssue[];
  };
}
