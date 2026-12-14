// Search state <-> page URL <-> API query params.
// The page URL uses the API's own parameter names, except that the observed
// dates are plain YYYY-MM-DD days (converted to local-time ISO instants for the API).

/** Filters given as repeated params (?entityType=ip&entityType=domain) */
export const LIST_FILTERS = ['caseStatus', 'caseId', 'entityType', 'reliabilityType', 'noteTemplate', 'noteParameter'];
const SCALAR_FILTERS = ['q', 'hasNotes', 'entityId', 'entityName', 'sourceUrl', 'observedFrom', 'observedTo'];

/** API limit per list filter (MAX_LIST_FILTER_VALUES in api/src/schemas/finding.ts) */
export const MAX_LIST_VALUES = 20;

export const SORTS = ['observedAt', 'findingCode', 'caseCode', 'entityName', 'entityType', 'reliability'];
export const PAGE_SIZES = [25, 50, 100];
const DEFAULT_VIEW = { locale: 'en', sort: 'observedAt', order: 'desc', limit: 50, offset: 0 };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function emptyFilters() {
  return {
    q: '',
    caseStatus: [],
    caseId: [],
    entityType: [],
    reliabilityType: [],
    noteTemplate: [],
    noteParameter: [],
    hasNotes: '',
    entityId: '',
    entityName: '',
    sourceUrl: '',
    observedFrom: '',
    observedTo: '',
  };
}

export function defaultView() {
  return { ...DEFAULT_VIEW };
}

/** Parses the page URL; anything malformed falls back to its default */
export function readUrl(search) {
  const p = new URLSearchParams(search);
  const filters = emptyFilters();

  for (const key of LIST_FILTERS) filters[key] = [...new Set(p.getAll(key).map((v) => v.trim()).filter(Boolean))];
  for (const key of SCALAR_FILTERS) filters[key] = (p.get(key) ?? '').trim();

  if (!['true', 'false'].includes(filters.hasNotes)) filters.hasNotes = '';
  if (!/^\d+$/.test(filters.entityId)) filters.entityId = '';
  if (!DAY.test(filters.observedFrom)) filters.observedFrom = '';
  if (!DAY.test(filters.observedTo)) filters.observedTo = '';
  filters.caseId = filters.caseId.filter((id) => /^\d+$/.test(id));

  const view = defaultView();
  if (p.get('locale')) view.locale = p.get('locale');
  if (SORTS.includes(p.get('sort'))) view.sort = p.get('sort');
  if (['asc', 'desc'].includes(p.get('order'))) view.order = p.get('order');
  const limit = Number(p.get('limit'));
  if (PAGE_SIZES.includes(limit)) view.limit = limit;
  const offset = Number(p.get('offset'));
  if (Number.isInteger(offset) && offset > 0) view.offset = offset;

  return { filters, view };
}

function appendFilters(params, filters, { isoDates }) {
  for (const key of SCALAR_FILTERS) {
    const value = filters[key].trim();
    if (!value) continue;
    if (isoDates && key === 'observedFrom') params.set(key, localDay(value, 0, 0, 0, 0).toISOString());
    else if (isoDates && key === 'observedTo') params.set(key, localDay(value, 23, 59, 59, 999).toISOString());
    else params.set(key, value);
  }
  for (const key of LIST_FILTERS) for (const value of filters[key]) params.append(key, value);
  return params;
}

/** Query string for the page URL; view settings only when not the default */
export function toUrlParams(filters, view) {
  const params = appendFilters(new URLSearchParams(), filters, { isoDates: false });
  for (const [key, value] of Object.entries(view)) {
    if (value !== DEFAULT_VIEW[key]) params.set(key, String(value));
  }
  return params;
}

/** Params for GET /findings/facets */
export function toFacetParams(filters) {
  return appendFilters(new URLSearchParams(), filters, { isoDates: true });
}

/** Params for GET /findings */
export function toSearchParams(filters, view) {
  const params = toFacetParams(filters);
  for (const [key, value] of Object.entries(view)) params.set(key, String(value));
  return params;
}

/** Problems the API would reject with a 400, phrased for the form */
export function validateFilters(filters, labels) {
  const problems = [];
  if (filters.observedFrom && filters.observedTo && filters.observedFrom > filters.observedTo) {
    problems.push('"Observed from" must not be after "Observed to".');
  }
  for (const key of LIST_FILTERS) {
    if (filters[key].length > MAX_LIST_VALUES) {
      problems.push(`Select at most ${MAX_LIST_VALUES} values under "${labels[key] ?? key}".`);
    }
  }
  return problems;
}

export function isEmpty(filters) {
  return JSON.stringify(filters) === JSON.stringify(emptyFilters());
}

/** Start or end of a YYYY-MM-DD day in the browser's time zone */
function localDay(day, ...time) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, ...time);
}
