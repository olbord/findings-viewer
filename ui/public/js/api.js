// Thin client for the read-only API (api/README.md).
// nginx proxies /api/* to the api container, so requests are same-origin.

const BASE = '/api';

export class ApiError extends Error {
  constructor(message, status, details = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    /** @type {string[]} */
    this.details = details;
  }
}

function describeDetail(detail) {
  if (typeof detail === 'string') return detail;
  const path = Array.isArray(detail?.params?.issue?.path) ? detail.params.issue.path.join('.') : detail?.instancePath?.replace(/^\//, '');
  const message = detail?.message ?? JSON.stringify(detail);
  return path ? `${path}: ${message}` : message;
}

async function get(path, params, signal) {
  const query = params ? params.toString() : '';
  let res;
  try {
    res = await fetch(`${BASE}${path}${query ? `?${query}` : ''}`, { headers: { Accept: 'application/json' }, signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError('Could not reach the API', 0);
  }

  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status >= 502 && res.status <= 504) throw new ApiError(`The API is unavailable (HTTP ${res.status})`, res.status);
    const details = Array.isArray(body?.details) ? body.details.map(describeDetail) : [];
    throw new ApiError(body?.message ?? `Request failed (HTTP ${res.status})`, res.status, details);
  }
  return body;
}

/** GET /cases is paged (max 100); the case filter needs all of them */
async function allCases() {
  const limit = 100;
  const cases = [];
  for (let offset = 0; ; offset += limit) {
    const page = await get('/cases', new URLSearchParams({ limit: String(limit), offset: String(offset) }));
    cases.push(...page);
    if (page.length < limit) return cases;
  }
}

export const api = {
  locales: () => get('/locales'),
  entityTypes: () => get('/entity-types'),
  reliabilityTypes: () => get('/reliability-types'),
  noteTemplates: (locale) => get('/note-templates', new URLSearchParams({ locale })),
  allCases,
  findings: (params, signal) => get('/findings', params, signal),
  facets: (params, signal) => get('/findings/facets', params, signal),
};
