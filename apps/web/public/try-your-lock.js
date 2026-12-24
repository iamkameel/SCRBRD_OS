// The script of /try-your-lock.html: does this device's screen lock work with
// WebAuthn? It talks to no server and stores nothing; the key's public half is
// held in memory until the page is closed, and is never shown or copied.
(() => {
  const $ = (id) => document.getElementById(id);
  const TIMEOUT_MS = 60000;
  const results = { check: "not tried", setup: "not tried", again: "not tried" };
  /** @type {null | { id: ArrayBuffer, spki: ArrayBuffer, alg: number }} */
  let key = null;
  let busy = false;

  const random = () => crypto.getRandomValues(new Uint8Array(32));
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  function browserName(ua) {
    for (const [name, re] of [
      ["Edge", /(?:Edg|EdgA|EdgiOS)\/(\d+)/], ["Samsung Internet", /SamsungBrowser\/(\d+)/],
      ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/], ["Chrome", /(?:Chrome|CriOS)\/(\d+)/], ["Safari", /Version\/(\d+).*Safari/],
    ]) {
      const m = ua.match(re);
      if (m) return `${name} ${m[1]}`;
    }
    return "another browser";
  }
  function deviceType(ua) {
    if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
    if (/iPhone/.test(ua)) return "iPhone";
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
    if (/Windows/.test(ua)) return "Windows computer";
    if (/Macintosh/.test(ua)) return "Mac";
    return "another device";
  }
  function summarise() {
    $("summary").value = [
      "SCRBRD screen lock test",
      `Browser: ${browserName(navigator.userAgent)}`,
      `Device: ${deviceType(navigator.userAgent)}`,
      `1. Can it do it: ${results.check}`,
      `2. Set it up: ${results.setup}`,
      `3. Ask me again: ${results.again}`,
    ].join("\n");
  }
  function say(step, text, state = "") {
    const box = $(`${step}-result`);
    box.dataset.state = state;
    box.textContent = text;
  }

  const SUPPORTED = !!(window.PublicKeyCredential && navigator.credentials && window.crypto?.subtle);
  const UNSUPPORTED = "This browser cannot do it. Open this page in Chrome (Android or Windows), Safari (iPhone) or Edge, and update it if it is old.";

  /** A failed create or get, in words. The browser reports cancelling and running out of time the same way. */
  function explain(e, ms) {
    const name = e?.name || "Error";
    if (name === "NotAllowedError" || name === "AbortError") {
      return ms >= TIMEOUT_MS - 2000
        ? { short: "timed out", text: "It waited too long. Press the button again and answer within a minute." }
        : { short: "cancelled or not confirmed", text: "It was cancelled, or your device did not confirm it was you. Press the button again. If it never asks for a fingerprint, face or PIN, set a screen lock in your device's settings first." };
    }
    if (name === "NotSupportedError") return { short: "not supported", text: UNSUPPORTED };
    if (name === "ConstraintError" || name === "InvalidStateError") {
      return { short: "no screen lock set up", text: "Your device could not check that it is you. Set a screen lock (PIN, fingerprint or face) in its settings, then try again." };
    }
    if (name === "SecurityError") return { short: "page address refused", text: "The browser will not do it at this web address. Check the address starts with https and is the one you were given." };
    return { short: `failed (${name})`, text: `It did not work (${name}). Close the page, open it again and retry. If it happens again, send the results below.` };
  }

  /** An ES256 signature arrives as DER (two integers); WebCrypto wants them as two 32-byte halves. */
  function derToRaw(der) {
    const out = new Uint8Array(64);
    let at = der[1] & 0x80 ? 2 + (der[1] & 0x7f) : 2;
    for (const end of [32, 64]) {
      const len = der[at + 1];
      let n = der.subarray(at + 2, at + 2 + len);
      at += 2 + len;
      while (n.length > 32) n = n.subarray(1);
      out.set(n, end - n.length);
    }
    return out;
  }
  async function signatureGood(response) {
    const es = key.alg === -7;
    const algorithm = es ? { name: "ECDSA", namedCurve: "P-256" } : { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
    const publicKey = await crypto.subtle.importKey("spki", key.spki, algorithm, false, ["verify"]);
    const auth = new Uint8Array(response.authenticatorData);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", response.clientDataJSON));
    const signed = new Uint8Array(auth.length + hash.length);
    signed.set(auth);
    signed.set(hash, auth.length);
    const signature = new Uint8Array(response.signature);
    return crypto.subtle.verify(es ? { name: "ECDSA", hash: "SHA-256" } : algorithm, publicKey, es ? derToRaw(signature) : signature, signed);
  }

  const steps = {
    async check() {
      if (!SUPPORTED) { results.check = "no, browser not supported"; return say("check", UNSUPPORTED, "bad"); }
      const can = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
      results.check = can ? "yes" : "no";
      say("check", can
        ? "Yes. This device can check that it is you. Go on to step 2."
        : "No. Set a screen lock (PIN, fingerprint or face) in your device's settings, then press this again. You can still try step 2.", can ? "ok" : "bad");
    },
    async setup() {
      if (!SUPPORTED) { results.setup = "browser not supported"; return say("setup", UNSUPPORTED, "bad"); }
      say("setup", "Waiting for your device…");
      const began = performance.now();
      try {
        const made = await navigator.credentials.create({ publicKey: {
          challenge: random(),
          rp: { id: location.hostname, name: "SCRBRD test" },
          user: { id: random(), name: "SCRBRD test", displayName: "SCRBRD test" },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
          authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
          attestation: "none",
          timeout: TIMEOUT_MS,
        } });
        const spki = made.response.getPublicKey?.();
        if (!spki) { results.setup = "browser too old"; return say("setup", "This browser is too old for the test. Update it and try again.", "bad"); }
        key = { id: made.rawId, spki, alg: made.response.getPublicKeyAlgorithm() };
        const secs = ((performance.now() - began) / 1000).toFixed(1);
        results.setup = `worked, ${secs} seconds`;
        say("setup", `It worked, in ${secs} seconds. Go on to step 3.`, "ok");
      } catch (e) {
        const why = explain(e, performance.now() - began);
        results.setup = why.short;
        say("setup", why.text, "bad");
      }
    },
    async again() {
      if (!key) return say("again", "Do step 2 first. If you closed or reloaded the page, do step 2 again.", "bad");
      say("again", "Waiting for your device…");
      const challenge = random();
      const began = performance.now();
      try {
        const got = await navigator.credentials.get({ publicKey: {
          challenge,
          rpId: location.hostname,
          allowCredentials: [{ type: "public-key", id: key.id }],
          userVerification: "required",
          timeout: TIMEOUT_MS,
        } });
        const secs = ((performance.now() - began) / 1000).toFixed(1);
        const data = JSON.parse(new TextDecoder().decode(got.response.clientDataJSON));
        const auth = new Uint8Array(got.response.authenticatorData);
        const rp = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(location.hostname)));
        const genuine = data.type === "webauthn.get" && data.challenge === b64url(challenge)
          && same(auth.subarray(0, 32), rp) && await signatureGood(got.response);
        if (!genuine) {
          results.again = "answer did not check out";
          return say("again", "Your device answered, but the answer did not check out. Send the results below.", "bad");
        }
        if (!(auth[32] & 0x04)) {
          results.again = "did not check it was you";
          return say("again", "Your device answered without checking it was you. Set a screen lock and try again.", "bad");
        }
        results.again = `worked, ${secs} seconds`;
        say("again", `It worked. Your device checked it was you, in ${secs} seconds.`, "ok");
      } catch (e) {
        const why = explain(e, performance.now() - began);
        results.again = why.short;
        say("again", why.text, "bad");
      }
    },
  };

  for (const [id, run] of Object.entries(steps)) {
    $(id).addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      for (const other of Object.keys(steps)) $(other).setAttribute("aria-disabled", "true");
      say(id, "");
      try { await run(); } finally {
        busy = false;
        for (const other of Object.keys(steps)) $(other).removeAttribute("aria-disabled");
        say("copy", "");
        summarise();
      }
    });
  }
  $("copy").addEventListener("click", async () => {
    say("copy", "");
    try {
      await navigator.clipboard.writeText($("summary").value);
      say("copy", "Copied. Paste it into a message.", "ok");
    } catch {
      $("summary").select();
      say("copy", "Could not copy by itself. The text is selected: press and hold it (or Ctrl+C) and choose Copy.", "bad");
    }
  });
  summarise();
})();
