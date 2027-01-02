export type Role = "lead" | "collector" | "member" | "admin";

export interface Member {
  id: string;
  name: string;
  title: string;
  team: "A" | "B";
  role: Role;
}

export interface Company {
  id: string;
  status: string; // 방문 · 선택 · 보류 · 테크투어
  name: string;
  field?: string;
  country?: string;
  product?: string;
  booth?: string;
  hall?: string;
  grade?: string;
  score?: number;
  /** Pre-trip 5-factor scores, 1–5 each (기술성·권리성·시장성·사업성·전략 정합도); halves are two scorers' average. */
  pre?: number[];
  date?: string;
  team?: string;
  near?: string;
  minutes?: number;
  rank?: number | string;
  summary?: string;
  short?: string;
  tour?: string;
  point?: string;
  links?: CompanyLinks; // official material, checked by hand before it goes into the seed
}

export interface CompanyLinks {
  website?: string;
  ces?: string; // CES exhibitor page
  video?: string; // YouTube watch URL
  brochure?: string;
  image?: string;
}

export interface ScheduleItem {
  id: string;
  date: string;
  team: string;
  start: string;
  minutes: number;
  kind: string;
  title: string;
  place: string;
  note: string;
  /** Changed on site by a member of the team (applied from the relay's schedule changes). */
  edited?: { by: string; at: number; from?: ScheduleItem; pending?: boolean };
  /** Cancelled on site: still listed (struck through), left out of routes, maps and "now / next". */
  cancelled?: boolean;
}

export interface ScheduleEdit {
  id: string; // this change
  schedule: string; // the item changed (or a new id for an added item)
  scope: string; // team
  by: string;
  at: number;
  reset?: boolean; // back to the plan
  deleted?: boolean; // cancelled
  date?: string;
  start?: string;
  minutes?: number;
  kind?: string;
  title?: string;
  place?: string;
  note?: string;
}

export interface Place {
  id: string;
  kind: string;
  name: string;
  osm: string;
}

/** [x, y, hallKey, index, polygonPath, exhibitorName] */
export type Booth = [number, number, string, number, string, string];
/** [fromStop, toStop, hallKey, path] */
export type RouteLeg = [number, number, string, string];

export interface Tour {
  no: string;
  date: string;
  dow: string;
  time: string;
  theme: string;
  venue: string;
  key: string;
  stops: [string, string, string, string, string][];
}

export interface Seed {
  version: string;
  members: Member[];
  companies: Company[];
  tourCompanies: Company[];
  schedule: ScheduleItem[];
  tours: Record<string, Tour>;
  routes: Record<string, RouteLeg[]>;
  booths: Record<string, Booth>;
  places: Place[];
  legs?: Record<string, Leg>; // street paths between buildings, "a>b" (build-legs.mjs)
  mymaps?: string; // id of the delegation's Google My Maps map (shared with members only)
  brand?: { hotel?: string }; // the hotel's logo as a data URL (private seed only)
  photosV?: string; // version of the company photo package (relay action "photos")
  mapsV?: string; // version of the official campus map package (relay action "maps")
  exhibitorsV?: string; // version of the full CES exhibitor directory (relay action "exhibitors")
  docs?: TripDoc[]; // the trip documents kept on the device (relay actions "doc" and "doc.file")
}

/** A trip document as the seed lists it. Its pages come apart, as one package per document. */
export interface TripDoc {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD, the day this version was made
  pages: number;
  size: number; // bytes to download
  v: string;
  sections: [string, number][]; // [label, page from 1]
  file: { name: string; type: "pdf" | "hwpx"; size: number }; // the original
}

/** An official CES campus map kept on the device: its PDF pages as images. */
export interface OfficialMap {
  id: string; // lvcc | venetian | cspace
  label: string;
  pdf: string; // the original PDF on ces.tech
  pages: { w: number; h: number; src: string }[];
}

export interface Notice {
  id: string;
  from: string;
  scope: "all" | "A" | "B";
  body: string;
  important: boolean;
  at: number;
  acked: boolean;
  readers?: string[];
  sos?: boolean;
  pos?: { lat: number; lng: number; acc: number; at: number }; // SOS position, held a few hours by the relay
}

export interface MemberLocation {
  id: string;
  lat: number;
  lng: number;
  acc: number;
  hall: string;
  at: number;
}

export interface CheckinRow {
  member: string;
  schedule: string;
  arrive?: number;
  leave?: number;
  /** The item's name and place when the member checked in (as that member's team planned it). */
  title?: string;
  place?: string;
}

export interface News {
  now: number;
  notices: Notice[];
  locations: MemberLocation[];
  checkins: CheckinRow[];
  edits?: ScheduleEdit[];
  otherEdits?: ScheduleEdit[]; // the other team's, without memos
  evals?: EvalRow[];
  picks?: PickRow[];
}

/** A team's choice at the meeting: a company with no score (tech-tour stop, booth named on site) worth seeing again. */
export interface PickRow {
  team: string;
  company: string;
  name?: string;
  on: boolean;
  date: string;
  by: string;
  at: number;
  rev?: string;
  // On this phone only, until the relay shows the choice:
  sent?: boolean;
  sentAt?: number;
  refused?: boolean;
}

/** A team's agreed field re-score of one company, entered at the daily meeting (latest save wins). */
export interface EvalRow {
  team: string;
  company: string;
  name?: string;
  date: string;
  f: number[]; // five factors, whole points 1–5
  total: number; // sum × 4, out of 100
  note: string;
  by: string;
  at: number;
  /** The id of the save (its outbox key): the relay keeps it, so a phone knows its own save by id, not by clock. */
  rev?: string;
  // On this phone only, until the relay shows the save:
  pending?: boolean; // waiting to be sent
  sent?: boolean; // the relay accepted it
  sentAt?: number; // local clock, compared only with the local clock
  refused?: boolean; // the relay refused it; kept so it can be saved again
}

export interface MapBase {
  mapo: { lon0: number; lat0: number; kx: number; ky: number };
  halls: Record<string, { name: string; range: string; hull: string; booths: string; bbox: [number, number, number, number] }>;
  amen: Record<string, { wc: [number, number][]; exit: [number, number][] }>;
  osm: { roads: [string, number, string][]; bld: [string, string][] };
  /** Every exhibitor booth per hall layer: [booth, exhibitor, x, y, half size]. */
  dir?: Record<string, [string, string, number, number, number, string][]>; // booth, exhibitor, x, y, half size, outline path
}

/** A move between two buildings along real streets: walked, or ridden on a CES shuttle. */
export interface Leg {
  mode: "walk" | "shuttle";
  d: string; // SVG path in map metres, "M x,y L x,y ..."
  m: number; // metres
  s: number; // seconds (walking pace, or driving without traffic); for a shuttle leg, the ride alone
  // A shuttle leg is walk + ride + walk: points [0..cut[0]] walk to the boarding point, [cut[0]..cut[1]]
  // ride, [cut[1]..] walk on from the drop-off point. m and s above are the ride.
  cut?: [number, number];
  line?: string; // "Route 3", "Tech Express"
  board?: LegStop;
  alight?: LegStop;
}

export interface LegStop {
  name: string; // where to get on or off, e.g. "West Hall 셔틀 승차장"
  m: number; // the walk between the building and this stop
  s: number;
}
