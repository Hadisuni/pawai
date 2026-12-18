// The three variables that switch on forwarding PAWai leads to the SUNAI CRM:
//
//   CRM_API_URL          the CRM's address, origin only (https://crm.example.com)
//   CRM_API_KEY          an API key issued for the PAWai organization (crm_...)
//   CRM_ORGANIZATION_ID  that organization's id (NOT its slug)
//
// Three outcomes, because they mean different things to whoever runs the site:
//
//   off      none of the three is set. The integration was never switched on
//            (previews, local development). Not an error.
//   ready    all three are present and well formed.
//   invalid  some are set, or one is malformed. That is a mistake somebody
//            has to hear about. The problems name VARIABLES, never values:
//            the key is a secret and must not travel into a log line.

export interface CrmConfig {
  /** The CRM's origin, without a trailing slash or any path. */
  baseUrl: string;
  apiKey: string;
  organizationId: string;
}

export type CrmConfigState =
  | { state: 'off' }
  | { state: 'ready'; config: CrmConfig }
  | { state: 'invalid'; problems: string[] };

// The CRM issues keys as "crm_" + base64url, so this is exact, and it keeps a
// stray space or newline out of the Authorization header.
const API_KEY_PATTERN = /^crm_[A-Za-z0-9_-]+$/;
const ORGANIZATION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function clean(value: string | undefined): string {
  return (value ?? '').trim();
}

/** The origin of a CRM address, or null when it is anything other than a bare https (or local http) address. */
function parseBaseUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const localHttp = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !localHttp) return null;
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
  return url.origin;
}

export function readCrmConfig(env: Record<string, string | undefined> = process.env): CrmConfigState {
  const rawUrl = clean(env.CRM_API_URL);
  const apiKey = clean(env.CRM_API_KEY);
  const organizationId = clean(env.CRM_ORGANIZATION_ID);
  if (!rawUrl && !apiKey && !organizationId) return { state: 'off' };

  const problems: string[] = [];
  const baseUrl = rawUrl ? parseBaseUrl(rawUrl) : null;
  if (!rawUrl) problems.push('CRM_API_URL is not set');
  else if (!baseUrl) problems.push('CRM_API_URL must be the CRM address only, like https://crm.example.com');

  if (!apiKey) problems.push('CRM_API_KEY is not set');
  else if (!API_KEY_PATTERN.test(apiKey)) problems.push('CRM_API_KEY must be a CRM API key (it starts with "crm_")');

  if (!organizationId) problems.push('CRM_ORGANIZATION_ID is not set');
  else if (!ORGANIZATION_ID_PATTERN.test(organizationId)) problems.push('CRM_ORGANIZATION_ID does not look like an organization id');

  if (problems.length > 0 || !baseUrl) return { state: 'invalid', problems };
  return { state: 'ready', config: { baseUrl, apiKey, organizationId } };
}
