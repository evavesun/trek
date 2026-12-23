const installations = new WeakMap<Document, () => void>();

interface OriginalAttributes {
  target: string | null;
  rel: string | null;
  appliedRel: string;
}

/** Apply the same link defaults to React pages and map/library-generated HTML. */
export function installExternalLinkDefaults(doc: Document = document): () => void {
  const installed = installations.get(doc);
  if (installed) return installed;
  const originals = new WeakMap<Element, OriginalAttributes>();

  function restore(anchor: Element) {
    const original = originals.get(anchor);
    if (!original) return;
    for (const [name, value, applied] of [
      ['target', original.target, '_blank'],
      ['rel', original.rel, original.appliedRel],
    ] as const) {
      // Preserve attributes the component has since changed itself.
      if (anchor.getAttribute(name) !== applied) continue;
      if (value === null) anchor.removeAttribute(name);
      else anchor.setAttribute(name, value);
    }
    originals.delete(anchor);
  }

  function normalize(anchor: Element) {
    let external = false;
    const href = anchor.getAttribute('href');
    if (href && !anchor.hasAttribute('download')) {
      try {
        const url = new URL(href, anchor.baseURI);
        external = (url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== doc.location.origin;
      } catch {
        /* Leave invalid URLs to their existing renderer/validation. */
      }
    }
    if (!external) {
      restore(anchor);
      return;
    }

    const target = anchor.getAttribute('target');
    const rel = anchor.getAttribute('rel');
    const original = originals.get(anchor) ?? { target, rel, appliedRel: '' };
    if (target !== '_blank') original.target = target;
    if (rel !== original.appliedRel) original.rel = rel;
    const tokens = (original.rel ?? '').split(/\s+/).filter((token) => token && token.toLowerCase() !== 'opener');
    for (const required of ['noopener', 'noreferrer']) {
      if (!tokens.some((token) => token.toLowerCase() === required)) tokens.push(required);
    }
    original.appliedRel = tokens.join(' ');
    originals.set(anchor, original);
    if (target !== '_blank') anchor.setAttribute('target', '_blank');
    if (rel !== original.appliedRel) anchor.setAttribute('rel', original.appliedRel);
  }

  function scan(root: ParentNode) {
    if (root instanceof Element && root.matches('a')) normalize(root);
    root.querySelectorAll('a[href]').forEach(normalize);
  }

  scan(doc);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') {
        if ((record.target as Element).matches('a')) normalize(record.target as Element);
      } else
        record.addedNodes.forEach((node) => {
          if (node instanceof Element) scan(node);
        });
    }
  });
  observer.observe(doc, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['href', 'target', 'rel', 'download'],
  });

  // A freshly inserted link may be activated before the observer's microtask.
  // Keep native navigation, modifier keys and component click handlers intact.
  const onActivate = (event: Event) => {
    const anchor = event.composedPath().find((node) => node instanceof Element && node.matches('a[href]'));
    if (anchor instanceof Element) normalize(anchor);
  };
  const events = ['click', 'auxclick', 'contextmenu'] as const;
  events.forEach((event) => doc.addEventListener(event, onActivate, true));
  const uninstall = () => {
    observer.disconnect();
    events.forEach((event) => doc.removeEventListener(event, onActivate, true));
    doc.querySelectorAll('a').forEach(restore);
    installations.delete(doc);
  };
  installations.set(doc, uninstall);
  return uninstall;
}
