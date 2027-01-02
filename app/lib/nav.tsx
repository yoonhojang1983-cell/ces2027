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
  | { kind: "booth"; id: string } // the records of one visit (a schedule item)
  | { kind: "brief"; date: string }
  | null;

export interface Nav {
  tab: Tab;
  setTab: (t: Tab) => void;
  /** Opens a sheet. `instead`: takes the place of that kind of sheet if it is still open (a saved form), so back skips it. */
  open: (o: Overlay, instead?: NonNullable<Overlay>["kind"]) => void;
  showOnMap: (booth?: string, hallKey?: string) => void;
  record: (companyId?: string, scheduleId?: string) => void;
  mapFocus: { booth?: string; hall?: string } | null;
  planView: PlanView;
  setPlanView: (v: PlanView) => void;
  recordTarget: { companyId?: string; scheduleId?: string } | null;
  shareStatus: ShareStatus;
  mem: Record<string, unknown>; // what the open tab wants to find again when the user comes back to it
}

export const NavCtx = createContext<Nav | null>(null);
export const useNav = () => useContext(NavCtx)!;

/** useState that is still there when the user comes back to this tab with "back" (a search, the chosen day). */
export function useKept<T>(name: string, init: T) {
  const { mem } = useNav();
  const [v, setV] = useState<T>(name in mem ? (mem[name] as T) : init);
  const set = useCallback((x: T) => (void (mem[name] = x), setV(x)), [mem, name]);
  return [v, set] as const;
}
