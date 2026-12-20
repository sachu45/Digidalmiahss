import { Navigate, Route, Routes } from "react-router-dom";
import AdminLogin from "./pages/admin/AdminLogin";
import Dashboard from "./pages/admin/Dashboard";
import Questions from "./pages/admin/Questions";
import AnswerKey from "./pages/admin/AnswerKey";
import StudentResults from "./pages/admin/StudentResults";
import AIUsage from "./pages/admin/AIUsage";
import ExamConfig from "./pages/admin/ExamConfig";
import Welcome from "./pages/student/Welcome";
import Exam from "./pages/student/Exam";
import ExamWarning from "./pages/student/ExamWarning";
import ExamComplete from "./pages/student/ExamComplete";
import StudentReportPage from "./pages/student/StudentReport";

export default function App() {
  return (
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
  );
}

