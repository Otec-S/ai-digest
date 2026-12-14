import { describe, expect, it } from "vitest";
import { failureExitCode } from "./notify.js";

describe("failureExitCode", () => {
  it("возвращает 2, если алерт уже отправлен, чтобы systemd не слал второй", () => {
    expect(failureExitCode(true)).toBe(2);
  });

  it("возвращает 1, если алерт не отправлен и должен сработать OnFailure", () => {
    expect(failureExitCode(false)).toBe(1);
  });
});
