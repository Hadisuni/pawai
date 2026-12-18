import { runAfterResponse } from './afterResponse';
import { readCrmConfig, type CrmConfig } from './crmConfig';
import { buildCrmBody, type CrmSubmission } from './crmPayload';
import { logError, logInfo } from './log';

// Delivery of one PAWai lead to the SUNAI CRM: a single authenticated POST to
// <CRM>/api/contacts, sent in the background of the request that produced the
// lead. The visitor never waits for it and never learns how it went.
//
// Retries are safe because the CRM upserts on (organization, externalId), and
// are limited to failures a second try can fix: the network, a timeout, 429
// and 5xx. A 401/403/400 will fail the same way again, so it is reported
// once and left for a human; a redirect is never followed (the key must not
// be sent to another host).
//
// There is no replay queue: a lead the CRM could not take (it was down for
// more than a couple of seconds) is logged, and still reaches the Sheet
// through the n8n pipeline. docs/CRM_INTEGRATION.md says so.

const SCOPE = 'crm';
const REQUEST_TIMEOUT_MS = 4000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 400;
const REF_LENGTH = 8;
const MAX_ISSUE_PATHS = 10;
// Paths and codes come from the CRM's reply; only plain identifiers are kept,
// so nothing that echoes visitor input can slip into a log line.
const ISSUE_PATH_PATTERN = /^[A-Za-z0-9_.-]{1,80}$/;
const ERROR_CODE_PATTERN = /^[A-Z_]{3,40}$/;
const SYSTEM_CODE_PATTERN = /^[A-Z0-9_]{3,40}$/;

export type CrmOutcome =
  | { ok: true; status: number; created: boolean; attempts: number }
  | { ok: false; reason: 'http'; status: number; code?: string; issuePaths?: string[]; attempts: number }
  | { ok: false; reason: 'redirect'; status: number; attempts: number }
  | { ok: false; reason: 'network'; errorCode?: string; attempts: number }
  | { ok: false; reason: 'timeout' | 'internal'; attempts: number };

