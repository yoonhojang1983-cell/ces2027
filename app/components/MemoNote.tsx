import { Icon } from "./Icon";

/** A note on a visit, as a slip of memo paper: what the people going there have to know beforehand. */
export function MemoNote({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span role="note" className={`flex items-start gap-2 rounded-xl bg-[#fff6d6] px-3 py-2 text-left text-[0.92rem] font-medium leading-snug text-[#4d3a00] ring-1 ring-inset ring-[#e8d389] ${className}`}>
      <Icon name="memo" size={15} className="mt-[3px] shrink-0" />
      <span className="min-w-0">
        <b>메모</b> {text}
      </span>
    </span>
  );
}
