import { api } from './api.js';
import { byId, h, replaceChildren } from './dom.js';
import {
  LIST_FILTERS,
  PAGE_SIZES,
  defaultView,
  emptyFilters,
  isEmpty,
  readUrl,
  toFacetParams,
  toSearchParams,
  toUrlParams,
  validateFilters,
} from './query.js';
import {
  CASE_STATUSES,
  FILTER_LABELS,
  OptionList,
  RELIABILITY_NOT_SET,
  caseStatusLabel,
  countMap,
  entityTypeLabel,
  hasNotesLabel,
  parameterLabel,
  renderChips,
  renderError,
  renderRows,
  renderSortHeaders,
  summaryText,
  templateLabel,
} from './render.js';

const TEXT_DEBOUNCE_MS = 300;

/** Sorts that start ascending when first picked; the rest start descending */
const ASCENDING_FIRST = new Set(['findingCode', 'caseCode', 'entityName', 'entityType']);

const el = {
  searchForm: byId('search-form'),
  locale: byId('locale'),
  filters: byId('filters'),
  clearFilters: byId('clear-filters'),
  caseSearch: byId('case-search'),
  noteParameter: byId('opts-noteParameter'),
  error: byId('error'),
  chips: byId('chips'),
  summary: byId('summary'),
  pageSize: byId('page-size'),
  results: byId('results'),
  table: byId('results-table'),
  rows: byId('rows'),
  empty: byId('empty'),
  emptyClear: byId('empty-clear'),
  pager: byId('pager'),
  prev: byId('prev'),
  next: byId('next'),
  pageInfo: byId('page-info'),
};

/** Free-text / date filters and their inputs */
const textInputs = {
  q: byId('q'),
  entityName: byId('entity-name'),
  sourceUrl: byId('source-url'),
  observedFrom: byId('observed-from'),
  observedTo: byId('observed-to'),
};

const lists = {
  entityType: new OptionList(byId('opts-entityType'), 'entityType'),
  reliabilityType: new OptionList(byId('opts-reliabilityType'), 'reliabilityType'),
  caseStatus: new OptionList(byId('opts-caseStatus'), 'caseStatus'),
  caseId: new OptionList(byId('opts-caseId'), 'caseId'),
  hasNotes: new OptionList(byId('opts-hasNotes'), 'hasNotes', { type: 'radio' }),
  noteTemplate: new OptionList(byId('opts-noteTemplate'), 'noteTemplate'),
};
/** noteParameter options, one group per parameter key */
const parameterGroups = new Map(); // parameterKey -> { group: HTMLElement, list: OptionList }

const state = {
  lookups: { locales: [], entityTypes: [], reliabilityTypes: [], noteTemplates: [], cases: [] },
  filters: emptyFilters(),
  view: defaultView(),
  findings: [],
  /** Last GET /findings/facets response; null until loaded */
  facets: null,
  /** Facets must be (re)loaded on the next refresh */
  facetsStale: true,
  loading: false,
  error: null,
  /** entityId -> name, for the entity filter chip */
  entityNames: new Map(),
};

let findingsRequest = null;
let facetsRequest = null;
let lastRequestKey = null;

// ---------------------------------------------------------------------------
// Start-up
// ---------------------------------------------------------------------------

async function start() {
  ({ filters: state.filters, view: state.view } = readUrl(location.search));
  bindEvents();
  await loadLookups();
}

async function loadLookups() {
  state.error = null;
  renderError(el.error, null);
  el.summary.textContent = 'Loading…';
  try {
    const [locales, entityTypes, reliabilityTypes, cases] = await Promise.all([
      api.locales(),
      api.entityTypes(),
      api.reliabilityTypes(),
      api.allCases(),
    ]);
    if (!locales.some((l) => l.localeCode === state.view.locale)) state.view.locale = locales[0]?.localeCode ?? 'en';
    const noteTemplates = await api.noteTemplates(state.view.locale);
    Object.assign(state.lookups, { locales, entityTypes, reliabilityTypes, cases, noteTemplates });
  } catch (err) {
    el.summary.textContent = '';
    renderError(el.error, { message: 'Could not load the filter options.', details: [err.message], retry: loadLookups });
    return;
  }

  buildOptions();
  dropUnknownValues();
  refresh();
}

