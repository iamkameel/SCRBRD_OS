/**
 * The person's phone, asked (navigator.credentials), and the server's
 * /api/second-step routes over it. Its own chunk: only somebody whose role the
 * second sign-in step is for ever loads it.
 *
 * Every refusal leaves here as one plain sentence (`e.said`): never the
 * browser's own words. Nothing is kept: a challenge, a signature, digits and
 * codes are handed to the caller and to nowhere else, and no request here is
 * sent twice.
 */
import { api, getToken } from "./api.js";
import { getAsk, passedUntil, setAsk, stepPassed, stepShut } from "./secondStep.js";

const SAY = {
  none: "This browser can't ask your phone. Open SCRBRD in an up-to-date Chrome, Safari or Edge.",
  stopped: "You stopped before it finished, so nothing changed. Press it again when you are ready.",
  // A browser says the same thing for "stopped" and "not here", so that a page cannot find out which phones exist.
  stoppedOrElsewhere: "Nothing was opened. Either it was stopped, or the phone you set up isn't this device. Press it again, and choose your phone.",
  unlocked: "This device has no fingerprint, face or PIN set, so it can't be used. Set one in its settings, or use your phone.",
  already: "This phone is already set up.",
  address: "This server has no address set for phones yet, so nothing can be set up or opened here. Tell SCRBRD's owner.",
  wrongAddress: "Phones can't be used at this web address. Open SCRBRD at the address your school was given.",
  offline: "SCRBRD could not be reached. Check your signal and try again.",
  other: "That did not work. Try again.",
};

/** A refusal in words. `code` is the server's, where it was the server's. */
export class StepError extends Error {
  /** @param {string} said @param {string} [code] @param {any} [data] */
  constructor(said, code = "", data = null) { super(said); this.name = "StepError"; this.said = said; this.code = code; this.data = data; }
}

/** One of the step's routes. @param {string} route @param {Record<string, unknown>} [body]  none: a GET @returns {Promise<any>} */
export async function step(route, body) {
  try {
    return await api(`/api/second-step/${route}`, body ? { method: "POST", body } : {});
  } catch (/** @type {any} */ e) {
    if (e?.code === "second_step_not_configured") throw new StepError(SAY.address, e.code);
    if (e?.code === "rate_limited") throw new StepError("Too many tries in a row. Wait a minute, then try again.", e.code);
    throw new StepError(e?.detail || (e?.status ? SAY.other : SAY.offline), e?.code ?? "", e?.data);
  }
}

/** The words for whatever was thrown here. @param {any} e */
export const saidOf = (e) => (e instanceof StepError ? e.said : SAY.other);

/** @type {Promise<boolean> | null} */
let address = null;
/** Has the server an address set for phones? Asked once a page. A failure is not an answer, and is asked again. */
export function addressSet() {
  address ??= api("/api/health").then((r) => r?.second_step === "configured", () => { address = null; return false; });
  return address;
}

