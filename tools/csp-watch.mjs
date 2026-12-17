/**
 * What a walk's pages would have been refused by the Content-Security-Policy,
 * and whether each page arrived with the browser protections
 * (services/api/security-headers.mjs).
 *
 * The policy goes out report-only, so the browser blocks nothing: it fires a
 * securitypolicyviolation event in the page and logs "[Report Only]" to the
 * console. Both are collected here, from every page of the context and across
 * navigations, so a walk can assert that nothing the app does today would be
 * refused once the policy is enforced. Only a walk whose pages the API serves
 * (SERVE_CLIENT) sees the policy; a walk's own static server sends none.
 *
 *   const csp = await watchCsp(ctx);   // before the context's first page
 *   ...
 *   csp.violations   [{ directive, blocked, source, page }]
 *   csp.unprotected  [{ url, missing: [header…] }]   documents without the set
 *   csp.documents    how many documents were checked
 */
import { SECURITY_HEADERS } from "../services/api/security-headers.mjs";

const NAMES = Object.keys(SECURITY_HEADERS);

/** @param {import("playwright-core").BrowserContext} ctx */
export async function watchCsp(ctx) {
  /** @type {{directive: string, blocked: string, source: string, page: string}[]} */
  const violations = [];
  /** @type {{url: string, missing: string[]}[]} */
  const unprotected = [];
  const state = { violations, unprotected, documents: 0 };
  await ctx.exposeBinding("__scrbrdCspViolation", (_src, /** @type {any} */ v) => { violations.push(v); });
  // Injected by the browser's own protocol, so the policy does not apply to it.
  await ctx.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      /** @type {any} */ (window).__scrbrdCspViolation?.({
        directive: e.effectiveDirective || e.violatedDirective, blocked: e.blockedURI,
        source: `${e.sourceFile}:${e.lineNumber}`, page: location.pathname,
      });
    });
  });
  const watchPage = (/** @type {import("playwright-core").Page} */ page) => {
    page.on("console", (m) => {
      if (/Content Security Policy|\[Report Only\]/.test(m.text()))
        violations.push({ directive: "(console)", blocked: m.text().slice(0, 300), source: "", page: (() => { try { return new URL(page.url()).pathname; } catch { return ""; } })() });
    });
    page.on("response", (r) => {
      if (r.request().resourceType() !== "document") return;
      const url = new URL(r.url());
      if (!/^(127\.0\.0\.1|localhost)$/.test(url.hostname)) return;
      state.documents++;
      const h = r.headers();
      const missing = NAMES.filter((n) => h[n] === undefined);
      if (missing.length) unprotected.push({ url: url.pathname, missing });
    });
  };
  ctx.on("page", watchPage);
  for (const p of ctx.pages()) watchPage(p);
  return state;
}
