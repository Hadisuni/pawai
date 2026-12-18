#!/usr/bin/env node
// `npm run crm:check` proves that CRM_API_URL, CRM_API_KEY and
// CRM_ORGANIZATION_ID work together, WITHOUT creating anything: it makes one
// read-only request (GET /api/contacts, one row) and reports, in plain words,
// whether the address, the key or the organization id is the problem.
//
// It reads the variables from the environment, and from .env.local in the
// folder it is run in (the environment wins), so the key never has to be
// typed on a command line. It prints a contact COUNT at most, never a
// contact, and never the key.
//
//   read -s CRM_API_KEY && export CRM_API_KEY      # paste the key; nothing is echoed
//   CRM_API_URL=https://crm.example.com CRM_ORGANIZATION_ID=<id> npm run crm:check
//
// If only CRM_ORGANIZATION_ID is missing, it asks the CRM which organization
// the key belongs to (GET /api/organizations) and prints that id, so nobody has
// to hunt for it in the CRM's screens.
//
// Exit code: 0 works, 1 the CRM said no or could not be reached, 2 the
// variables themselves are missing or malformed.

const API_KEY_PATTERN = /^crm_[A-Za-z0-9_-]+$/;
const ORGANIZATION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const REQUEST_TIMEOUT_MS = 10_000;
const EXIT_CRM_PROBLEM = 1;
const EXIT_SETUP_PROBLEM = 2;

/** Each problem is [headline, ...hints]: the headline gets a mark, the hints are indented under it. */
function fail(problems, exitCode) {
  for (const [headline, ...hints] of problems) {
    console.error(`✗ ${headline}`);
    for (const hint of hints) console.error(`  ${hint}`);
  }
  process.exitCode = exitCode;
}

function loadLocalEnvFile() {
  try {
    process.loadEnvFile('.env.local');
  } catch (err) {
    if (err?.code === 'ENOENT') return true;
    fail([['.env.local exists but could not be read. Fix it or remove it.']], EXIT_SETUP_PROBLEM);
    return false;
  }
  return true;
}

