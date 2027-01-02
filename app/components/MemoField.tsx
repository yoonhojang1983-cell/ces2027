import { useRef } from "react";
import { keepDraft, setCapture, type SheetState } from "../lib/capture";
import { addHead, MEMO_HEADS } from "../lib/memo";

/** The memo field with its headings. Every letter is kept as a draft until it is saved. */
export function MemoField({ sheet, rows, focus }: { sheet: SheetState; rows: number; focus?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const write = (text: string) => {
    keepDraft(sheet.target, text);
    setCapture({ sheet: { ...sheet, text } });
  };
  return (
    <div>
      <div className="scroll-x -mx-4 mb-2 flex gap-2 overflow-x-auto px-4" role="group" aria-label="제목 넣기">
        {MEMO_HEADS.map((h) => (
          <button
            key={h}
            onClick={() => {
              write(addHead(sheet.text, h));
              // After the new text is in the box: the keyboard opens with the cursor behind the heading.
              requestAnimationFrame(() => {
                const el = box.current;
                el?.focus();
                el?.setSelectionRange(el.value.length, el.value.length);
              });
            }}
            className="press-flat min-h-11 shrink-0 whitespace-nowrap rounded-full bg-white px-3.5 text-[0.92rem] font-bold text-navy ring-1 ring-inset ring-navy/15"
          >
            {h}
          </button>
        ))}
      </div>
      <textarea
        ref={box}
        value={sheet.text}
        onChange={(e) => write(e.target.value)}
        rows={rows}
        autoFocus={focus}
        aria-label="메모"
        placeholder="자판의 마이크 단추를 누르고 말하면 글자로 적혀요"
        className="w-full rounded-2xl bg-white p-4 text-[1.05rem] card-edge"
      />
    </div>
  );
}
