import { describe, expect, it } from "vitest";
import { resolveAlertConfig } from "./env.js";

const digest = { TELEGRAM_BOT_TOKEN: "digest-token", TELEGRAM_CHAT_ID: "channel" };

describe("resolveAlertConfig", () => {
  it("берёт отдельного бота и личный чат, если заданы обе переменные", () => {
    const env = { ...digest, TELEGRAM_ALERT_BOT_TOKEN: "alert-token", TELEGRAM_ALERT_CHAT_ID: "personal" };
    expect(resolveAlertConfig(env)).toEqual({ botToken: "alert-token", chatId: "personal" });
  });

  it("шлёт в личный чат ботом дайджеста, если задан только чат", () => {
    expect(resolveAlertConfig({ ...digest, TELEGRAM_ALERT_CHAT_ID: "personal" })).toEqual({
      botToken: "digest-token",
      chatId: "personal",
    });
  });

  it("без личного чата шлёт в канал ботом дайджеста: бота алертов в канале может не быть", () => {
    const channel = { botToken: "digest-token", chatId: "channel" };
    expect(resolveAlertConfig(digest)).toEqual(channel);
    expect(resolveAlertConfig({ ...digest, TELEGRAM_ALERT_BOT_TOKEN: "alert-token" })).toEqual(channel);
  });

  it("считает пустые строки из .env незаданными", () => {
    const env = { ...digest, TELEGRAM_ALERT_BOT_TOKEN: "", TELEGRAM_ALERT_CHAT_ID: "" };
    expect(resolveAlertConfig(env)).toEqual({ botToken: "digest-token", chatId: "channel" });
  });

  it("возвращает null, если отправлять некуда", () => {
    expect(resolveAlertConfig({})).toBeNull();
    expect(resolveAlertConfig({ TELEGRAM_ALERT_CHAT_ID: "personal" })).toBeNull();
  });
});
