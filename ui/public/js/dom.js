// All DOM building goes through h(). Text only ever enters the page as text
// nodes or attribute values, never as HTML, so finding data such as
// "<script>…</script>" or "<img onerror=…>" is shown literally.
// The CSP (see nginx/security-headers.conf) also enforces Trusted Types,
// so an accidental innerHTML assignment throws instead of parsing markup.

const SAFE_PROTOCOLS = new Set(['http:', 'https:']);

/** The URL if it is an absolute http(s) URL, else null (blocks javascript:, data:, relative URLs, …) */
export function safeHref(url) {
  try {
    const parsed = new URL(url);
    return SAFE_PROTOCOLS.has(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Properties assigned directly; everything else goes through setAttribute */
const PROPERTIES = new Set(['checked', 'disabled', 'hidden', 'value', 'indeterminate']);

/**
 * h('a', { class: 'link', href: url, on: { click: fn } }, 'text', otherNode)
 *
 * Children: strings and numbers become text nodes, null/undefined/false are
 * skipped, arrays are flattened.
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;

    if (key === 'on') {
      for (const [event, handler] of Object.entries(value)) el.addEventListener(event, handler);
    } else if (key === 'class') {
      el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : value;
    } else if (key === 'dataset') {
      Object.assign(el.dataset, value);
    } else if (/^on/i.test(key)) {
      throw new Error(`h(): inline event handler attribute "${key}" is not allowed, use on: {}`);
    } else if (key === 'href') {
      const href = safeHref(value);
      if (href) el.setAttribute('href', href);
    } else if (PROPERTIES.has(key)) {
      el[key] = value;
    } else {
      el.setAttribute(key, value === true ? '' : String(value));
    }
  }

  // append() turns strings and numbers into text nodes, never markup
  el.append(...present(children));
  return el;
}

/** Replaces all children of el (same child rules as h()) */
export function replaceChildren(el, ...children) {
  el.replaceChildren(...present(children));
}

function present(children) {
  return children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false);
}

/** document.getElementById that fails loudly when index.html and the JS disagree */
export function byId(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing from index.html`);
  return el;
}
