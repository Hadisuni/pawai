import { after } from 'next/server';
import { logError } from './log';

/**
 * Runs `task` in the background of the current request, so it never delays
 * the visitor's answer, while still telling the platform to keep the
 * invocation alive until it has settled (a serverless function that has
 * already responded can be frozen before a loose promise finishes).
 *
 * The task starts NOW, not after the response: the CRM write then overlaps
 * with the n8n call the route is already making. It is best-effort by
 * design (Next documents after() as unretried and bounded by the route's
 * maxDuration), which is why a delivery retries itself.
 *
 * Never throws and never rejects, whatever the task does and wherever it is
 * called from. A failure is logged by name only: the task's message could
 * carry the very visitor data that must stay out of the logs.
 */
export function runAfterResponse(task: () => Promise<unknown>): void {
  const running = (async () => {
    try {
      await task();
    } catch (err) {
      logError('after', 'background task failed', undefined, { error: err instanceof Error ? err.name : typeof err });
    }
  })();

  try {
    after(() => running);
  } catch {
    // Not inside a request (a test, a script): the task simply runs on.
  }
}
