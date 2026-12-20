import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

type Tone = "primary" | "secondary" | "danger" | "quiet" | "ember" | "ghost";
const tones: Record<Tone, string> = {
  primary: "bg-navy text-white active:bg-deep",
  ember: "bg-ember text-white active:brightness-95",
  ghost: "bg-white/10 text-white border border-white/25 active:bg-white/20",
  secondary: "bg-white text-navy border border-navy/30 active:bg-paper",
  danger: "bg-alert text-white active:brightness-90",
  quiet: "bg-transparent text-navy underline underline-offset-4",
};

export function Button({ tone = "primary", big, className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; big?: boolean }) {
  return (
    <button
      {...p}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl px-4 text-center font-bold leading-tight [overflow-wrap:normal] disabled:opacity-40 ${
        big ? "min-h-[4.2rem] text-[1.25rem]" : "min-h-[3.1rem] text-base"
      } ${tones[tone]} ${className}`}
    />
  );
}

export function LinkButton({ href, children, tone = "secondary", className = "", external }: { href: string; children: ReactNode; tone?: Tone; className?: string; external?: boolean }) {
  return (
    <a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
      className={`inline-flex min-h-[3.1rem] items-center justify-center gap-2 rounded-2xl px-5 text-base font-bold no-underline ${tones[tone]} ${className}`}
    >
      {children}
    </a>
  );
}

export function Section({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-[22px] bg-white p-5 ring-1 ring-ink/[0.06]">
      {(title || right) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          {title && <h2 className="m-0 text-[1rem] font-semibold text-muted">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  // Screen readers start at the sheet's title.
  useEffect(() => head.current?.focus(), [title]);
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-paper" role="dialog" aria-modal="true" aria-label={title}>
      <header className="safe-top flex items-center justify-between gap-3 bg-night px-4 py-2 text-white">
        <h1 ref={head} tabIndex={-1} className="m-0 text-[1.25rem] font-bold outline-none">
          {title}
        </h1>
        <button onClick={onClose} className="min-h-[3.1rem] rounded-2xl px-4 text-base font-bold text-sky" aria-label="닫기">
          닫기
        </button>
      </header>
      <div className="safe-bottom flex-1 overflow-y-auto">
        <div className={`mx-auto flex flex-col gap-4 ${wide ? "max-w-5xl p-0" : "max-w-3xl p-4"}`}>{children}</div>
      </div>
    </div>
  );
}

let toastSet: ((t: Toast | null) => void) | null = null;
interface Toast {
  text: string;
  undo?: () => void;
}
export function toast(text: string, undo?: () => void) {
  toastSet?.({ text, undo });
}

export function ToastHost() {
  const [t, setT] = useState<Toast | null>(null);
  useEffect(() => {
    toastSet = setT;
    return () => {
      toastSet = null;
    };
  }, []);
  useEffect(() => {
    if (!t) return;
    const id = setTimeout(() => setT(null), 5000);
    return () => clearTimeout(id);
  }, [t]);
  return (
    <div className="pointer-events-none fixed inset-x-3 z-50 mx-auto max-w-xl" style={{ bottom: "calc(7rem + env(safe-area-inset-bottom))" }} role="status" aria-live="polite">
      {t && (
    <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-2xl bg-ink px-5 py-3 text-white shadow-lg">
      <span className="text-base">{t.text}</span>
      {t.undo && (
        <button
          className="min-h-[3rem] shrink-0 whitespace-nowrap rounded-xl px-4 font-bold text-amber"
          onClick={() => {
            t.undo?.();
            setT(null);
          }}
        >
          되돌리기
        </button>
      )}
    </div>
      )}
    </div>
  );
}

export function Empty({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-[22px] bg-white p-8 text-center ring-1 ring-ink/[0.06]">
      <img src={`${import.meta.env.BASE_URL}art/empty-notes.webp`} alt="" className="h-24 w-24 object-contain" />
      <p className="m-0 text-muted">{text}</p>
      {action}
    </div>
  );
}

export function Pill({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "navy" | "amber" | "ok" | "alert" }) {
  const c = {
    plain: "bg-paper text-ink",
    navy: "bg-navy text-white",
    amber: "bg-amber text-ink",
    ok: "bg-[#e3f4ea] text-ok",
    alert: "bg-[#fde8e6] text-alert",
  }[tone];
  return <span className={`inline-flex items-center rounded-full px-3 py-0.5 text-[0.85rem] font-bold ${c}`}>{children}</span>;
}