function buildOptions() {
  const { locales, entityTypes, reliabilityTypes, cases } = state.lookups;

  replaceChildren(el.locale, locales.map((l) => h('option', { value: l.localeCode }, l.localeName)));
  replaceChildren(el.pageSize, PAGE_SIZES.map((n) => h('option', { value: String(n) }, String(n))));

  lists.entityType.set(entityTypes.map((t) => ({ value: t.entityTypeName, label: entityTypeLabel(t.entityTypeName) })));
  lists.reliabilityType.set([
    ...reliabilityTypes.map((r) => ({ value: r.reliabilityCode, label: r.reliabilityName, title: r.description })),
    { value: RELIABILITY_NOT_SET, label: 'Not set', title: 'No reliability recorded' },
  ]);
  lists.caseStatus.set(CASE_STATUSES.map((s) => ({ value: s, label: caseStatusLabel(s) })));
  lists.caseId.set(
    [...cases]
      .sort((a, b) => a.caseCode.localeCompare(b.caseCode, undefined, { numeric: true }))
      .map((c) => ({ value: String(c.caseId), label: c.caseCode, hint: c.title ?? undefined, title: c.title ?? undefined })),
  );
  lists.hasNotes.set(['', 'true', 'false'].map((v) => ({ value: v, label: hasNotesLabel(v) })));
  buildNoteOptions();
}

/** Note template and parameter options; their labels depend on the locale */
function buildNoteOptions() {
  const templates = state.lookups.noteTemplates;
  lists.noteTemplate.set(templates.map((t) => ({ value: t.noteKey, label: templateLabel(t), title: t.noteKey })));

  // A parameter's values belong to the parameter, so any template's copy will do
  const parameters = new Map();
  for (const t of templates) for (const p of t.parameters) if (!parameters.has(p.parameterKey)) parameters.set(p.parameterKey, p);

  parameterGroups.clear();
  replaceChildren(
    el.noteParameter,
    [...parameters.values()].map((p) => {
      const options = h('div', { class: 'options' });
      const group = h('div', { class: 'param-group' }, h('h3', { class: 'options-heading' }, parameterLabel(p.parameterKey)), options);
      const list = new OptionList(options, 'noteParameter');
      list.set(
        p.values.map((v) => ({
          value: `${p.parameterKey}:${v.valueCode}`,
          label: v.entityTypeName ? entityTypeLabel(v.entityTypeName) : v.valueCode,
        })),
      );
      parameterGroups.set(p.parameterKey, { group, list });
      return group;
    }),
  );
}

/** Drops values from the URL that no option exists for (typos, stale links) */
function dropUnknownValues() {
  for (const key of LIST_FILTERS) {
    state.filters[key] = state.filters[key].filter((value) => optionLabel(key, value) !== undefined);
  }
  pruneNoteParameters();
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

function bindEvents() {
  const timers = new Map();
  const applyText = (key) => {
    clearTimeout(timers.get(key));
    if (state.filters[key] === textInputs[key].value) return;
    state.filters[key] = textInputs[key].value;
    filtersChanged();
  };

  for (const [key, input] of Object.entries(textInputs)) {
    if (input.type === 'date') {
      input.addEventListener('change', () => applyText(key));
    } else {
      input.addEventListener('input', () => {
        clearTimeout(timers.get(key));
        timers.set(key, setTimeout(() => applyText(key), TEXT_DEBOUNCE_MS));
      });
    }
  }

  el.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    applyText('q');
  });

  // Every checkbox/radio in the sidebar carries data-filter
  el.filters.addEventListener('change', (e) => {
    const input = e.target;
    const key = input.dataset?.filter;
    if (!key) return;
    if (key === 'hasNotes') {
      state.filters.hasNotes = input.value;
    } else {
      const values = state.filters[key].filter((v) => v !== input.value);
      state.filters[key] = input.checked ? [...values, input.value] : values;
    }
    filtersChanged();
  });

  el.caseSearch.addEventListener('input', () => lists.caseId.search(el.caseSearch.value));

  const clearAll = () => {
    state.filters = emptyFilters();
    filtersChanged();
  };
  el.clearFilters.addEventListener('click', clearAll);
  el.emptyClear.addEventListener('click', clearAll);

  el.locale.addEventListener('change', async () => {
    state.view.locale = el.locale.value;
    try {
      state.lookups.noteTemplates = await api.noteTemplates(state.view.locale);
      buildNoteOptions();
    } catch (err) {
      renderError(el.error, { message: 'Could not load the note templates.', details: [err.message] });
    }
    refresh();
  });

  el.pageSize.addEventListener('change', () => {
    state.view.limit = Number(el.pageSize.value);
    state.view.offset = 0;
    refresh();
  });

  el.prev.addEventListener('click', () => goToOffset(state.view.offset - state.view.limit));
  el.next.addEventListener('click', () => goToOffset(state.view.offset + state.view.limit));

  for (const th of el.table.querySelectorAll('th[data-sort]')) {
    th.querySelector('button').addEventListener('click', () => {
      const sort = th.dataset.sort;
      if (state.view.sort === sort) {
        state.view.order = state.view.order === 'asc' ? 'desc' : 'asc';
      } else {
        state.view.sort = sort;
        state.view.order = ASCENDING_FIRST.has(sort) ? 'asc' : 'desc';
      }
      state.view.offset = 0;
      refresh();
    });
  }

  // "/" jumps to the search bar, unless already typing somewhere
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    textInputs.q.focus();
    textInputs.q.select();
  });
}

