import { useCallback } from "react";
import { T } from "../design/tokens.js";

/**
 * How things arrive and leave (docs/redesign/LITTLE_DETAILS.md, set 4). A menu drops and a dialog fades up, 8px at
 * most; loading bars fade into what loaded.
 *
 * WHAT LEAVES IS A COPY. React takes the real thing away at once, as it always did, so focus, Back and the next tap are
 * as before; a copy that cannot be tapped, focused, read aloud or found by a test fades over its place and goes. With
 * reduced motion (the system's or the ground display's) no copy is made and nothing moves.
 *
 * Its own style sheet, not the tokens', which the public pages carry too.
 */
const css = () => {
  const out = `${T.motion.micro} ${T.motion.ease} forwards!important`;
  return `
@media (prefers-reduced-motion:no-preference){
:root:not([data-reduce-motion]) .os-menu{animation:osMenuIn ${T.motion.control} ${T.motion.ease}}
@media (min-width:881px){
:root:not([data-reduce-motion]) .os-modal{animation:osFadeIn ${T.motion.control} ${T.motion.ease}}
:root:not([data-reduce-motion]) .os-modal-card{animation:osCardIn ${T.motion.control} ${T.motion.ease}}
}
}
@keyframes osFadeIn{from{opacity:0}}
@keyframes osMenuIn{from{opacity:0;transform:translateY(-8px)}}
@keyframes osCardIn{from{transform:translateY(8px)}}
@keyframes osMenuOut{to{opacity:0;transform:translateY(-8px)}}
@keyframes osFadeOut{to{opacity:0}}
@keyframes osCardOut{to{transform:translateY(8px)}}
@keyframes osSheetOut{to{transform:translateY(28px)}}
.os-gone,.os-gone *{animation:none!important;transition:none!important;pointer-events:none!important}
.os-gone.os-menu{animation:osMenuOut ${out}}
.os-gone.os-modal{animation:osFadeOut ${out}}
.os-gone.os-modal .os-modal-card{animation:osCardOut ${out}}
@media (max-width:880px){.os-gone.os-modal .os-modal-card{animation-name:osSheetOut!important}}
`;
};
/** Added once, as the first menu, dialog or bars are put on the screen (before it is painted). */
let added = false;
function addSheet() {
  if (added) return;
  added = true;
  const sheet = document.createElement("style");
  sheet.textContent = css();
  document.head.appendChild(sheet);
}

const still = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.hasAttribute("data-reduce-motion");
const ms = () => parseInt(T.motion.micro, 10);

/** A picture of an element and nothing else: no name, role or test id, no taps, no focus. */
function copyOf(node) {
  const copy = node.cloneNode(true);
  for (const el of [copy, ...copy.querySelectorAll("*")]) for (const a of ["data-testid", "role", "name", "aria-modal", "autofocus"]) el.removeAttribute(a);
  if (copy.querySelectorAll) for (const el of copy.querySelectorAll("input[id],select[id],textarea[id],h3[id]")) el.removeAttribute("id");
  copy.classList.add("os-gone");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  return copy;
}

/** A menu or a dialog that has just been taken away. */
function leave(node) {
  const parent = node?.parentNode;
  if (!parent || still()) return;
  const inner = node.querySelector(".os-modal-card") ?? node, scrolled = inner.scrollTop, copy = copyOf(node);
  queueMicrotask(() => {
    // Still there (React only let go of it for a moment), its page gone, or one dialog handing over to the next.
    if (node.isConnected || !parent.isConnected || (node.classList.contains("os-modal") && document.querySelector(".os-modal:not(.os-gone)"))) return;
    document.querySelectorAll(".os-gone").forEach((g) => g.remove());   // never more than one, however fast
    parent.appendChild(copy);
    (copy.querySelector(".os-modal-card") ?? copy).scrollTop = scrolled;
    setTimeout(() => copy.remove(), ms() + 40);
  });
}

/** Loading bars that have just given way: they fade out over where they were, and what took their place fades in. */
function giveWay(node) {
  if (!node?.isConnected || still()) return;
  const box = node.getBoundingClientRect();
  if (!box.height) return;
  const above = [];
  for (let p = node.parentElement; p && p !== document.body; p = p.parentElement) above.push([p, new Set(p.children)]);
  const copy = copyOf(node), over = node.closest(".os-modal") ? 1001 : 1;
  queueMicrotask(() => {
    const [kept, had] = above.find(([p]) => p.isConnected) ?? [];
    if (node.isConnected || !kept || kept.querySelector("[data-testid='skeleton']")) return;
    for (const c of kept.children) if (!had.has(c)) c.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: ms() });
    Object.assign(copy.style, { position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, margin: "0", zIndex: String(over) });
    document.body.appendChild(copy);
    copy.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: ms(), fill: "forwards" });
    setTimeout(() => copy.remove(), ms() + 40);
  });
}

/** A callback ref that keeps `ref` as a plain one would, and hands the element to `going` as it is taken away. */
function useGoing(going, ref) {
  return useCallback((node) => {
    if (node) { addSheet(); ref.current = node; }
    else { going(ref.current); ref.current = null; }
  }, [going, ref]);
}
export const useLeaves = (ref) => useGoing(leave, ref);
export const useGivesWay = (ref) => useGoing(giveWay, ref);
