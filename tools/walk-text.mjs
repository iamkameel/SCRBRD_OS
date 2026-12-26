/**
 * Larger text, as a phone's own text size sets it.
 *
 * A desktop Chromium has no Android text setting, so a walk that means "the
 * person's text is a step up" sets it itself: every element's computed font
 * size times `by`, kept as React draws more. Boxes given in px stay as they
 * are, which is exactly what a phone does and what breaks a row.
 */

/** Every text on the page `by` times its size from now on; 1 puts it back. @param {import("playwright-core").Page} page @param {number} by */
export async function textAt(page, by) {
  await page.evaluate((f) => {
    const w = /** @type {any} */ (window);
    w.__textAt?.stop();
    if (f === 1) return;
    /** What each element's size was before this, and the inline size it had of its own. */
    const was = new Map();
    const put = (/** @type {any} */ el) => {
      if (!el.style || !el.isConnected) return;
      const own = was.get(el), now = el.style.fontSize;
      // React set a size since: that is the one to go by. Otherwise the one it had before.
      const inline = own && now === own.put ? own.inline : now;
      el.style.removeProperty("font-size");
      if (inline) el.style.setProperty("font-size", inline);
      const parent = was.get(el.parentElement);
      const drawn = parseFloat(getComputedStyle(el).fontSize);
      // An inherited size is the parent's, already larger: the parent's own size is what it was.
      const inherited = parent && Math.abs(drawn - parent.px * f) < 0.01;
      const px = inherited ? parent.px : drawn;
      el.style.setProperty("font-size", `${Math.round(px * f * 1000) / 1000}px`, "important");
      was.set(el, { px, inline, put: el.style.fontSize });
    };
    const all = (/** @type {any} */ root) => { put(root); for (const el of root.querySelectorAll?.("*") ?? []) put(el); };
    const seen = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "childList") for (const n of m.addedNodes) { if (n.nodeType === 1) all(n); }
        else { const el = /** @type {any} */ (m.target), own = was.get(el); if (!own || el.style.fontSize !== own.put) put(el); }
      }
      seen.takeRecords();
    });
    all(document.body);
    seen.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    w.__textAt = { stop() { seen.disconnect(); for (const [el, own] of was) { el.style.removeProperty("font-size"); if (own.inline) el.style.setProperty("font-size", own.inline); } w.__textAt = null; } };
  }, by);
  await page.waitForTimeout(150);
}
