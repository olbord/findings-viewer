import { h, replaceChildren, safeHref } from './dom.js';

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

export const FILTER_LABELS = {
  q: 'Search',
  caseStatus: 'Case status',
  caseId: 'Case',
  entityType: 'Entity type',
  reliabilityType: 'Reliability',
  noteTemplate: 'Note',
  noteParameter: 'Note parameter',
  hasNotes: 'Notes',
  entityId: 'Entity',
  entityName: 'Entity name contains',
  sourceUrl: 'Source URL contains',
  observedFrom: 'Observed from',
  observedTo: 'Observed to',
};

const ENTITY_TYPE_LABELS = {
  ip: 'IP address',
  alias: 'Alias',
  wallet: 'Wallet',
  domain: 'Domain',
  handle: 'Handle',
  email: 'Email',
};

export const CASE_STATUSES = ['open', 'in_review', 'closed', 'archived'];
const CASE_STATUS_LABELS = { open: 'Open', in_review: 'In review', closed: 'Closed', archived: 'Archived' };

const PARAMETER_LABELS = {
  entity: 'Entity type named in note',
  interval: 'Interval',
  lead_time: 'Lead time',
  count: 'Mention count',
  source_count: 'Source count',
};

export const RELIABILITY_NOT_SET = 'none';

export const entityTypeLabel = (name) => ENTITY_TYPE_LABELS[name] ?? name;
export const caseStatusLabel = (status) => CASE_STATUS_LABELS[status] ?? status;
export const parameterLabel = (key) => PARAMETER_LABELS[key] ?? key;
export const hasNotesLabel = (value) => (value === 'true' ? 'With notes' : value === 'false' ? 'Without notes' : 'Any');

const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const numberFormat = new Intl.NumberFormat();

// ---------------------------------------------------------------------------
// Filter options
// ---------------------------------------------------------------------------

/**
 * Checkbox (or radio) rows for one filter. Rows are built once per set() and
 * then updated in place, so focus and scroll position survive count refreshes.
 */
export class OptionList {
  /**
   * @param {HTMLElement} container
   * @param {string} filter  filter key, put on each input as data-filter
   * @param {{ type?: 'checkbox' | 'radio' }} [opts]
   */
  constructor(container, filter, { type = 'checkbox' } = {}) {
    this.container = container;
    this.filter = filter;
    this.type = type;
    /** @type {Map<string, { row: HTMLElement, input: HTMLInputElement, count: HTMLElement, label: string, search: string }>} */
    this.rows = new Map();
    this.searchText = '';
  }

  /** @param {{ value: string, label: string, hint?: string, title?: string }[]} options */
  set(options) {
    this.rows.clear();
    replaceChildren(
      this.container,
      options.map(({ value, label, hint, title }) => {
        const input = h('input', {
          type: this.type,
          name: `filter-${this.filter}`,
          value,
          dataset: { filter: this.filter },
        });
        const count = h('span', { class: 'count' });
        const row = h(
          'label',
          { class: 'option', title },
          input,
          h('span', { class: 'option-label' }, label, hint ? h('small', {}, hint) : null),
          count,
        );
        this.rows.set(value, { row, input, count, label, search: `${label} ${hint ?? ''}`.toLowerCase() });
        return row;
      }),
    );
    this.applySearch();
  }

  /**
   * @param {string[]} selected
   * @param {Map<string, number> | null} counts  null = unknown (keep showing the old ones)
   */
  update(selected, counts) {
    for (const [value, { row, input, count }] of this.rows) {
      input.checked = selected.includes(value);
      if (counts) {
        const n = counts.get(value) ?? 0;
        count.textContent = numberFormat.format(n);
        row.classList.toggle('is-zero', n === 0 && !input.checked);
      }
    }
  }

  /** Hides rows whose label doesn't contain text (selected rows always stay) */
  search(text) {
    this.searchText = text.trim().toLowerCase();
    this.applySearch();
  }

  applySearch() {
    for (const { row, input, search } of this.rows.values()) {
      row.hidden = this.searchText !== '' && !input.checked && !search.includes(this.searchText);
    }
  }
}

/** Facet rows → Map(value as string → count) */
export function countMap(rows, key = 'value') {
  return new Map((rows ?? []).map((r) => [String(r[key]), r.count]));
}

