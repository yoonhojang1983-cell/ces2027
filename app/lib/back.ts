// Going back, one step at a time, with the phone's back button and with the [뒤로] key on the screen.
// Every step into the app (another tab, a sheet, a sheet on a sheet) is one layer here and one entry in the
// browser's history, so both kinds of "back" run through the same place: the popstate handler below.
//   history:  … page | guard n=0 | n=1 | n=2 …        layers: [1, 2, …]  each knows how to undo itself
import { useEffect, useRef } from "react";

interface Layer {
  n: number;
  undo: () => void;
  dead: boolean; // its screen is already gone; going back passes over it
}
const MAX = 40; // browsers keep 50 entries; past this the oldest steps are forgotten
const sid = Math.random().toString(36).slice(2); // entries of an earlier page load are not ours

let layers: Layer[] = [];
let moving: ReturnType<typeof setTimeout> | undefined; // history.go() answers later, with a popstate
let waiting: (() => void)[] = [];
let owner: unknown; // the screen these layers belong to
let hint = () => {};
let outside: ReturnType<typeof setTimeout> | undefined; // back was pressed on the first screen: once more leaves

const top = () => layers[layers.length - 1];
const depth = () => top()?.n ?? 0;
const push = (n: number) => {
  if (outside) inside();
  history.pushState({ sid, n }, "");
};
const here = () => history.state as { sid?: string; n?: number; guard?: unknown } | null;

/** Runs now, or right after the history step under way. */
export function whenStill(f: () => void) {
  if (moving) waiting.push(f);
  else f();
}

function travel(by: number) {
  clearTimeout(moving);
  // The answer normally comes within a few milliseconds. If it does not, look where the browser really is.
  moving = setTimeout(() => (here()?.sid === sid ? arrive(here()!.n ?? 0) : popped()), 600);
  history.go(by);
}

/** The history now stands at entry n: undo every layer above it. */
function arrive(n: number) {
  clearTimeout(moving);
  moving = undefined;
  let gone = 0;
  let live = 0;
  while (layers.length && top().n > n) {
    const l = layers.pop()!;
    gone++;
    if (!l.dead) {
      live++;
      l.undo();
    }
  }
  if (n > depth()) travel(depth() - n); // "forward" on a PC: there is nothing to go forward to
  else if (gone && !live && layers.length) travel(-1); // only screens already gone: one more
  while (waiting.length && !moving) waiting.shift()!();
}

/** The first entry goes back on top: the user stayed after all. */
function inside() {
  clearTimeout(outside);
  outside = undefined;
  history.pushState({ sid, n: 0 }, "");
}

function popped() {
  const s = here();
  if (s?.sid === sid) {
    clearTimeout(outside);
    outside = undefined;
    return arrive(s.n ?? 0);
  }
  // Below our first entry. Wait here for two seconds: a second press is then the browser's own and leaves the app.
  if (outside) return history.back(); // an older entry of this page still lay below
  outside = setTimeout(inside, 2000);
  hint();
  arrive(0);
}

/** Starts the history for `who` (the same object when React only runs the effect again).
 *  `onEdge` is called when back is pressed on the first screen. */
export function startBack(who: unknown, onEdge: () => void) {
  hint = onEdge;
  const s = here();
  window.addEventListener("popstate", popped);
  if (who !== owner) {
    owner = who;
    layers = [];
    waiting = [];
    const n = s?.sid ? (s.n ?? 0) : 0;
    if (!s?.sid && !s?.guard) push(0);
    else {
      // After a reload or a new sign-in the old steps still lie below: go under them, so leaving takes no extra presses.
      history.replaceState({ sid, n }, "");
      if (n) {
        history.go(-n);
        clearTimeout(moving);
        moving = setTimeout(rebase, 600);
        window.addEventListener("popstate", rebase, { once: true, capture: true });
      }
    }
  }
  return () => window.removeEventListener("popstate", popped);
}
/** Whatever entry we reached becomes our first one. */
function rebase(e?: unknown) {
  window.removeEventListener("popstate", rebase, { capture: true });
  if (e || here()?.sid === sid) history.replaceState({ sid, n: 0 }, "");
  if (!e) arrive(0); // otherwise `popped` hears the same event next
}

/** One step into the app; `undo` brings back the screen before it. Call inside whenStill(). */
export function step(undo: () => void) {
  const l: Layer = { n: depth() + 1, undo, dead: false };
  if (layers.length >= MAX) {
    // Full: forget the second step (the first one leads Home) and move the others down by one entry.
    layers.splice(1, 1);
    for (const x of layers.slice(1)) x.n--;
    l.n--;
    layers.push(l);
    return;
  }
  layers.push(l);
  push(l.n);
}

/** One step back; false when there is nothing to go back to. */
export function goBack(): boolean {
  if (moving) return true; // a double tap is one step
  if (!layers.length) return false;
  travel(-1);
  return true;
}

/** Back by several steps at once, down to `count` layers; `done` runs there before anything else that waits. */
export function backTo(count: number, done?: () => void) {
  if (count >= layers.length) return done?.();
  travel((layers[count - 1]?.n ?? 0) - depth());
  if (done) waiting.unshift(done);
}
export const steps = () => layers.length;

/** A sheet outside the App's own places: back calls `close`. Call the result when the sheet is gone. */
export function cover(close: () => void): () => void {
  const l: Layer = { n: 0, undo: close, dead: false };
  whenStill(() => {
    if (l.dead) return;
    l.n = depth() + 1;
    layers.push(l);
    push(l.n);
  });
  return () => {
    l.dead = true;
    // Closed with its own key: take its entry, and only its own, off the history too.
    whenStill(() => {
      if (top() !== l) return; // back closed it, or something lies on it: then back passes over it later
      travel(-1);
      layers.pop();
    });
  };
}

/** While `active`, back calls `close` instead of leaving the screen underneath (a memo, one record, a photo). */
export function useBackClose(active: boolean, close: () => void) {
  const fn = useRef(close);
  fn.current = close;
  useEffect(() => (active ? cover(() => fn.current()) : undefined), [active]);
}
