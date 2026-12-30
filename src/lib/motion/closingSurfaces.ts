// CP23B: a sheet, dialog, menu or editor that is animating away is gone as far as the person is
// concerned. CSS already stops it taking touches ([data-motion-surface][data-state="closed"]); this also
// makes it `inert` - out of the focus order and hidden from VoiceOver - for the few hundred milliseconds
// it is still on screen, so nothing stale stays reachable. Reopening (Radix flips it back to "open")
// lifts it again.
const SURFACE = '[data-motion-surface]';

function apply(el: Element) {
  if (!el.matches(SURFACE)) return;
  if (el.getAttribute('data-state') === 'closed') el.setAttribute('inert', '');
  else el.removeAttribute('inert');
}

let installed = false;

/** Install once, before the app renders. */
export function installClosingSurfaceGuard(root: Node | null = typeof document === 'undefined' ? null : document.body): () => void {
  if (installed || !root || typeof MutationObserver === 'undefined') return () => {};
  installed = true;
  if (root instanceof Element) root.querySelectorAll(SURFACE).forEach(apply);
  const mo = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') apply(r.target as Element);
      else r.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        apply(node);
        node.querySelectorAll(SURFACE).forEach(apply);
      });
    }
  });
  mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
  return () => { mo.disconnect(); installed = false; };
}
