#!/usr/bin/env node
/**
 * /try-your-lock.html, the page somebody opens to see whether their phone's own
 * lock works with WebAuthn, against Chromium's virtual authenticator.
 *
 * The built page is served from apps/web/dist with the server's own security
 * headers; there is no API and no database, because the page asks for neither.
 */
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { launchOptions } from "./chromium.mjs";
import { setSecurityHeaders } from "../services/api/security-headers.mjs";
import { port } from "./db-url.mjs";

const PORT = port(8957);
// localhost, not 127.0.0.1: the key is bound to a host name, and an address is not one.
const URL_ = `http://localhost:${PORT}/try-your-lock.html`;

let pass = 0, fail = 0;
const ok = (what, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${what}`); }
  else { fail++; console.log(`  ✗ ${what}${detail ? `  (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`); }
};

const FILES = { "/try-your-lock.html": "text/html; charset=utf-8", "/try-your-lock.js": "text/javascript; charset=utf-8" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://x").pathname;
  const type = FILES[path];
  const body = type ? await readFile(`apps/web/dist${path}`).catch(() => null) : null;
  setSecurityHeaders(res);
  res.writeHead(body ? 200 : 404, body ? { "content-type": type } : {});
  res.end(body ?? "");
});
await new Promise((up) => server.listen(PORT, up));
const browser = await chromium.launch(launchOptions());

