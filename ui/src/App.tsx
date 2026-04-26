import { useState, useCallback } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { Sidebar } from './components/Sidebar';
import { JobMonitor } from './components/JobMonitor';
import { Library } from './pages/Library';
import { VideoDetail } from './pages/VideoDetail';
import { useJobSocket } from './hooks/useJobSocket';

export default function App() {
  const [libraryRefresh, setLibraryRefresh] = useState(0);

  const onJobComplete = useCallback(() => {
    setLibraryRefresh(n => n + 1);
  }, []);

  const { latestJob, dismissJob } = useJobSocket(onJobComplete);

  return (
    <BrowserRouter>
      <div className="flex min-h-screen">
        <Sidebar />
        <main className="ml-[220px] flex-1 min-h-screen overflow-y-auto">
          <Routes>
            <Route path="/" element={<Library refreshSignal={libraryRefresh} />} />
            <Route path="/video/:id" element={<VideoDetail onJobStarted={() => {}} />} />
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
