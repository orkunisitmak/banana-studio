/** In-memory jobs, so a download keeps going and stays visible when the
 * settings panel closes. A restart simply lets the person start again. */
export const jobs = new Map();
export const jobKey = (type, id) => `${type}:${id}`;
const publicJob = job => ({ key: job.key, type: job.type, id: job.id, label: job.label, state: job.state, status: job.status,
  completed: job.completed, total: job.total, bytesPerSecond: Math.round(job.bytesPerSecond), error: job.error, finishedAt: job.finishedAt });
export const downloadList = () => [...jobs.values()].map(publicJob);
export const busyJob = type => [...jobs.values()].find(job => job.type === type && job.state === 'downloading');

export function startJob(type, id, label, total = 0) {
  const job = { key: jobKey(type, id), type, id, label, state: 'downloading', status: 'Starting…', completed: 0, total, bytesPerSecond: 0,
    error: '', finishedAt: null, controller: new AbortController(), sample: { time: Date.now(), bytes: 0 } };
  jobs.set(job.key, job);
  return job;
}
/** A smoothed transfer rate gives the list a steady speed and time left. */
export function progress(job, completed) {
  job.completed = job.total ? Math.min(job.total, completed) : completed;
  const now = Date.now(), seconds = (now - job.sample.time) / 1000;
  if (seconds < 1) return;
  const rate = Math.max(0, (job.completed - job.sample.bytes) / seconds);
  job.bytesPerSecond = job.bytesPerSecond ? job.bytesPerSecond * 0.7 + rate * 0.3 : rate;
  job.sample = { time: now, bytes: job.completed };
}
export function finishJob(job, error) {
  job.finishedAt = Date.now(); job.bytesPerSecond = 0;
  if (!error) { job.state = 'done'; job.status = 'Installed'; job.completed = job.total; return; }
  job.state = job.controller.signal.aborted ? 'cancelled' : 'failed';
  job.status = job.state === 'cancelled' ? 'Cancelled' : 'Failed';
  job.error = job.state === 'cancelled' ? '' : String(error?.message || 'The download failed.').slice(0, 300);
}
