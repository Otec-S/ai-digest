import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "./db.js";
import { FAILURE_THRESHOLD, recordSourceReports } from "./health.js";
import { failureExitCode, notifyDeadSources, notifyFailure } from "./notify.js";

const FEED = "https://example.com/rss";
const now = new Date("2026-12-22T00:00:00Z");
const fetchMock = vi.fn();

/** Куда ушли сообщения: токен бота из URL и chat_id из тела. */
function sentTo(): { botToken: string | undefined; chatId: string }[] {
  return fetchMock.mock.calls.map(([url, init]) => ({
    botToken: /\/bot([^/]+)\//.exec(url as string)?.[1],
    chatId: JSON.parse((init as { body: string }).body).chat_id,
  }));
}

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "digest-token");
  vi.stubEnv("TELEGRAM_CHAT_ID", "channel");
  vi.stubEnv("TELEGRAM_ALERT_BOT_TOKEN", "alert-token");
  vi.stubEnv("TELEGRAM_ALERT_CHAT_ID", "personal");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("failureExitCode", () => {
  it("возвращает 2, если алерт уже отправлен, чтобы systemd не слал второй", () => {
    expect(failureExitCode(true)).toBe(2);
  });

  it("возвращает 1, если алерт не отправлен и должен сработать OnFailure", () => {
    expect(failureExitCode(false)).toBe(1);
  });
});

describe("notifyFailure", () => {
  it("шлёт ошибку запуска в личный чат, а не в канал", async () => {
    expect(await notifyFailure("ai-industry", new Error("сбой"))).toBe(true);
    expect(sentTo()).toEqual([{ botToken: "alert-token", chatId: "personal" }]);
  });

  it("без личного чата шлёт в канал, как раньше", async () => {
    vi.stubEnv("TELEGRAM_ALERT_BOT_TOKEN", "");
    vi.stubEnv("TELEGRAM_ALERT_CHAT_ID", "");
    await notifyFailure("ai-industry", new Error("сбой"));
    expect(sentTo()).toEqual([{ botToken: "digest-token", chatId: "channel" }]);
  });
});

describe("notifyDeadSources", () => {
  function dbWithDeadFeed(): ReturnType<typeof openDatabase> {
    const db = openDatabase(":memory:");
    for (let i = 0; i < FAILURE_THRESHOLD; i += 1) {
      recordSourceReports(db, "ai-industry", [{ source: FEED, kind: "feed", ok: false, items: 0, error: "HTTP 500" }], now);
    }
    return db;
  }

  it("шлёт предупреждение об источниках в переданный чат и не повторяет его сразу", async () => {
    const db = dbWithDeadFeed();
    const config = { botToken: "alert-token", chatId: "personal" };
    await notifyDeadSources(db, "ai-industry", [FEED], config, now);
    await notifyDeadSources(db, "ai-industry", [FEED], config, now);
    expect(sentTo()).toEqual([config]);
    db.close();
  });

  it("не роняет запуск, если Telegram отклонил предупреждение", async () => {
    fetchMock.mockImplementation(async () => new Response("bad", { status: 400 }));
    const db = dbWithDeadFeed();
    await expect(
      notifyDeadSources(db, "ai-industry", [FEED], { botToken: "t", chatId: "c" }, now),
    ).resolves.toBeUndefined();
    db.close();
  });
});
