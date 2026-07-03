import { Job, ProcessingMode, OutputMode, SourceType, SystemProfile } from '../core/types';
import { v4 as uuidv4 } from 'uuid';
import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const DB_PATH = path.join(process.cwd(), 'jobs.db');

function openDb(): Database.Database {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id          TEXT PRIMARY KEY,
      data        TEXT NOT NULL,
      created_at  INTEGER NOT NULL DEFAULT (unixepoch())
    )
  `);
  return db;
}

const _db = openDb();

// On startup, reset any jobs that were 'running' when the process died — they
// never completed, so mark them failed so the caller can decide to retry.
_db.prepare(
  `UPDATE jobs SET data = json_set(data, '$.status', 'failed', '$.currentStep', 'Interrupted by restart')
   WHERE json_extract(data, '$.status') = 'running'`
).run();

function save(job: Job): void {
  _db.prepare('INSERT OR REPLACE INTO jobs (id, data) VALUES (?, ?)').run(job.id, JSON.stringify(job));
}

function load(id: string): Job | undefined {
  const row = _db.prepare('SELECT data FROM jobs WHERE id = ?').get(id) as { data: string } | undefined;
  return row ? JSON.parse(row.data) : undefined;
}

export class JobManager {
  createJob(options: {
    initialStep?: string;
    mode?: ProcessingMode;
    outputMode?: OutputMode;
    sourceType?: SourceType;
    hardware?: SystemProfile;
    inputVideoPath?: string;
    outputDir?: string;
  } = {}): Job {
    const id = uuidv4();
    const job: Job = {
      id,
      status: 'pending',
      progress: 0,
      currentStep: options.initialStep || 'Initializing',
      isCancelled: false,
      ...(options.mode !== undefined && { mode: options.mode }),
      ...(options.outputMode !== undefined && { outputMode: options.outputMode }),
      ...(options.sourceType !== undefined && { sourceType: options.sourceType }),
      ...(options.inputVideoPath !== undefined && { inputVideoPath: options.inputVideoPath }),
      ...(options.outputDir !== undefined && { outputDir: options.outputDir }),
      ...(options.hardware !== undefined && { hardware: options.hardware }),
    };
    save(job);
    return job;
  }

  getJob(id: string): Job | undefined {
    return load(id);
  }

  updateJob(id: string, updates: Partial<Job>): Job | undefined {
    const job = load(id);
    if (!job) return undefined;
    const updatedJob = { ...job, ...updates };
    save(updatedJob);
    return updatedJob;
  }

  cancelJob(id: string): boolean {
    const job = load(id);
    if (!job) return false;
    save({ ...job, isCancelled: true });
    return true;
  }

  completeJob(id: string): Job | undefined {
    return this.updateJob(id, { status: 'completed', progress: 100 });
  }

  failJob(id: string): Job | undefined {
    return this.updateJob(id, { status: 'failed' });
  }

  getAllJobs(): Job[] {
    const rows = _db.prepare('SELECT data FROM jobs ORDER BY created_at DESC').all() as { data: string }[];
    return rows.map(r => JSON.parse(r.data));
  }
}
