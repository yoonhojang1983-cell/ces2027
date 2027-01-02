// iPhone only: it never tells a web app whether it is on Wi-Fi, so large videos and recordings wait for this tap.
import { isIOS, sayWifi, wifiSaid } from "../lib/files";
import { flush } from "../lib/sync";
import { useApp } from "../lib/store";
import { Button, toast } from "./ui";

export function WifiSend({ ghost }: { ghost?: boolean }) {
  const { sync, online } = useApp();
  if (!isIOS() || !sync.originals || wifiSaid()) return null;
  return (
    <Button
      tone={ghost ? "ember" : "secondary"}
      className={ghost ? "col-span-2 !min-h-[2.8rem] !text-[0.95rem]" : ""}
      disabled={!online}
      onClick={() => {
        sayWifi();
        toast("큰 파일을 보내기 시작했어요. 다 보낼 때까지 앱을 열어 두세요.");
        void flush();
      }}
    >
      큰 파일 {sync.originals}건 보내기(Wi-Fi)
    </Button>
  );
}