const toBytes = (/** @type {string} */ s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const toText = (/** @type {ArrayBuffer} */ b) => {
  let s = "";
  for (const n of new Uint8Array(b)) s += String.fromCharCode(n);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** The browser's refusal, in words. @param {any} e @param {string} stopped */
function browserSaid(e, stopped) {
  const said = e?.name === "NotAllowedError" || e?.name === "AbortError" ? stopped
    : e?.name === "InvalidStateError" ? SAY.already
    : e?.name === "ConstraintError" || e?.name === "NotSupportedError" ? SAY.unlocked
    : e?.name === "SecurityError" ? SAY.wrongAddress : SAY.other;
  return new StepError(said, "browser");
}
const able = () => typeof window !== "undefined" && "PublicKeyCredential" in window && Boolean(navigator.credentials);

/** What to call this device in the list a confirmer reads. @param {string | null} attached */
function deviceName(attached) {
  const ua = navigator.userAgent;
  const here = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android phone"
    : /Windows/.test(ua) ? "Windows computer" : /Mac/.test(ua) ? "Mac" : "computer";
  return attached === "cross-platform" ? `Another device, from a ${here}` : here;
}

/**
 * Set this phone up, or another by its square code: the browser offers both.
 * @param {{ id: string, name: string, email?: string | null }} me
 * @returns {Promise<{ digits: string, digitsUntil: string, signedOut: boolean }>}
 */
export async function setUpPhone(me) {
  if (!able()) throw new StepError(SAY.none, "none");
  const c = await step("challenge", { for: "set_up" });
  /** @type {any} */ let made;
  try {
    made = await navigator.credentials.create({ publicKey: {
      challenge: toBytes(c.challenge), rp: { id: c.rpId, name: "SCRBRD" },
      user: { id: new TextEncoder().encode(me.id), name: me.email || me.name, displayName: me.name },
      pubKeyCredParams: c.algorithms.map((/** @type {number} */ alg) => ({ type: "public-key", alg })),
      authenticatorSelection: { userVerification: "required", residentKey: "preferred" },
      attestation: "none", timeout: 120000 } });
  } catch (e) { throw browserSaid(e, SAY.stopped); }
  const r = made?.response, publicKey = r?.getPublicKey?.();
  if (!publicKey || !r.getAuthenticatorData) throw new StepError(SAY.none, "none");
  return step("set-up", { credentialId: toText(made.rawId), clientData: toText(r.clientDataJSON), authenticatorData: toText(r.getAuthenticatorData()),
    publicKey: toText(publicKey), algorithm: r.getPublicKeyAlgorithm(), deviceName: deviceName(made.authenticatorAttachment) });
}

/** Touch the phone. True once passed; anything else is thrown in words. */
export async function passWithPhone() {
  if (!able()) throw new StepError(SAY.none, "none");
  const mine = await step("key");
  if (!mine.credentialId) throw new StepError("No phone is set up on this account. Set one up in Settings, under Your phone.", "not_set_up");
  const c = await step("challenge", { for: "pass" });
  /** @type {any} */ let got;
  try {
    got = await navigator.credentials.get({ publicKey: { challenge: toBytes(c.challenge), rpId: c.rpId, userVerification: "required", timeout: 120000,
      allowCredentials: [{ type: "public-key", id: toBytes(mine.credentialId) }] } });
  } catch (e) { throw browserSaid(e, SAY.stoppedOrElsewhere); }
  const r = got.response;
  passed(await step("pass", { credentialId: toText(got.rawId), clientData: toText(r.clientDataJSON), authenticatorData: toText(r.authenticatorData), signature: toText(r.signature) }));
  return true;
}

/** Pass with a printed code. @param {string} code */
export async function passWithCode(code) { passed(await step("code", { code })); return true; }

const passed = (/** @type {any} */ r) => { watchHidden(); stepPassed(r.passedUntil); };

// ── Two minutes hidden ──
const HIDDEN_MS = 120_000;
let watching = false, hiddenAt = 0;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let hiddenTimer;
/** Shut on the server, whoever's session it was when the page was hidden. */
function shutAway() {
  clearTimeout(hiddenTimer);
  if (!passedUntil()) return;
  stepShut("away");
  if (getToken()) step("lock", {}).catch(() => { /* the fifteen minutes end it */ });
}
/** A phone freezes a hidden page's timers, so the time away is measured again on coming back. */
function watchHidden() {
  if (watching) return;
  watching = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      hiddenTimer = setTimeout(shutAway, HIDDEN_MS);
    } else {
      clearTimeout(hiddenTimer);
      if (hiddenAt && Date.now() - hiddenAt >= HIDDEN_MS) shutAway();
      hiddenAt = 0;
    }
  });
}

/** Fill the ask, where the server has an address. */
export async function offerAsk() { if (await addressSet() && !getAsk()) setAsk(passWithPhone); }

/** Who confirms others, by role: the only people the confirming part is for. @param {{ role: string }[]} assignments */
export const confirmsOthers = (assignments) => assignments.some((a) => ["principal", "superadmin", "dso"].includes(a.role));
/** The owner: his phone and the turning on are his alone. @param {{ role: string, school?: string | null }[]} assignments */
export const isOwner = (assignments) => assignments.some((a) => a.role === "superadmin" && !a.school);
/** "482 913", and "4, 8, 2, 9, 1, 3" for a voice. @param {string} d */
export const inThrees = (d) => `${d.slice(0, 3)} ${d.slice(3)}`;
export const oneByOne = (/** @type {string} */ d) => [...d].join(", ");
/** "14:35", in South Africa. @param {string} iso */
export const clockWords = (iso) => new Date(iso).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Johannesburg" });
/** "24 December 2026" @param {string} iso */
export const dayOf = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Johannesburg" });
