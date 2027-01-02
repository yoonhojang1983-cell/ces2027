// Where a recording made with the phone's own app is found again, for iPhone and Galaxy.
import { isIOS } from "../lib/files";

export function VoiceFileHelp() {
  const ios = isIOS();
  return (
    <section className="rounded-[24px] bg-white p-4 card-edge">
      <p className="m-0 font-bold">{ios ? "아이폰 '음성 메모'로 녹음했을 때" : "휴대폰 '음성 녹음'으로 녹음했을 때"}</p>
      {ios ? (
        <ol className="m-0 list-decimal mt-2 flex flex-col gap-1.5 pl-5 text-[0.98rem]">
          <li>'음성 메모'에서 녹음을 고르고 [공유] → ['파일'에 저장]을 눌러요.</li>
          <li>여기로 돌아와 [녹음 파일 가져오기] → [파일 선택]에서 골라요.</li>
        </ol>
      ) : (
        <ol className="m-0 list-decimal mt-2 flex flex-col gap-1.5 pl-5 text-[0.98rem]">
          <li>'음성 녹음'에서 녹음을 끝내고 저장해요.</li>
          <li>여기로 돌아와 [녹음 파일 가져오기]를 누르고 '오디오'에서 골라요.</li>
        </ol>
      )}
    </section>
  );
}
