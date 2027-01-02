import { createContext, useCallback, useContext, useState } from "react";
import type { ShareStatus } from "./location";

export type Tab = "home" | "plan" | "record" | "companies" | "summary";
export type PlanView = "route" | "google" | "booth";
export type Overlay =
  | { kind: "interpret" }
  | { kind: "cards"; card?: number }
  | { kind: "notices" }
  | { kind: "sos" }
  | { kind: "settings" }
  | { kind: "guide" } // the how-to film
  | { kind: "company"; id: string }
  | { kind: "mates"; focus?: string }
  | { kind: "amenities"; at?: import("./route").StopKey }
  | { kind: "routeMap"; date: string; team?: string }
  | { kind: "editItem"; id?: string; date: string; visit?: boolean; arrive?: boolean }
  | { kind: "officialMap"; id: string }
  | { kind: "reference"; booth?: string } // other booths, the official maps and sites
  | { kind: "docs" } // the trip documents
  | { kind: "doc"; id: string }
  | { kind: "docPage"; id: string; page: number } // one page, to zoom into
  | { kind: "booth"; id: string } // the records of one visit (a schedule item)
  | { kind: "brief"; date: string }
  | null;

export interface Nav {
  tab: Tab;
  setTab: (t: Tab) => void;
  /** Opens a sheet. `instead`: takes the place of that kind of sheet if it is still open (a saved form), so back skips it. */
  open: (o: Overlay, instead?: NonNullable<Overlay>["kind"]) => void;
  /** The day's floor plan (today's, or that of `date`). A booth outside the day is opened in the "reference" sheet instead. */
  showOnMap: (booth?: string, date?: string) => void;
  record: (companyId?: string, scheduleId?: string) => void;
  mapFocus: { booth?: string; date?: string } | null;
  planView: PlanView;
  setPlanView: (v: PlanView) => void;
  recordTarget: { companyId?: string; scheduleId?: string } | null;
  shareStatus: ShareStatus;
  mem: Record<string, unknown>; // what the open tab wants to find again when the user comes back to it
}

export const NavCtx = createContext<Nav | null>(null);
export const useNav = () => useContext(NavCtx)!;

type Kept = Record<string, unknown>;
const sheets = new WeakMap<object, Kept>();
/** What one opened sheet keeps while another lies on it: found again with "back", empty when the sheet is opened anew. */
export function keptBy(overlay: object): Kept {
  if (!sheets.has(overlay)) sheets.set(overlay, {});
  return sheets.get(overlay)!;
}

/** useState that is still there when the user comes back to this tab with "back" (a search, the chosen day). `keep`: kept with a sheet instead of the tab. */
export function useKept<T>(name: string, init: T, keep?: Kept) {
  const nav = useNav();
  const mem = keep ?? nav.mem;
  const [v, setV] = useState<T>(name in mem ? (mem[name] as T) : init);
  const set = useCallback((x: T) => (void (mem[name] = x), setV(x)), [mem, name]);
  return [v, set] as const;
}
