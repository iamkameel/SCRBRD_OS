/**
 * `vite build` is the production build whatever NODE_ENV the shell has: the demonstration's server runs with
 * NODE_ENV=development, and its client was built with React's development version until 2 Jan 2027.
 *   node apps/web/test/build-mode.test.mjs
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

let pass = 0, fail = 0;
const ok = (/** @type {string} */ n, /** @type {boolean} */ c, /** @type {unknown} */ d = "") => { if (c) pass++; else { fail++; console.log("  ✗", n, d); } };
const config = new URL("../vite.config.js", import.meta.url).href;
/** NODE_ENV once the config has loaded, for `vite <command>`. @param {string} command @param {string | undefined} env */
const after = (command, env) => execFileSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(config)}); process.stdout.write(String(process.env.NODE_ENV));`, command],
  { env: { ...process.env, NODE_ENV: env }, cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8" });

ok("a build in a development shell is a production build", after("build", "development") === "production", after("build", "development"));
ok("...and in a shell that says nothing", after("build", undefined) === "production");
ok("the dev server keeps the shell's own", after("dev", "development") === "development");
console.log("─".repeat(52));
console.log(`BUILD MODE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
