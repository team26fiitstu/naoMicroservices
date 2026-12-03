import { lazy, Suspense } from "react";
import { Routes, Route, Navigate, useSearchParams } from "react-router-dom";
import MainPage from "@/pages/mainPage";
import ExercisePage from "@/pages/exercisePage";
import ExercisesPage from "@/pages/exercisesPage";
import VoicePage from "@/pages/voicePage";
import { SideNav } from "@/components/layout/sideNav";
import { BottomNav } from "@/components/layout/bottomNav";

// graph pages bring React Flow, loaded only when opened
const ChoreographiesPage = lazy(() => import("@/pages/choreographiesPage"));
const ChoreographyPage = lazy(() => import("@/pages/choreographyPage"));
const RobotPage = lazy(() => import("@/pages/robotPage"));

// old editor links /edit?id= lead to exercise page
function EditRedirect() {
  const id = useSearchParams()[0].get("id");
  return <Navigate to={id ? `/exercises/${encodeURIComponent(id)}` : "/exercises"} replace />;
}

function App() {
  return (
    <div className="min-h-screen flex md:gap-(--layout-gap) md:p-(--layout-gap)">
      <SideNav />
      <div className="flex-1 flex flex-col min-w-0">
        <Suspense>
          <Routes>
            <Route path="/" element={<MainPage />} />
            <Route path="/robot" element={<RobotPage />} />
            <Route path="/voice" element={<VoicePage />} />
            <Route path="/exercises" element={<ExercisesPage />} />
            <Route path="/exercises/:id" element={<ExercisePage />} />
            <Route path="/edit" element={<EditRedirect />} />
            <Route path="/upload" element={<Navigate to="/exercises" replace />} />
            <Route path="/choreographies" element={<ChoreographiesPage />} />
            <Route path="/choreographies/:id" element={<ChoreographyPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </div>
      <BottomNav />
    </div>
  );
}

export default App;