export interface DeliverOptions {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

type Failure = Extract<CrmOutcome, { ok: false }>;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function nameOf(err: unknown): string | undefined {
  return isRecord(err) && typeof err.name === 'string' ? err.name : undefined;
}

/** The short system code of a failed fetch (ENOTFOUND, ECONNREFUSED, ...): how a missing DNS record shows up. */
function systemCodeOf(err: unknown): string | undefined {
  if (!isRecord(err)) return undefined;
  for (const candidate of [err, err.cause]) {
    const code = isRecord(candidate) ? candidate.code : undefined;
    if (typeof code === 'string' && SYSTEM_CODE_PATTERN.test(code)) return code;
  }
  return undefined;
}

function failureOf(err: unknown, attempts: number): Failure {
  const name = nameOf(err);
  if (name === 'TimeoutError' || name === 'AbortError') return { ok: false, reason: 'timeout', attempts };
  const errorCode = systemCodeOf(err);
  return { ok: false, reason: 'network', ...(errorCode ? { errorCode } : {}), attempts };
}

function issuePathsOf(issues: unknown): string[] {
  if (!Array.isArray(issues)) return [];
  const paths = issues.flatMap((issue) => {
    const raw = isRecord(issue) ? issue.path : undefined;
    const path = Array.isArray(raw) ? raw.join('.') : raw;
    return typeof path === 'string' && ISSUE_PATH_PATTERN.test(path) ? [path] : [];
  });
  return paths.slice(0, MAX_ISSUE_PATHS);
}

/** The error code and the names of the offending fields from the CRM's reply, never its free text. */
async function readErrorDetail(response: Response): Promise<{ code?: string; issuePaths?: string[] }> {
  try {
    const parsed: unknown = await response.json();
    const error = isRecord(parsed) ? parsed.error : undefined;
    if (!isRecord(error)) return {};
    const code = typeof error.code === 'string' && ERROR_CODE_PATTERN.test(error.code) ? error.code : undefined;
    const issuePaths = issuePathsOf(error.issues);
    return { ...(code ? { code } : {}), ...(issuePaths.length > 0 ? { issuePaths } : {}) };
  } catch {
    return {};
  }
}

async function outcomeOf(response: Response, attempts: number): Promise<CrmOutcome> {
  if ((response.status >= 300 && response.status < 400) || response.type === 'opaqueredirect') {
    return { ok: false, reason: 'redirect', status: response.status, attempts };
  }
  if (response.ok) return { ok: true, status: response.status, created: response.status === 201, attempts };
  return { ok: false, reason: 'http', status: response.status, ...(await readErrorDetail(response)), attempts };
}

function isRetryable(failure: Failure): boolean {
  if (failure.reason === 'network' || failure.reason === 'timeout') return true;
  return failure.reason === 'http' && (failure.status === 429 || failure.status >= 500);
}

async function attemptOnce(
  doFetch: typeof fetch,
  config: CrmConfig,
  body: string,
  attempts: number,
  timeoutMs: number,
): Promise<CrmOutcome> {
  let response: Response;
  try {
    response = await doFetch(`${config.baseUrl}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    return failureOf(err, attempts);
  }
  return outcomeOf(response, attempts);
}

async function sendWithRetry(config: CrmConfig, submission: CrmSubmission, options: DeliverOptions): Promise<CrmOutcome> {
  // Built once: a retry is byte-for-byte the first request.
  const body = JSON.stringify(buildCrmBody(submission, config.organizationId));
  const doFetch = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  let outcome = await attemptOnce(doFetch, config, body, 1, timeoutMs);
  for (let attempt = 2; attempt <= MAX_ATTEMPTS && !outcome.ok && isRetryable(outcome); attempt++) {
    await sleep(RETRY_DELAY_MS);
    outcome = await attemptOnce(doFetch, config, body, attempt, timeoutMs);
  }
  return outcome;
}

/** One line per delivery, naming the kind and a short reference, never the visitor, the key or the organization. */
function report(submission: CrmSubmission, outcome: CrmOutcome): void {
  const identity = { kind: submission.kind, ref: submission.submissionId.slice(0, REF_LENGTH) };
  if (outcome.ok) {
    logInfo(SCOPE, 'contact delivered to the CRM', { ...identity, status: outcome.status, created: outcome.created, attempts: outcome.attempts });
    return;
  }
  logError(SCOPE, 'delivery to the CRM failed', undefined, { ...identity, ...outcome });
}

/** Delivers one lead. Never throws: the caller has already answered the visitor. */
export async function deliverToCrm(config: CrmConfig, submission: CrmSubmission, options: DeliverOptions = {}): Promise<CrmOutcome> {
  let outcome: CrmOutcome = { ok: false, reason: 'internal', attempts: 0 };
  try {
    outcome = await sendWithRetry(config, submission, options);
  } catch {
    // keeps the internal outcome: nothing here may carry visitor data into a log
  }
  try {
    report(submission, outcome);
  } catch {
    // a logging problem must not turn into a delivery problem
  }
  return outcome;
}

/**
 * Hands one accepted lead to the CRM in the background of the current
 * request. Call it only for a submission the route has accepted (valid, not
 * rate limited); it does nothing and costs nothing while the CRM variables
 * are unset, and never throws.
 */
export function scheduleCrmDelivery(submission: CrmSubmission): void {
  try {
    const state = readCrmConfig();
    if (state.state === 'off') {
      logInfo(SCOPE, 'skipped: the CRM variables are not set', { kind: submission.kind });
      return;
    }
    if (state.state === 'invalid') {
      logError(SCOPE, 'skipped: the CRM settings are invalid', undefined, { kind: submission.kind, problems: state.problems });
      return;
    }
    runAfterResponse(() => deliverToCrm(state.config, submission));
  } catch (err) {
    logError(SCOPE, 'could not schedule the CRM delivery', undefined, { kind: submission.kind, error: nameOf(err) ?? typeof err });
  }
}