function filtersChanged() {
  state.view.offset = 0;
  state.facetsStale = true;
  pruneNoteParameters();
  refresh();
}

function goToOffset(offset) {
  state.view.offset = Math.max(0, offset);
  refresh();
  el.results.scrollIntoView({ block: 'start' });
}

/** Parameter keys the chosen note templates take (every key if none chosen) */
function availableParameterKeys() {
  const chosen = state.filters.noteTemplate;
  const templates = state.lookups.noteTemplates.filter((t) => chosen.length === 0 || chosen.includes(t.noteKey));
  return new Set(templates.flatMap((t) => t.parameters.map((p) => p.parameterKey)));
}

/** The API rejects parameters that none of the chosen templates take */
function pruneNoteParameters() {
  const available = availableParameterKeys();
  state.filters.noteParameter = state.filters.noteParameter.filter((v) => available.has(v.split(':')[0]));
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

async function refresh() {
  const problems = validateFilters(state.filters, FILTER_LABELS);
  history.replaceState(null, '', urlFor(state.filters, state.view));

  if (problems.length > 0) {
    findingsRequest?.abort();
    facetsRequest?.abort();
    lastRequestKey = null;
    Object.assign(state, { loading: false, findings: [], error: { message: 'Check the filters.', details: problems } });
    return render();
  }

  const withFacets = state.facetsStale || state.facets === null;
  const searchParams = toSearchParams(state.filters, state.view);
  const facetParams = toFacetParams(state.filters);

  // Skip identical requests (e.g. a trailing space typed into the search bar)
  const key = `${searchParams}|${withFacets ? facetParams : ''}`;
  if (key === lastRequestKey && !state.error) return render();
  lastRequestKey = key;

  findingsRequest?.abort();
  findingsRequest = new AbortController();
  if (withFacets) {
    facetsRequest?.abort();
    facetsRequest = new AbortController();
  }
  const findingsSignal = findingsRequest.signal;
  const facetsSignal = facetsRequest?.signal;

  state.loading = true;
  render();

  try {
    const [findings, facets] = await Promise.all([
      api.findings(searchParams, findingsSignal),
      withFacets ? api.facets(facetParams, facetsSignal) : null,
    ]);
    state.findings = findings;
    if (facets) {
      state.facets = facets;
      state.facetsStale = false;
    }
    state.error = null;
  } catch (err) {
    if (err.name === 'AbortError') return; // superseded by a newer refresh
    lastRequestKey = null;
    state.findings = [];
    state.error = { message: err.message, details: err.details, retry: refresh };
  }
  state.loading = false;

  // Past the last page (e.g. an old link): jump to the last page
  const total = state.facets?.total ?? 0;
  if (!state.error && state.findings.length === 0 && total > 0 && state.view.offset >= total) {
    state.view.offset = Math.floor((total - 1) / state.view.limit) * state.view.limit;
    return refresh();
  }
  render();
}

function urlFor(filters, view) {
  const query = toUrlParams(filters, view).toString();
  return `${location.pathname}${query ? `?${query}` : ''}`;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function render() {
  const { filters, view, findings, loading, error } = state;
  // Total comes with the facets; unknown while they're being reloaded
  const total = state.facetsStale ? null : (state.facets?.total ?? null);

  renderError(el.error, error);
  renderFilterControls();
  renderChips(el.chips, activeChips());

  el.results.setAttribute('aria-busy', String(loading));
  el.results.classList.toggle('is-loading', loading);
  el.summary.textContent = error
    ? ''
    : summaryText({ total, offset: view.offset, shown: loading ? view.limit : findings.length });

  renderRows(el.rows, findings, {
    caseStatus: (caseId) => state.lookups.cases.find((c) => c.caseId === caseId)?.status,
    onCase: (caseId) => {
      state.filters.caseId = [String(caseId)];
      filtersChanged();
    },
    onEntity: (entity) => {
      state.entityNames.set(String(entity.entityId), entity.entityName);
      state.filters.entityId = String(entity.entityId);
      filtersChanged();
    },
  });

  const noResults = !loading && !error && total === 0;
  el.empty.hidden = !noResults;
  el.table.hidden = noResults;
  el.clearFilters.disabled = isEmpty(filters);

  const pages = total ? Math.ceil(total / view.limit) : 0;
  el.pager.hidden = !total || pages <= 1;
  el.prev.disabled = loading || view.offset === 0;
  el.next.disabled = loading || view.offset + view.limit >= (total ?? 0);
  el.pageInfo.textContent = pages ? `Page ${Math.floor(view.offset / view.limit) + 1} of ${pages}` : '';

  renderSortHeaders(el.table, view);
}

/** Puts state into the form controls (inputs the user is typing in are left alone) */
function renderFilterControls() {
  const { filters, view } = state;
  for (const [key, input] of Object.entries(textInputs)) {
    if (document.activeElement !== input && input.value !== filters[key]) input.value = filters[key];
  }
  el.locale.value = view.locale;
  el.pageSize.value = String(view.limit);

  // Counts are only shown once they match the current filters
  const facets = state.facetsStale ? null : state.facets?.facets;
  lists.entityType.update(filters.entityType, facets && countMap(facets.entityType));
  lists.reliabilityType.update(filters.reliabilityType, facets && countMap(facets.reliabilityType));
  lists.caseStatus.update(filters.caseStatus, facets && countMap(facets.caseStatus));
  lists.caseId.update(filters.caseId, facets && countMap(facets.caseId, 'caseId'));
  lists.noteTemplate.update(filters.noteTemplate, facets && countMap(facets.noteTemplate));

  let hasNotesCounts = null;
  if (facets) {
    hasNotesCounts = countMap(facets.hasNotes);
    hasNotesCounts.set('', facets.hasNotes.reduce((sum, r) => sum + r.count, 0));
  }
  lists.hasNotes.update([filters.hasNotes], hasNotesCounts);

  const available = availableParameterKeys();
  const parameterCounts = facets && countMap(facets.noteParameter);
  for (const [key, { group, list }] of parameterGroups) {
    group.hidden = !available.has(key);
    list.update(filters.noteParameter, parameterCounts);
  }
}

function activeChips() {
  const f = state.filters;
  const chips = [];
  const add = (label, remove) =>
    chips.push({
      label,
      remove: () => {
        remove();
        filtersChanged();
      },
    });

  if (f.q.trim()) add(`Search: “${f.q.trim()}”`, () => (f.q = ''));
  for (const key of LIST_FILTERS) {
    for (const value of f[key]) {
      add(`${FILTER_LABELS[key]}: ${optionLabel(key, value) ?? value}`, () => (f[key] = f[key].filter((v) => v !== value)));
    }
  }
  if (f.hasNotes) add(hasNotesLabel(f.hasNotes), () => (f.hasNotes = ''));
  if (f.entityId) add(`${FILTER_LABELS.entityId}: ${entityLabel(f.entityId)}`, () => (f.entityId = ''));
  for (const key of ['entityName', 'sourceUrl', 'observedFrom', 'observedTo']) {
    if (f[key].trim()) add(`${FILTER_LABELS[key]}: ${f[key].trim()}`, () => (f[key] = ''));
  }
  return chips;
}

/** Display label of a filter value, or undefined if no option has that value */
function optionLabel(key, value) {
  if (key === 'noteParameter') {
    const [param] = value.split(':');
    const label = parameterGroups.get(param)?.list.rows.get(value)?.label;
    return label === undefined ? undefined : `${parameterLabel(param)} = ${label}`;
  }
  return lists[key]?.rows.get(value)?.label;
}

function entityLabel(entityId) {
  const known = state.entityNames.get(entityId) ?? state.findings.find((f) => String(f.entity.entityId) === entityId)?.entity.entityName;
  return known ?? `#${entityId}`;
}

start();
