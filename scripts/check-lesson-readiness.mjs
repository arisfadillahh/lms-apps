// Run hourly under flock from the active release using node --env-file=.env.
if (!process.env.CRON_SECRET) throw new Error('Missing cron secret');
const response = await fetch('http://127.0.0.1:3005/api/cron/lesson-readiness', {
  method: 'POST',
  redirect: 'error',
  headers: { Authorization: 'Bearer ' + process.env.CRON_SECRET },
  signal: AbortSignal.timeout(45 * 60000),
});
if (!response.ok) throw new Error('Lesson check failed with HTTP ' + response.status);
console.log(new Date().toISOString(), await response.json());
