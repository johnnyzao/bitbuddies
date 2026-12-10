// Runs inside a previewed page while the office shows it in the chat center panel.
(office => {
  if (!office || window === top || parent !== top) return;
  const history = window.navigation;
  const route = () => location.pathname + location.search + location.hash;
  const targets = new Map();
  let capturedRoute = route();
  let capturedRevision;
  let buildDiagnostic;
  const tell = () => {
    const revision = meta('bitbuddies-preview-revision', 120);
    if (capturedRoute !== route() || capturedRevision !== revision) {
      for (const target of targets.values()) undo(target);
      targets.clear();
      capturedRoute = route();
      capturedRevision = revision;
    }
    parent.postMessage({
      bitbuddiesPreview: route(),
      annotation: true,
      revision,
      back: history?.canGoBack === true,
      forward: history?.canGoForward === true,
      buildDiagnostic,
    }, office);
  };
  const reportBuild = message => {
    const next = typeof message === 'string' ? message.slice(0, 360).trim() || undefined : undefined;
    if (next === buildDiagnostic) return;
    buildDiagnostic = next;
    tell();
  };
  // Only subscribe to the Vite client the page already loaded, on this preview's origin.
  // A missing module, ordinary console errors and HTTP failures are not compiler diagnostics.
  const listenVite = async () => {
    try {
      const source = Array.from(document.querySelectorAll('script[type="module"][src]'), node => URL.parse(node.src))
        .find(url => url?.origin === location.origin && url.pathname.endsWith('/@vite/client'));
      if (!source) return;
      const { createHotContext, ErrorOverlay } = await import(source.href);
      if (typeof createHotContext !== 'function') return;
      const hot = createHotContext('/.bitbuddies/preview-build-diagnostic');
      const readOverlay = () => {
        const element = document.querySelector('vite-error-overlay');
        if (typeof ErrorOverlay !== 'function' || !(element instanceof ErrorOverlay)) return;
        const root = element.shadowRoot;
        if (['.plugin', '.file', '.frame'].some(part => root?.querySelector(part)?.textContent?.trim())) {
          return root.querySelector('.message-body')?.textContent;
        }
      };
      // The first error may arrive before the bridge subscribes. Leave Vite's overlay intact.
      const initial = readOverlay();
      if (initial) reportBuild(initial);
      let errors = 0;
      let updatingAt = -1;
      hot.on('vite:error', ({ err }) => {
        if (!err || typeof err.message !== 'string' || !(err.plugin || err.loc || err.id || err.frame)) return;
        errors++;
        reportBuild(err.message);
      });
      hot.on('vite:beforeUpdate', () => { updatingAt = errors; });
      hot.on('vite:afterUpdate', () => {
        if (updatingAt === errors) reportBuild(readOverlay());
      });
    } catch { /* Unsupported client or blocked module. The page retains its normal overlay. */ }
  };
  // `navigation` covers this frame only: unlike `window.history`, it can never move the office.
  const moves = {
    back: () => history?.canGoBack && history.back(),
    forward: () => history?.canGoForward && history.forward(),
    reload: () => location.reload(),
    hello: tell,
  };
  const elementAt = (id, x, y) => {
    let node = document.elementFromPoint(x, y);
    if (!node) return;
    node = node.closest('button, a[href], input, select, textarea, label, [role], [data-preview-target]') ?? node;
    if (node instanceof HTMLElement && !node.matches('html,body,iframe,object,embed,canvas,script,style,template')) {
      if (targets.size >= 24) {
        const oldest = targets.keys().next().value;
        undo(targets.get(oldest));
        targets.delete(oldest);
      }
      targets.set(id, { node, original: new Map(), applied: new Map() });
    }
    const { x: left, y: top, width, height } = node.getBoundingClientRect();
    return { tag: node.localName, id: node.id.slice(0, 100), role: node.getAttribute('role')?.slice(0, 50),
      label: node.getAttribute('aria-label')?.slice(0, 150), rect: { x: left, y: top, width, height } };
  };
  const meta = (name, limit) => document.querySelector(`meta[name="${name}"]`)?.content.slice(0, limit);
  const annotate = ({ id, point }) => {
    if (!Number.isSafeInteger(id) || id < 1) return;
    if (point && (!Number.isFinite(point.x) || !Number.isFinite(point.y))) return;
    parent.postMessage({
      bitbuddiesPreviewAnnotation: id, route: route(), scroll: { x: scrollX, y: scrollY },
      revision: meta('bitbuddies-preview-revision', 120), state: meta('bitbuddies-preview-state', 500),
      element: point ? elementAt(id, point.x, point.y) : undefined,
      adjustable: targets.has(id),
    }, office);
  };
  const properties = {
    fontSize: 'font-size', fontFamily: 'font-family', color: 'color',
    letterSpacing: 'letter-spacing', opacity: 'opacity',
  };
  const textNode = node => !node.closest('input,textarea,select,script,style,[contenteditable]')
    && node.childNodes.length === 1 && node.firstChild instanceof Text ? node.firstChild : undefined;
  const numberIn = (value, min, max) => /^-?\d+(?:\.\d+)?$/.test(value) && Number(value) >= min && Number(value) <= max;
  const checked = (key, value, target) => {
    if (typeof value !== 'string' || value.length > 200 || /[\x00-\x1f\x7f]/.test(value)) return false;
    switch (key) {
      case 'text': return !!textNode(target.node);
      case 'fontSize': return value.endsWith('px') && numberIn(value.slice(0, -2), 1, 200);
      case 'fontFamily': return /^[\p{L}\p{N} ,"'_-]+$/u.test(value) && CSS.supports('font-family', value);
      case 'letterSpacing': return value === 'normal' || (value.endsWith('px') && numberIn(value.slice(0, -2), -15, 50));
      case 'color': return /^#[\da-f]{6}$/i.test(value);
      case 'opacity': return numberIn(value, 0, 1);
      default: return false;
    }
  };
  const valuesOf = node => {
    const styles = getComputedStyle(node);
    const output = {};
    for (const [key, property] of Object.entries(properties)) output[key] = styles.getPropertyValue(property).slice(0, 200);
    const leaf = textNode(node);
    if (leaf && leaf.data.length <= 200) output.text = leaf.data;
    return output;
  };
  function undo(target) {
    const { node, original, applied } = target;
    for (const [key, prior] of original) {
      if (key === 'text') {
        if (textNode(node) === prior.leaf && prior.leaf.data === applied.get(key)) prior.leaf.data = prior.value;
      } else {
        const property = properties[key];
        if (node.style.getPropertyValue(property) !== applied.get(key) || node.style.getPropertyPriority(property) !== 'important') continue;
        if (prior.value) node.style.setProperty(property, prior.value, prior.priority);
        else node.style.removeProperty(property);
      }
    }
    original.clear();
    applied.clear();
    target.before = undefined;
  }
  const adjust = ({ id, target: key, action, values }) => {
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(key)) return;
    const target = targets.get(key);
    const reply = result => parent.postMessage({ bitbuddiesPreviewAdjusted: id, ...result }, office);
    if (!target?.node.isConnected || capturedRoute !== route() || capturedRevision !== meta('bitbuddies-preview-revision', 120)) { reply({ ok: false }); return; }
    const { node, original, applied } = target;
    if (action === 'undo') undo(target);
    else if (action === 'apply') {
      const entries = values && typeof values === 'object' && !Array.isArray(values) ? Object.entries(values) : [];
      if (!entries.length || entries.length > 6 || entries.some(([name, value]) => !checked(name, value, target))) {
        reply({ ok: false }); return;
      }
      for (const other of targets.values()) if (other !== target && other.node === node && other.applied.size) undo(other);
      target.before ??= valuesOf(node);
      for (const [name, value] of entries) {
        if (name === 'text') {
          const leaf = textNode(node);
          const prior = original.get(name);
          if (!prior || prior.leaf !== leaf || leaf.data !== applied.get(name)) original.set(name, { leaf, value: leaf.data });
          leaf.data = value;
          applied.set(name, value);
        } else {
          const property = properties[name];
          const current = node.style.getPropertyValue(property);
          const priority = node.style.getPropertyPriority(property);
          if (!original.has(name) || current !== applied.get(name) || priority !== 'important') original.set(name, { value: current, priority });
          node.style.setProperty(property, value, 'important');
          applied.set(name, node.style.getPropertyValue(property));
        }
      }
    } else if (action !== 'read') return;
    reply({ ok: true, before: target.before, current: valuesOf(node), changed: [...applied.keys()] });
  };
  addEventListener('message', event => {
    if (event.source !== parent || event.origin !== office) return;
    const move = event.data?.bitbuddiesPreview;
    if (typeof move === 'string' && Object.hasOwn(moves, move)) moves[move]();
    else if (event.data?.bitbuddiesPreviewCapture && typeof event.data.bitbuddiesPreviewCapture === 'object') {
      annotate(event.data.bitbuddiesPreviewCapture);
    } else if (event.data?.bitbuddiesPreviewAdjust && typeof event.data.bitbuddiesPreviewAdjust === 'object') {
      adjust(event.data.bitbuddiesPreviewAdjust);
    }
  });
  history?.addEventListener('currententrychange', tell);
  for (const name of ['popstate', 'hashchange', 'pageshow']) addEventListener(name, tell);
  if (document.head) new MutationObserver(() => {
    if (capturedRevision !== meta('bitbuddies-preview-revision', 120)) tell();
  }).observe(document.head, { subtree: true, childList: true, attributes: true, attributeFilter: ['content'] });
  tell();
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', listenVite, { once: true });
  else void listenVite();
})
