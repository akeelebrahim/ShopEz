// ===========================================
// Code that runs inside the page
// ===========================================
//
// The worker's tsconfig deliberately has no DOM lib, so these are source text
// rather than functions. Each one is a function expression Playwright calls
// with a single argument, and each only READS the DOM and returns plain
// strings, numbers and booleans. Nothing returned is ever evaluated, and
// nothing the site supplies becomes code.
//
// String.raw keeps the regular-expression backslashes intact.

/**
 * Reads the configured fields out of every product container.
 *
 * Beyond the plain CSS the config names, it:
 *  - pierces open shadow roots, which querySelectorAll does not;
 *  - gathers EVERY place an image address can live (src, data-src, srcset,
 *    <picture><source>, inline background-image, <noscript>) and returns them
 *    as candidates in priority order, leaving the choice to Node.
 */
export const READ_ROWS_SOURCE = String.raw`(args) => {
  const productSelector = args.productSelector;
  const fields = args.fields;

  let hasShadow = false;
  for (const el of document.querySelectorAll('*')) {
    if (el.shadowRoot) { hasShadow = true; break; }
  }

  const deepAll = (root, sel) => {
    const out = Array.from(root.querySelectorAll(sel));
    if (!hasShadow) return out;
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) out.push(...deepAll(el.shadowRoot, sel));
    }
    return out;
  };

  const deepOne = (root, sel) => {
    const direct = root.querySelector(sel);
    if (direct || !hasShadow) return direct;
    if (root.shadowRoot) {
      const inside = deepOne(root.shadowRoot, sel);
      if (inside) return inside;
    }
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) {
        const found = deepOne(el.shadowRoot, sel);
        if (found) return found;
      }
    }
    return null;
  };

  const clean = (v) => {
    if (v == null) return null;
    const t = String(v).replace(/\s+/g, ' ').trim();
    return t === '' ? null : t;
  };

  const readField = (root, spec) => {
    if (!spec) return null;
    const el = spec.selector ? deepOne(root, spec.selector) : root;
    if (!el) return null;
    return clean(spec.attr ? el.getAttribute(spec.attr) : el.textContent);
  };

  // Lazy loaders keep the real address in data-*, so those come BEFORE src,
  // which is usually a placeholder by the time the page is read.
  const IMG_ATTRS = ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'data-img-src', 'data-image', 'data-hi-res-src', 'src'];
  const SET_ATTRS = ['data-srcset', 'data-lazy-srcset', 'srcset'];

  const collectImages = (root, spec) => {
    const out = [];
    const push = (kind, v) => {
      if (v == null) return;
      const s = String(v).trim();
      if (s !== '' && out.length < 24) out.push({ kind: kind, value: s.slice(0, 4000) });
    };

    let scope = root;
    if (spec && spec.selector) scope = deepOne(root, spec.selector);
    if (!scope) return out;

    if (spec && spec.attr) push(/srcset/i.test(spec.attr) ? 'srcset' : 'src', scope.getAttribute(spec.attr));

    const nodes = [];
    if (scope.matches && scope.matches('img,source')) nodes.push(scope);
    for (const n of deepAll(scope, 'img,source')) {
      if (nodes.length < 8) nodes.push(n);
    }
    for (const n of nodes) {
      for (const a of SET_ATTRS) push('srcset', n.getAttribute(a));
      for (const a of IMG_ATTRS) push('src', n.getAttribute(a));
      if (n.currentSrc) push('src', n.currentSrc);
    }

    const styled = [scope].concat(deepAll(scope, '[style*="url"]')).slice(0, 6);
    for (const n of styled) {
      const s = n.getAttribute ? n.getAttribute('style') : null;
      if (s && /url\(/i.test(s)) push('style', s);
    }
    for (const ns of deepAll(scope, 'noscript').slice(0, 3)) push('html', ns.textContent);
    return out;
  };

  return deepAll(document, productSelector).map((root) => ({
    name: readField(root, fields.name),
    nameAr: readField(root, fields.nameAr),
    price: readField(root, fields.price),
    link: readField(root, fields.link),
    imageCandidates: collectImages(root, fields.image),
    unit: readField(root, fields.unit),
    packSize: readField(root, fields.packSize),
    availability: readField(root, fields.availability),
    sourceProductId: readField(root, fields.sourceProductId)
  }));
}`;

/**
 * Collects the JSON a page embeds for itself: JSON-LD, __NEXT_DATA__, other
 * application/json scripts, and common hydration globals. Returns the raw
 * text only; parsing happens in Node.
 */
export const STRUCTURED_BLOCKS_SOURCE = String.raw`() => {
  const out = [];
  const add = (t) => {
    if (typeof t === 'string' && t.length > 1 && t.length <= 1500000 && out.length < 24) out.push(t);
  };
  const scripts = document.querySelectorAll('script[type="application/ld+json"], script#__NEXT_DATA__, script[type="application/json"]');
  for (const s of scripts) add(s.textContent);
  const globals = ['__NUXT__', '__INITIAL_STATE__', '__PRELOADED_STATE__', '__APOLLO_STATE__', '__REDUX_STATE__'];
  for (const k of globals) {
    try {
      const v = window[k];
      if (v && typeof v === 'object') add(JSON.stringify(v));
    } catch (e) {}
  }
  return out;
}`;

/**
 * Playwright returns undefined, rather than calling it, when handed a function
 * expression as a string. This builds an expression that actually calls it.
 * The argument is JSON from validated config, never page-supplied text.
 */
export function callSource(source: string, arg?: unknown): string {
  return `(${source})(${arg === undefined ? '' : JSON.stringify(arg)})`;
}

/** Scrolls one step. Jumps to the last product only once the bottom is reached. */
export const SCROLL_STEP_SOURCE = String.raw`(sel) => {
  const el = document.scrollingElement || document.documentElement;
  window.scrollBy(0, Math.max(400, Math.floor(window.innerHeight * 0.85)));
  let atBottom = el.scrollTop + window.innerHeight >= el.scrollHeight - 4;
  if (atBottom && sel) {
    try {
      const items = document.querySelectorAll(sel);
      if (items.length > 0) items[items.length - 1].scrollIntoView({ block: 'end' });
    } catch (e) {}
  }
  return { height: el.scrollHeight, atBottom: atBottom };
}`;

/**
 * True for a short page that reads like a bot-protection interstitial. The
 * length check keeps a normal page that merely mentions a captcha from
 * matching. This is for DIAGNOSIS only: the wall is reported, never bypassed.
 */
export const BOT_WALL_SOURCE = String.raw`() => {
  const t = (document.body ? document.body.innerText : '').slice(0, 4000);
  if (t.length > 1500) return false;
  return /access denied|captcha|verify you are|unusual traffic|are you a robot|attention required|just a moment|checking your browser/i.test(t);
}`;
