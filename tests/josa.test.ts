import { expect, it } from "vitest";
import { eul } from "../app/lib/josa";

it("picks 을/를 by the final consonant", () => {
  expect(eul("점심")).toBe("점심을");
  expect(eul("하루 정리 회의")).toBe("하루 정리 회의를");
  expect(eul("Test Co")).toBe("Test Co을(를)");
});
