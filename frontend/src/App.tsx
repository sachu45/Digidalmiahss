import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Exam from "./pages/student/Exam";
import ExamComplete from "./pages/student/ExamComplete";
import ExamWarning from "./pages/student/ExamWarning";
import Welcome from "./pages/student/Welcome";

// The examination itself is one bundle, so nothing has to be downloaded in the
// middle of a test. Everything a student does not need is loaded on demand.
const StudentReportPage = lazy(() => import("./pages/student/StudentReport"));
const AdminLogin = lazy(() => import("./pages/admin/AdminLogin"));
const Dashboard = lazy(() => import("./pages/admin/Dashboard"));
const Questions = lazy(() => import("./pages/admin/Questions"));
const AnswerKey = lazy(() => import("./pages/admin/AnswerKey"));
const StudentResults = lazy(() => import("./pages/admin/StudentResults"));
const AIUsage = lazy(() => import("./pages/admin/AIUsage"));
const ExamConfig = lazy(() => import("./pages/admin/ExamConfig"));

export default function App() {
  return (
    <Suspense fallback={<div className="p-10 text-center text-sm text-muted">Loading…</div>}>
      <Routes>
        {/* Student examination flow */}
        <Route path="/" element={<Welcome />} />
        <Route path="/select" element={<ExamWarning />} />
        <Route path="/warning" element={<ExamWarning />} />
        <Route path="/exam" element={<Exam />} />
        <Route path="/complete" element={<ExamComplete />} />
        <Route path="/report" element={<StudentReportPage />} />

        {/* Admin console */}
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/admin" element={<Dashboard />} />
        <Route path="/admin/questions" element={<Questions />} />
        <Route path="/admin/answer-key" element={<AnswerKey />} />
        <Route path="/admin/results" element={<StudentResults />} />
        <Route path="/admin/ai" element={<AIUsage />} />
        <Route path="/admin/config" element={<ExamConfig />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