/** Template text with its {placeholders} shown as ‹placeholder› */
export function templateLabel(template) {
  return (template.text ?? template.noteKey).replace(/\{([a-z0-9_]+)\}/g, '‹$1›');
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/**
 * @param {HTMLTableSectionElement} tbody
 * @param {object[]} findings   GET /findings items
 * @param {{ caseStatus: (caseId: number) => string | undefined,
 *           onCase: (caseId: number) => void,
 *           onEntity: (entity: object) => void }} ctx
 */
export function renderRows(tbody, findings, ctx) {
  replaceChildren(tbody, findings.map((f) => findingRow(f, ctx)));
}

function findingRow(f, ctx) {
  const status = ctx.caseStatus(f.caseId);
  return h(
    'tr',
    {},
    h('td', { class: 'nowrap' }, timeEl(f.observedAt)),
    h('td', { class: 'mono nowrap' }, f.findingCode),
    h(
      'td',
      { class: 'nowrap' },
      h(
        'button',
        { type: 'button', class: 'link-button mono', title: `Only case ${f.caseCode}`, on: { click: () => ctx.onCase(f.caseId) } },
        f.caseCode,
      ),
      status ? h('span', { class: `badge status-${status}` }, caseStatusLabel(status)) : null,
    ),
    h(
      'td',
      { class: 'entity' },
      h('span', { class: `badge type-${f.entity.entityTypeName}` }, entityTypeLabel(f.entity.entityTypeName)),
      h(
        'button',
        {
          type: 'button',
          class: 'link-button mono break',
          title: 'Only findings for this entity',
          on: { click: () => ctx.onEntity(f.entity) },
        },
        f.entity.entityName,
      ),
    ),
    h('td', { class: 'nowrap' }, reliabilityEl(f.reliability)),
    h('td', { class: 'notes' }, notesEl(f.notes)),
    h('td', { class: 'source' }, sourceEl(f.sourceUrl)),
  );
}

function timeEl(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return h('time', { datetime: iso, title: iso }, dateTimeFormat.format(date));
}

function reliabilityEl(reliability) {
  if (!reliability) return h('span', { class: 'badge rel-none' }, 'Not set');
  return h('span', { class: `badge rel-${reliability.reliabilityCode}` }, reliability.reliabilityName);
}

function notesEl(notes) {
  if (notes.length === 0) return h('span', { class: 'muted' }, '—');
  return h(
    'ul',
    { class: 'note-list' },
    notes.map((note) =>
      note.isValid
        ? h('li', { title: note.noteKey }, note.text)
        : h(
            'li',
            { class: 'note-invalid', title: note.issues.join('\n') },
            h('strong', {}, 'Invalid note '),
            h('code', {}, note.noteKey),
            h('span', { class: 'muted' }, `: ${note.issues.join('; ')}`),
          ),
    ),
  );
}

function sourceEl(url) {
  const href = safeHref(url);
  if (!href) {
    // Not an http(s) URL (e.g. javascript:): show it as inert text, never as a link
    return h('span', { class: 'unsafe-url', title: 'Not an http(s) link, shown as text only' }, url);
  }
  const parsed = new URL(href);
  return h(
    'a',
    { href, target: '_blank', rel: 'noopener noreferrer nofollow', title: href, class: 'break' },
    `${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`,
  );
}

// ---------------------------------------------------------------------------
// Chrome around the results
// ---------------------------------------------------------------------------

/** @param {{ label: string, remove: () => void }[]} chips */
export function renderChips(container, chips) {
  replaceChildren(
    container,
    chips.map(({ label, remove }) =>
      h(
        'button',
        { type: 'button', class: 'chip', title: 'Remove this filter', on: { click: remove } },
        label,
        h('span', { class: 'chip-x', 'aria-hidden': 'true' }, '×'),
      ),
    ),
  );
}

export function summaryText({ total, offset, shown }) {
  if (total === null) return 'Searching…';
  if (total === 0) return 'No findings';
  const from = Math.min(offset + 1, total);
  const to = Math.min(offset + shown, total);
  const noun = total === 1 ? 'finding' : 'findings';
  return `Showing ${numberFormat.format(from)}–${numberFormat.format(to)} of ${numberFormat.format(total)} ${noun}`;
}

export function renderSortHeaders(table, { sort, order }) {
  for (const th of table.querySelectorAll('th[data-sort]')) {
    const active = th.dataset.sort === sort;
    th.setAttribute('aria-sort', active ? (order === 'asc' ? 'ascending' : 'descending') : 'none');
    th.classList.toggle('sorted', active);
  }
}

/** @param {{ message: string, details?: string[], retry?: () => void } | null} error */
export function renderError(container, error) {
  container.hidden = !error;
  if (!error) return replaceChildren(container);
  replaceChildren(
    container,
    h('strong', {}, error.message),
    error.details?.length ? h('ul', {}, error.details.map((d) => h('li', {}, d))) : null,
    error.retry ? h('button', { type: 'button', on: { click: error.retry } }, 'Retry') : null,
  );
}
