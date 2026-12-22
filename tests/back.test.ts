import { beforeEach, describe, expect, it, vi } from "vitest";

// A small browser history: go() answers later, with a popstate, as in Chrome.
function fakeBrowser() {
  const entries: unknown[] = [null];
  let at = 0;
  const hears: { f: () => void; once?: boolean; first?: boolean }[] = [];
  let quit = 0;
  let deaf = false; // the browser does not move
  const pop = () => { for (const h of [...hears].sort((a, b) => Number(!!b.first) - Number(!!a.first))) { if (h.once) hears.splice(hears.indexOf(h), 1); (h.f as (e: unknown) => void)({}); } };
  const history = {
    get state() { return entries[at]; },
    pushState(s: unknown) { entries.splice(++at, Infinity, s); },
    replaceState(s: unknown) { entries[at] = s; },
    go(by: number) {
      setTimeout(() => {
        const to = at + by;
        if (deaf) return;
        if (to < 0 || to >= entries.length) return;
        at = to;
        pop();
      }, 5);
    },
    back() { this.go(-1); },
  };
  vi.stubGlobal("history", history);
  vi.stubGlobal("window", {
    addEventListener: (_: string, f: () => void, o?: { once?: boolean; capture?: boolean }) => void hears.push({ f, once: o?.once, first: o?.capture }),
    removeEventListener: (_: string, f: () => void) => { const i = hears.findIndex((h) => h.f === f); if (i >= 0) hears.splice(i, 1); },
  });
  // The phone's own key leaves the app at the bottom of the list; history.back() there does nothing.
  const press = () => { if (at === 0) quit++; history.back(); vi.advanceTimersByTime(10); };
  return { depth: () => at, press, history, quit: () => quit, deafen: (x: boolean) => (deaf = x), reload: () => void (hears.length = 0) };
}

describe("back", () => {
  let b: ReturnType<typeof fakeBrowser>;
  let m: typeof import("../app/lib/back");
  let place: string;
  let left: number;
  const go = (to: string) => m.whenStill(() => { const from = place; m.step(() => (place = from)); place = to; });
  const tick = () => vi.advanceTimersByTime(50);
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    b = fakeBrowser();
    m = await import("../app/lib/back");
    place = "home";
    left = 0;
    m.startBack(m, () => left++);
  });

  it("walks back one screen at a time, by the phone's key or the one on the screen", () => {
    go("plan"); go("booth"); go("company");
    b.press();
    expect(place).toBe("booth");
    expect(m.goBack()).toBe(true); tick();
    expect(place).toBe("plan");
    b.press();
    expect(place).toBe("home");
    expect(m.goBack()).toBe(false);
    expect(left).toBe(0);
    b.press();
    expect(left).toBe(1);
    expect(b.quit()).toBe(0); // still in the app
    b.press();
    expect(b.quit()).toBe(1); // twice in a row leaves
  });

  it("takes a double tap as one step", () => {
    go("plan"); go("booth");
    m.goBack(); m.goBack(); tick();
    expect(place).toBe("plan");
  });

  it("drops several steps at once, and a move asked for meanwhile comes after", () => {
    go("plan"); go("booth"); go("company");
    m.backTo(1);
    go("record");
    tick();
    expect(place).toBe("record");
    b.press();
    expect(place).toBe("plan");
    b.press();
    expect(place).toBe("home");
  });

  it("never outgrows the browser's list of entries", () => {
    for (let i = 0; i < 100; i++) go(`p${i}`);
    expect(b.depth()).toBeLessThan(45);
    let n = 0;
    while (m.goBack()) { tick(); n++; }
    expect(n).toBe(40);
    expect(place).toBe("home");
  });

  it("does nothing on forward", () => {
    go("plan");
    b.press();
    b.history.go(1); tick();
    expect(place).toBe("home");
    expect(b.depth()).toBe(1);
  });

  it("comes home when the browser jumps below the app's first entry", () => {
    go("plan"); go("booth");
    b.history.go(-3); tick();
    expect(left).toBe(1);
    expect(place).toBe("home");
    go("plan"); b.press();
    expect(place).toBe("home");
  });

  it("closes only the sheet on top, by back or by its own key", () => {
    go("plan"); go("booth");
    let memo = true;
    const open = () => { memo = true; const off = m.cover(() => { memo = false; off(); }); return off; };
    open();
    b.press();
    expect([memo, place]).toEqual([false, "booth"]);
    const off = open();
    off(); tick(); // saved: the memo goes by itself
    expect(place).toBe("booth");
    b.press();
    expect(place).toBe("plan");
  });

  it("passes over a sheet that went away under another screen", () => {
    go("plan");
    const off = m.cover(() => {});
    go("record");
    off(); tick();
    b.press(); // to the plan, where the sheet used to be
    expect(place).toBe("plan");
    m.goBack(); tick();
    expect(place).toBe("home");
  });

  it("asks again when the second press comes late or after another move", () => {
    b.press();
    vi.advanceTimersByTime(2100);
    b.press();
    expect([left, b.quit()]).toEqual([2, 0]);
    go("plan");
    b.press();
    expect([place, left, b.quit()]).toEqual(["home", 2, 0]);
  });

  it("leaves in two presses after a reload deep in the app", async () => {
    go("plan"); go("booth"); go("company");
    b.reload();
    vi.resetModules();
    m = await import("../app/lib/back"); // the page loaded anew, the browser's list did not
    place = "home"; left = 0;
    m.startBack(m, () => left++);
    go("record"); tick(); // pressed at once
    expect(place).toBe("record");
    b.press(); b.press();
    expect([place, left, b.quit()]).toEqual(["home", 1, 0]);
    b.press();
    expect(b.quit()).toBe(1);
  });

  it("starts over for a new sign-in, not when the same screen runs its effect again", () => {
    go("plan"); go("booth");
    m.startBack(m, () => left++)();
    expect(m.steps()).toBe(2);
    place = "home";
    m.startBack({}, () => left++); tick();
    expect([m.steps(), b.depth()]).toEqual([0, 1]);
  });

  it("keeps the screens when the browser does not move", () => {
    go("plan"); go("booth");
    b.deafen(true);
    m.goBack(); vi.advanceTimersByTime(700);
    expect(place).toBe("booth");
    b.deafen(false);
    b.press();
    expect(place).toBe("plan");
  });

  it("at the limit, back still goes to the screen just before", () => {
    for (let i = 0; i < 45; i++) go(`p${i}`);
    b.press();
    expect(place).toBe("p43");
  });

  it("reaches Home before it follows a tab chosen meanwhile", () => {
    go("plan"); go("company"); go("notes");
    m.goBack();
    m.whenStill(() => m.backTo(0, () => (place = "home")));
    go("plan"); tick();
    expect([place, m.steps()]).toEqual(["plan", 1]);
    b.press();
    expect(place).toBe("home");
  });
});