/** The origin of the CRM address, or null for anything but a bare https (or local http) address. */
function originOf(raw) {
  try {
    const url = new URL(raw);
    const localHttp = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
    if (url.protocol !== 'https:' && !localHttp) return null;
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** The settings, or the problems with them. Problems name variables, never values. */
function readSettings(env) {
  const rawUrl = (env.CRM_API_URL ?? '').trim();
  const apiKey = (env.CRM_API_KEY ?? '').trim();
  const organizationId = (env.CRM_ORGANIZATION_ID ?? '').trim();
  const baseUrl = rawUrl ? originOf(rawUrl) : null;
  const problems = [];

  if (!rawUrl) problems.push('CRM_API_URL is not set');
  else if (!baseUrl) problems.push('CRM_API_URL must be the CRM address only, like https://crm.example.com');
  if (!apiKey) problems.push('CRM_API_KEY is not set');
  else if (!API_KEY_PATTERN.test(apiKey)) problems.push('CRM_API_KEY must be a CRM API key (it starts with "crm_")');
  if (!organizationId) problems.push('CRM_ORGANIZATION_ID is not set');
  else if (!ORGANIZATION_ID_PATTERN.test(organizationId)) {
    problems.push('CRM_ORGANIZATION_ID does not look like an organization id (use the id, not the short name)');
  }
  // Only the organization id is missing: the key itself can say which organization(s) it belongs to.
  const lookup = problems.length === 1 && organizationId === '';
  return { problems, lookup, baseUrl, apiKey, organizationId };
}

function explainNetworkError(err, baseUrl) {
  const code = err?.cause?.code ?? err?.code;
  const where = `Could not reach the CRM at ${baseUrl}`;
  if (err?.name === 'TimeoutError') return [`${where}: no answer within ${REQUEST_TIMEOUT_MS / 1000} seconds. Try again.`];
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return [
      `${where}: that name does not exist in DNS (yet).`,
      'If it is a new address, add its DNS record at the domain registrar and wait a few minutes; until then use the address the CRM already answers on.',
    ];
  }
  if (code === 'ECONNREFUSED') return [`${where}: nothing is listening there.`];
  return [`${where}${code ? ` (${code})` : ''}. Check CRM_API_URL and the network.`];
}

function explainStatus(status) {
  if (status >= 300 && status < 400) {
    return [
      `The CRM answered with a redirect (HTTP ${status}). The key is never sent to a redirect target.`,
      'Set CRM_API_URL to the final address (check www / non-www and http / https).',
    ];
  }
  if (status === 401) {
    return [
      'The CRM rejected the API key (it is wrong, revoked or expired).',
      'Create a new key for the PAWai organization, from the CRM project:  npm run api-key -- create --org <pawai-slug> --name "PAWai site"',
    ];
  }
  if (status === 403) {
    return [
      'The key is valid but has no access to this organization.',
      'CRM_ORGANIZATION_ID is probably wrong (use the id, not the slug), or the key was created for another organization.',
    ];
  }
  if (status === 400) return ['The CRM did not accept the request (HTTP 400): CRM_ORGANIZATION_ID is probably malformed.'];
  if (status === 404) return ['The CRM answered HTTP 404 for /api/contacts: CRM_API_URL does not point at the CRM.'];
  return [`The CRM had an error (HTTP ${status}). Try again in a minute; if it persists the CRM itself needs attention.`];
}

async function countOf(response) {
  try {
    const body = await response.json();
    return typeof body?.data?.total === 'number' ? body.data.total : null;
  } catch {
    return null;
  }
}

/** Control characters out of anything the CRM sent back, so it cannot steer the terminal. */
function plain(value) {
  return String(value).replace(/[\u0000-\u001f\u007f]/g, ' ');
}

/** With a valid key but no CRM_ORGANIZATION_ID: print the id(s) of the organization(s) the key belongs to. */
async function listOrganizations(baseUrl, apiKey) {
  let response;
  try {
    response = await fetch(`${baseUrl}/api/organizations`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    fail([explainNetworkError(err, baseUrl)], EXIT_CRM_PROBLEM);
    return;
  }
  if (response.status !== 200) {
    fail([explainStatus(response.status)], EXIT_CRM_PROBLEM);
    return;
  }
  let items = [];
  try {
    const body = await response.json();
    items = Array.isArray(body?.data) ? body.data : [];
  } catch {
    /* an unreadable body counts as an empty list */
  }
  const organizations = items.filter((item) => typeof item?.id === 'string' && typeof item?.name === 'string');
  if (organizations.length === 0) {
    console.error('✗ This key belongs to no organization.');
    return;
  }
  console.error('  This key belongs to (copy the id of the PAWai organization):');
  for (const { id, name, slug } of organizations) {
    const short = typeof slug === 'string' ? ` (${plain(slug)})` : '';
    console.error(`    ${plain(name)}${short}:  CRM_ORGANIZATION_ID=${plain(id)}`);
  }
}

async function main() {
  if (!loadLocalEnvFile()) return;
  const { problems, lookup, baseUrl, apiKey, organizationId } = readSettings(process.env);
  if (problems.length > 0) {
    fail(problems.map((problem) => [problem]), EXIT_SETUP_PROBLEM);
    if (lookup) await listOrganizations(baseUrl, apiKey);
    return;
  }

  let response;
  try {
    response = await fetch(`${baseUrl}/api/contacts?organizationId=${encodeURIComponent(organizationId)}&pageSize=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    fail([explainNetworkError(err, baseUrl)], EXIT_CRM_PROBLEM);
    return;
  }

  if (response.status !== 200) {
    fail([explainStatus(response.status)], EXIT_CRM_PROBLEM);
    return;
  }
  const total = await countOf(response);
  const count = total === null ? '' : ` (${total} contact${total === 1 ? '' : 's'} so far)`;
  console.log(`✓ The CRM at ${baseUrl} accepted the key for this organization${count}.`);
  console.log('  PAWai can create contacts there. Nothing was created by this check.');
}

await main();
