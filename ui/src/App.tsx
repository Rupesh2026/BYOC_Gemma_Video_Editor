import { useState, useCallback } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { Sidebar } from './components/Sidebar';
import { JobMonitor } from './components/JobMonitor';
import { Library } from './pages/Library';
import { VideoDetail } from './pages/VideoDetail';
import { VlogLibrary } from './pages/VlogLibrary';
import { VlogEditor } from './pages/VlogEditor';
import { useJobSocket } from './hooks/useJobSocket';

export default function App() {
  const [libraryRefresh, setLibraryRefresh] = useState(0);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const onJobComplete = useCallback(() => {
    setLibraryRefresh(n => n + 1);
  }, []);

  const { latestJob, dismissJob } = useJobSocket(onJobComplete);

  return (
    <BrowserRouter>
      <div className="flex min-h-screen">
        <Sidebar 
          isCollapsed={isSidebarCollapsed} 
          onToggle={(collapsed) => setIsSidebarCollapsed(collapsed)} 
        />
        <main className={`flex-1 min-h-screen overflow-y-auto transition-all duration-300 bg-[#0f0f11] ${isSidebarCollapsed ? 'ml-[60px]' : 'ml-[220px]'}`}>
          <Routes>
            <Route path="/" element={<Library refreshSignal={libraryRefresh} />} />
            <Route path="/video/:id" element={<VideoDetail onJobStarted={() => {}} />} />
            <Route path="/vlogs" element={<VlogLibrary />} />
            <Route path="/vlogs/:id" element={<VlogEditor />} />
          </Routes>
        </main>
      </div>

      {/* Global job monitor */}
      <AnimatePresence>
        {latestJob && (
          <JobMonitor
            key={latestJob.jobId}
            job={latestJob}
            onDismiss={() => dismissJob(latestJob.jobId)}
          />
        )}
      </AnimatePresence>
    </BrowserRouter>
  );
}
