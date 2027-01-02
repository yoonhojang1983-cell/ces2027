import { isIOS } from "../lib/files";
import { useEffect, useRef, useState } from "react";
import { Button } from "../components/ui";
import { call, RelayError } from "../lib/relay";
import { useApp } from "../lib/store";
import type { Member } from "../lib/types";

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

interface Gis {
  accounts: {
    id: {
      initialize(o: { client_id: string; callback: (r: { credential: string }) => void; auto_select?: boolean }): void;
      renderButton(el: HTMLElement, o: Record<string, unknown>): void;
    };
  };
}

const ERR: Record<string, string> = {
  offline: "인터넷에 연결되지 않았어요. 연결한 뒤 다시 눌러 주세요.",
  not_member: "참관단으로 등록된 계정이 아니에요. 관리자에게 알려 주세요.",
  bad_token: "로그인 정보를 확인하지 못했어요. 다시 눌러 주세요.",
  no_relay: "앱 설정이 끝나지 않았어요. 관리자에게 알려 주세요.",
  other_member: "이 기기에는 다른 분의 기록이 있어요. 원래 쓰던 분의 계정으로 로그인해 주세요.",
};

export function Login({ again = false }: { again?: boolean }) {
  const { signedIn } = useApp();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const btn = useRef<HTMLDivElement>(null);
  const [gis, setGis] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);

  async function finish(r: { token: string; member: Member }) {
    await signedIn(r.token, r.member);
  }

  // Google sign-in: the relay verifies the ID token and issues our own device session token.
  useEffect(() => {
    if (import.meta.env.DEV || !CLIENT_ID) return;
    setGis("loading");
    if (!navigator.onLine) {
      setGis("failed");
      return;
    }
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    const timer = setTimeout(() => setGis((g) => (g === "loading" ? "failed" : g)), 15_000);
    s.onerror = () => setGis("failed");
    s.onload = () => {
      clearTimeout(timer);
      setGis("ready");
      const g = (window as unknown as { google: Gis }).google;
      g.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: async ({ credential }) => {
          setBusy(true);
          setError("");
          try {
            await finish(await call<{ token: string; member: Member }>("login", { idToken: credential }));
          } catch (e) {
            setError(ERR[(e as RelayError).code] ?? ERR.bad_token);
          } finally {
            setBusy(false);
          }
        },
      });
      if (btn.current) g.accounts.id.renderButton(btn.current, { theme: "filled_blue", size: "large", text: "signin_with", shape: "pill", locale: "ko", width: Math.min(300, btn.current.clientWidth || 300) });
    };
    document.head.appendChild(s);
    return () => {
      clearTimeout(timer);
      s.remove();
    };
  }, [attempt]);

  async function devLogin(id: string) {
    setBusy(true);
    try {
      await finish(await call<{ token: string; member: Member }>("login", { devMember: id }));
    } catch (e) {
      setError(ERR[(e as RelayError).code] ?? "로그인하지 못했어요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="safe-top safe-bottom relative flex min-h-dvh flex-col items-center justify-end overflow-hidden bg-night px-5 pb-10 pt-[38dvh] sm:justify-center">
      <img src={`${import.meta.env.BASE_URL}art/hero-night.webp`} alt="" className="absolute inset-x-0 top-0 h-[52dvh] w-full object-cover object-[50%_35%]" />
      <div className="absolute inset-x-0 top-0 h-[52dvh] bg-gradient-to-b from-night/30 via-transparent to-night" />
      <img src={`${import.meta.env.BASE_URL}brand/ces-white.webp`} alt="CES" className="absolute left-1/2 top-[calc(env(safe-area-inset-top)+1.5rem)] h-8 w-auto -translate-x-1/2" />
      <div className="relative flex w-full max-w-md flex-col gap-6 rounded-[28px] bg-white p-6 shadow-[0_24px_60px_-30px_rgba(0,0,0,0.8)]">
        <div className="flex items-center gap-4">
          <img src={`${import.meta.env.BASE_URL}icons/icon-64.png`} width={56} height={56} alt="" className="rounded-2xl" />
          <div>
            <h1 className="m-0 text-[1.4rem] font-bold">{again ? "다시 로그인해 주세요" : "시작하기"}</h1>
            <p className="m-0 text-muted">{again ? "로그인 기간이 끝났어요. 이 기기의 기록은 그대로 있어요." : "처음 한 번만 로그인하면 다음부터 바로 열려요."}</p>
          </div>
        </div>
        {import.meta.env.DEV ? (
          <div className="flex flex-col gap-3">
            <p className="m-0 font-bold">개발용 로그인(이 컴퓨터에서만 보임)</p>
            {["M01", "M02", "M03", "M04", "M05", "M06"].map((id) => (
              <Button key={id} tone="secondary" disabled={busy} onClick={() => devLogin(id)}>
                {id}로 시작하기
              </Button>
            ))}
          </div>
        ) : CLIENT_ID ? (
          <div className="flex flex-col items-center gap-3">
            <div ref={btn} className="w-full" />
            {isIOS() && gis === "ready" && <p className="m-0 text-center text-[0.92rem] text-muted">아이폰에서 로그인 창이 열리지 않거나 넘어가지 않으면, Safari에서 이 주소를 열고 [설치 없이 바로 열기]로 써 주세요.</p>}
            {gis === "loading" && <p className="m-0 text-muted">로그인 단추를 불러오는 중이에요…</p>}
            {gis === "failed" && (
              <>
                <p className="m-0 font-bold text-alert">{ERR.offline}</p>
                <Button tone="secondary" onClick={() => setAttempt((a) => a + 1)}>
                  다시 불러오기
                </Button>
              </>
            )}
            <p className="m-0 text-center text-[0.95rem] text-muted">Google 계정은 이메일 확인에만 쓰고, 드라이브·연락처 권한은 묻지 않아요. <a className="text-muted underline" href={`${import.meta.env.BASE_URL}privacy.html`}>개인정보처리방침</a></p>
          </div>
        ) : (
          <p className="m-0 text-alert">{ERR.no_relay}</p>
        )}
        {busy && <p className="m-0 text-muted">확인하는 중이에요…</p>}
        {error && <p className="m-0 font-bold text-alert" role="alert">{error}</p>}
      </div>
    </main>
  );
}