/** A page of its own, with an authenticator (or none), watching what it asks for. */
async function open({ verified = true, authenticator = true, viewport = { width: 390, height: 844 }, colorScheme = "light", init = null } = {}) {
  const ctx = await browser.newContext({ viewport, colorScheme, reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  if (init) await page.addInitScript(init);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  let authenticatorId = null;
  if (authenticator) ({ authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
    isUserVerified: verified, automaticPresenceSimulation: true,
  } }));
  const errors = [], later = [];
  page.on("console", (m) => { if (m.type() === "error" || /Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL_, { waitUntil: "load" });
  await page.waitForTimeout(300);
  ctx.on("request", (r) => later.push(r.url()));
  const said = (step) => page.locator(`#${step}-result`).innerText();
  const press = async (step) => {
    await page.locator(`#${step}`).click();
    await page.waitForFunction((s) => {
      const box = document.getElementById(`${s}-result`);
      return box.textContent && !/^Waiting/.test(box.textContent) && !document.getElementById(s).hasAttribute("aria-disabled");
    }, step, { timeout: 75000 });
    return said(step);
  };
  const summary = () => page.locator("#summary").inputValue();
  return { ctx, page, cdp, authenticatorId, errors, later, press, said, summary };
}

try {
  console.log("\n1. A device that can do it");
  const a = await open();
  ok("status regions are there before any words", await a.page.locator('[role="status"]').count() === 4
     && (await a.page.locator('[role="status"]').allInnerTexts()).join("") === "");
  ok("asking again before setting up says to do step 2", /Do step 2 first/.test(await a.press("again")));
  ok("step 1 says yes", /^Yes\./.test(await a.press("check")), await a.said("check"));
  ok("step 2 works", /It worked/.test(await a.press("setup")), await a.said("setup"));
  const first = await a.press("again");
  ok("step 3 works, with the seconds, signature checked in the page", /It worked.*checked it was you.*\d+\.\d seconds/.test(first), first);
  const second = await a.press("again");
  ok("...and again", /It worked/.test(second), second);
  const { credentials } = await a.cdp.send("WebAuthn.getCredentials", { authenticatorId: a.authenticatorId });
  ok("the authenticator signed both times", credentials.length === 1 && credentials[0].signCount >= 2, credentials.map((c) => c.signCount));
  const text = await a.summary();
  ok("the summary has browser, device and each step", /Browser: Chrome \d+/.test(text) && /Device: /.test(text) && /1\. Can it do it: yes/.test(text)
     && /2\. Set it up: worked, \d/.test(text) && /3\. Ask me again: worked, \d/.test(text), text);
  ok("...and no key material", !new RegExp("[A-Za-z0-9+/_=-]{24,}").test(text), text);
  await a.page.locator("#copy").click();
  await a.page.waitForFunction(() => document.getElementById("copy-result").textContent);
  ok("Copy puts it on the clipboard", /Copied/.test(await a.said("copy")) && (await a.page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, "") === text, await a.said("copy"));
  ok("nothing left the page after it loaded", a.later.length === 0, a.later);
  ok("nothing stored", await a.page.evaluate(() => localStorage.length + sessionStorage.length === 0 && !document.cookie));
  ok("no console errors", a.errors.length === 0, a.errors);

  // A Windows computer may offer only RS256: the other half of the signature check.
  const r = await open({ init: () => {
    const create = navigator.credentials.create.bind(navigator.credentials);
    navigator.credentials.create = (o) => { o.publicKey.pubKeyCredParams = [{ type: "public-key", alg: -257 }]; return create(o); };
  } });
  await r.press("setup");
  const rsa = await r.press("again");
  ok("...and with an RS256 key", /It worked/.test(rsa), rsa);
  await r.ctx.close();

  console.log("\n2. It does not confirm who is there");
  await a.cdp.send("WebAuthn.setUserVerified", { authenticatorId: a.authenticatorId, isUserVerified: false });
  const no = await a.press("again");
  ok("step 3 says so in words, with what to do", /did not (confirm|check)|too long/.test(no) && /again|screen lock/.test(no), no);
  await a.ctx.close();
  const u = await open({ verified: false });
  const made = await u.press("setup");
  ok("...and so does step 2 on a device that never confirms", !/It worked/.test(made) && /(cancelled|did not|too long|could not)/i.test(made), made);
  ok("...and the summary does not claim it", !/2\. Set it up: worked/.test(await u.summary()), await u.summary());
  await u.ctx.close();

  console.log("\n3. No lock, cancelled, timed out, not supported");
  const none = await open({ authenticator: false });
  const can = await none.press("check");
  ok("no lock on this device: says to set one", /^No\. Set a screen lock/.test(can), can);
  await none.ctx.close();
  // The browser's own refusal, stood in for: the virtual authenticator has no Cancel button.
  const c = await open({ init: () => { navigator.credentials.create = () => Promise.reject(new DOMException("x", "NotAllowedError")); } });
  const cancelled = await c.press("setup");
  ok("cancelled, in words", /It was cancelled/.test(cancelled) && !/NotAllowedError/.test(cancelled), cancelled);
  await c.ctx.close();
  const t = await open({ init: () => {
    let skew = 0; const now = performance.now.bind(performance); performance.now = () => now() + skew;
    navigator.credentials.create = () => { skew = 61000; return Promise.reject(new DOMException("x", "NotAllowedError")); };
  } });
  const late = await t.press("setup");
  ok("timed out, in words", /waited too long/.test(late), late);
  await t.ctx.close();
  const old = await open({ init: () => { delete window.PublicKeyCredential; } });
  ok("an unsupporting browser is told which to use", /cannot do it.*Chrome/.test(await old.press("check")), await old.said("check"));
  await old.ctx.close();

  console.log("\n4. Phone and computer, light and dark, keyboard");
  for (const [width, height, colorScheme] of [[390, 844, "light"], [390, 844, "dark"], [1366, 768, "light"], [1366, 768, "dark"]]) {
    const v = await open({ viewport: { width, height }, colorScheme });
    await v.page.locator("#check").focus();
    await v.page.keyboard.press("Enter");
    await v.page.waitForFunction(() => document.getElementById("check-result").textContent);
    await v.page.locator("#setup").focus();
    await v.page.keyboard.press("Enter");
    await v.page.waitForFunction(() => /It worked/.test(document.getElementById("setup-result").textContent));
    const m = await v.page.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      small: [...document.querySelectorAll("body *")].filter((e) => e.textContent.trim() && !/SCRIPT|STYLE|NOSCRIPT/.test(e.tagName) && parseFloat(getComputedStyle(e).fontSize) < 12).length,
      short: [...document.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().height < 43.99).length,
    }));
    ok(`${width} ${colorScheme}: by keyboard, no sideways scroll, text 12px or more, buttons 44px or more`,
       m.over <= 0 && m.small === 0 && m.short === 0 && v.errors.length === 0, { ...m, errors: v.errors });
    if (process.env.LOCK_SHOTS) await v.page.screenshot({ path: `${process.env.LOCK_SHOTS}/lock-${width}-${colorScheme}.png`, fullPage: true });
    await v.ctx.close();
  }
} catch (e) {
  fail++;
  console.log("\n  ✗ the walk threw:", e.stack ?? e.message);
} finally {
  await browser.close().catch(() => {});
  server.close();
}

console.log(`\n${"─".repeat(52)}\nBROWSER TRY YOUR LOCK SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
