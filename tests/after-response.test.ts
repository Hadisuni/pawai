import { beforeEach, describe, expect, it, vi } from 'vitest';

// runAfterResponse(task): the CRM write must not delay the visitor's answer,
// but a serverless function that has already answered can be frozen before a
// loose promise finishes. So the task starts at once (overlapping the n8n
// call) and is handed to Next's after() so the platform keeps the invocation
// alive until it settles. It must never throw or reject, whatever the task
// does and wherever it is called from (tests and scripts have no request).

const afterMock = vi.hoisted(() => vi.fn());
vi.mock('next/server', () => ({ after: afterMock }));

import { runAfterResponse } from '@/lib/server/afterResponse';

let logged: string[] = [];
beforeEach(() => {
  afterMock.mockReset();
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => void logged.push(String(line)));
});

/** The callback that was handed to after(), as the platform would call it. */
function registered(): () => Promise<unknown> {
  expect(afterMock).toHaveBeenCalledTimes(1);
  return afterMock.mock.calls[0][0] as () => Promise<unknown>;
}

describe('runAfterResponse', () => {
  it('starts the task straight away, not only once the response has gone out', () => {
    const task = vi.fn(async () => {});
    runAfterResponse(task);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('keeps the request alive until the task has finished', async () => {
    let finish: () => void = () => {};
    runAfterResponse(() => new Promise<void>((resolve) => (finish = resolve)));

    let settled = false;
    const waiting = registered()().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    finish();
    await waiting;
    expect(settled).toBe(true);
  });

  it('logs a failing task without its message and never rejects what the platform waits on', async () => {
    runAfterResponse(async () => {
      throw new Error('secret.person@example.com');
    });
    await expect(registered()()).resolves.toBeUndefined();
    expect(logged).toHaveLength(1);
    expect(JSON.parse(logged[0])).toMatchObject({ level: 'error', scope: 'after' });
    expect(logged[0]).not.toContain('secret.person');
  });

  it('treats a task that throws before returning a promise the same way', async () => {
    runAfterResponse((() => {
      throw new Error('sync failure');
    }) as () => Promise<unknown>);
    await expect(registered()()).resolves.toBeUndefined();
    expect(logged).toHaveLength(1);
  });

  it('outside a request (after() refuses) the task still runs and nothing is thrown', async () => {
    afterMock.mockImplementation(() => {
      throw new Error('`after` was called outside a request scope.');
    });
    const task = vi.fn(async () => {});
    expect(() => runAfterResponse(task)).not.toThrow();
    expect(task).toHaveBeenCalledTimes(1);
  });
});
