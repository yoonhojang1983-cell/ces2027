// Technologies to see again: chosen at the evening meeting for companies that get no field score
// (tech-tour stops, booths named on site). One choice per team and company; the latest one wins.
import { toast } from "../components/ui";
import { db, getKv, setKv } from "./db";
import { evalKey } from "./evals";
import { haptic } from "./haptic";
import { eul } from "./josa";
import { useLiveQuery } from "./live";
import { useApp } from "./store";
import { kick, uid } from "./sync";
import type { PickRow } from "./types";

type Local = Record<string, PickRow>;

/** The choices: the relay's rows, with this phone's choices it has not shown yet laid over them. */
export function usePicks() {
  const { news } = useApp();
  const local = useLiveQuery(() => getKv<Local>("picksLocal", {}), []) ?? {};
  const picks = new Map<string, PickRow>();
  for (const p of news?.picks ?? []) picks.set(evalKey(p.team, p.company), p);
  for (const [k, p] of Object.entries(local)) {
    if (p.refused || picks.get(k)?.rev === p.rev) continue;
    picks.set(k, p);
  }
  return picks;
}

/** `base`: the rev of the choice on screen when the button was pressed (the relay refuses a stale one). */
export async function setPick(p: { team: string; company: string; name: string; date: string; on: boolean }, me: string, base?: string) {
  const rev = uid();
  const row: PickRow = { ...p, by: me, at: Date.now(), rev };
  const k = evalKey(p.team, p.company);
  // Only the newest choice of a company is sent, so an older one retried later cannot overwrite it.
  await db.transaction("rw", db.kv, db.outbox, async () => {
    const local = await getKv<Local>("picksLocal", {});
    await setKv("picksLocal", { ...local, [k]: row });
    const older = await db.outbox.filter((o) => o.action === "pick.set" && o.payload.team === p.team && o.payload.company === p.company).primaryKeys();
    await db.outbox.bulkDelete(older);
    await db.outbox.add({ key: rev, action: "pick.set", payload: { team: p.team, company: p.company, name: p.name, date: p.date, on: p.on, base: base ?? "" }, label: `${p.name} 다시 볼 기술`, createdAt: Date.now(), tries: 0 });
  });
  kick();
  haptic("success");
  toast(p.on ? `${eul(p.name)} 다시 볼 기술로 골랐어요.` : `${eul(p.name)} 다시 볼 기술에서 뺐어요.`);
}
