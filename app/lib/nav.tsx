import { createContext, useContext } from "react";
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
  | { kind: "routeMap"; date: string }
  | { kind: "editItem"; id?: string; date: string; visit?: boolean; arrive?: boolean }
  | { kind: "officialMap"; id: string }
  | { kind: "booth"; id: string } // the records of one visit (a schedule item)
  | { kind: "brief"; date: string }
  | null;

export interface Nav {
  tab: Tab;
  setTab: (t: Tab) => void;
  open: (o: Overlay) => void;
  showOnMap: (booth?: string, hallKey?: string) => void;
  record: (companyId?: string, scheduleId?: string) => void;
  mapFocus: { booth?: string; hall?: string } | null;
  planView: PlanView;
  setPlanView: (v: PlanView) => void;
  recordTarget: { companyId?: string; scheduleId?: string } | null;
  shareStatus: ShareStatus;
}

export const NavCtx = createContext<Nav | null>(null);
export const useNav = () => useContext(NavCtx)!;
