import { getKv } from "./db";

// The relay is the Apps Script web app. Requests are "simple" POSTs (text/plain) so the
// browser sends them without a preflight check, which Apps Script cannot answer.
export const RELAY_URL = import.meta.env.DEV ? "/__relay" : import.meta.env.VITE_RELAY_URL || "";

export class RelayError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export async function call<T = Record<string, unknown>>(action: string, data: Record<string, unknown> = {}): Promise<T> {
  if (!RELAY_URL) throw new RelayError("no_relay");
  const token = await getKv<string | null>("token", null);
  let res: Response;
  try {
    res = await fetch(RELAY_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, token, ...data }),
      redirect: "follow",
    });
  } catch {
    throw new RelayError("offline");
  }
  if (!res.ok) throw new RelayError("http_" + res.status);
  const json = (await res.json()) as { ok: boolean; error?: string } & T;
  if (!json.ok) throw new RelayError(json.error || "failed");
  return json;
}
