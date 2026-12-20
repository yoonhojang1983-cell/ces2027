import { createContext, useContext } from "react";
import type { ShareStatus } from "./location";

export type Tab = "today" | "map" | "record" | "companies" | "summary";
export type Overlay =
  | { kind: "interpret" }
  | { kind: "cards"; card?: number }
  | { kind: "notices" }
  | { kind: "sos" }
  | { kind: "settings" }
  | { kind: "company"; id: string }
  | null;

export interface Nav {
  tab: Tab;
  setTab: (t: Tab) => void;
  open: (o: Overlay) => void;
  showOnMap: (booth?: string, hallKey?: string) => void;
  record: (companyId?: string, scheduleId?: string) => void;
  mapFocus: { booth?: string; hall?: string } | null;
  recordTarget: { companyId?: string; scheduleId?: string } | null;
  shareStatus: ShareStatus;
}

export const NavCtx = createContext<Nav | null>(null);
export const useNav = () => useContext(NavCtx)!;
