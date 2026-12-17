import { describe, expect, it } from "vitest";
import type { SourceReport } from "./collect/types.js";
import { openDatabase } from "./db.js";
import { findAlerts, formatHealthMessage, isFailure, markAlerted, recordSourceReports } from "./health.js";

const FEED = "https://example.com/feed.xml";
const PAGE = "https://www.anthropic.com/news";
const day = (n: number) => new Date(Date.UTC(2026, 11, n, 2, 0, 0));
const down = (source = FEED, kind: SourceReport["kind"] = "feed"): SourceReport => ({ source, kind, ok: false, items: 0, error: "HTTP 502" });
const up = (source = FEED, kind: SourceReport["kind"] = "feed", items = 5): SourceReport => ({ source, kind, ok: true, items });

describe("isFailure", () => {
  it("сбой загрузки — ошибка", () => {
    expect(isFailure(down())).toBe(true);
  });

  it("пустая, но загрузившаяся лента — не ошибка (arXiv по выходным)", () => {
    expect(isFailure(up(FEED, "feed", 0))).toBe(false);
  });

  it("страница Anthropic с 0 статей — ошибка (изменилась вёрстка)", () => {
    expect(isFailure(up(PAGE, "anthropic_page", 0))).toBe(true);
  });
});

describe("findAlerts", () => {
  const active = [FEED, PAGE];

  it("не предупреждает, пока серия короче порога", () => {
    const db = openDatabase(":memory:");
    recordSourceReports(db, "t", [down()], day(1));
    recordSourceReports(db, "t", [down()], day(2));
    expect(findAlerts(db, "t", active, day(2))).toEqual([]);
  });

  it("предупреждает на третьем запуске подряд и называет источник, серию и ошибку", () => {
    const db = openDatabase(":memory:");
    for (const d of [1, 2, 3]) recordSourceReports(db, "t", [down()], day(d));
    expect(findAlerts(db, "t", active, day(3))).toEqual([{ source: FEED, failures: 3, lastError: "HTTP 502" }]);
  });

  it("успех обнуляет серию", () => {
    const db = openDatabase(":memory:");
    recordSourceReports(db, "t", [down()], day(1));
    recordSourceReports(db, "t", [down()], day(2));
    recordSourceReports(db, "t", [up()], day(3));
    recordSourceReports(db, "t", [down()], day(4));
    expect(findAlerts(db, "t", active, day(4))).toEqual([]);
  });

  it("не повторяет предупреждение раньше чем через 7 дней, потом повторяет", () => {
    const db = openDatabase(":memory:");
    for (const d of [1, 2, 3]) recordSourceReports(db, "t", [down()], day(d));
    markAlerted(db, "t", [FEED], day(3));
    recordSourceReports(db, "t", [down()], day(4));
    expect(findAlerts(db, "t", active, day(4))).toEqual([]);
    recordSourceReports(db, "t", [down()], day(10));
    expect(findAlerts(db, "t", active, day(10))).toHaveLength(1);
  });

  it("не предупреждает об источниках, которых уже нет в конфиге", () => {
    const db = openDatabase(":memory:");
    for (const d of [1, 2, 3]) recordSourceReports(db, "t", [down()], day(d));
    expect(findAlerts(db, "t", [PAGE], day(3))).toEqual([]);
  });

  it("считает серии отдельно по темам", () => {
    const db = openDatabase(":memory:");
    for (const d of [1, 2, 3]) recordSourceReports(db, "a", [down()], day(d));
    expect(findAlerts(db, "b", active, day(3))).toEqual([]);
  });

  it("страница Anthropic с 0 статей копит серию как ошибка", () => {
    const db = openDatabase(":memory:");
    for (const d of [1, 2, 3]) recordSourceReports(db, "t", [up(PAGE, "anthropic_page", 0)], day(d));
    expect(findAlerts(db, "t", active, day(3))[0]?.source).toBe(PAGE);
  });
});

describe("formatHealthMessage", () => {
  it("склоняет «запуск» по числу", () => {
    const text = (failures: number) => formatHealthMessage([{ source: "s", failures, lastError: null }]);
    expect(text(3)).toContain("3 запуска подряд");
    expect(text(5)).toContain("5 запусков подряд");
    expect(text(21)).toContain("21 запуск подряд");
    expect(text(12)).toContain("12 запусков подряд");
  });

  it("экранирует спецсимволы MarkdownV2 и обрезает длинную ошибку", () => {
    const text = formatHealthMessage([{ source: "https://a.com/x-y.xml", failures: 3, lastError: "e".repeat(300) }]);
    expect(text).toContain("https://a\\.com/x\\-y\\.xml");
    expect(text).not.toContain("https://a.com/x-y.xml");
    expect(text.length).toBeLessThan(500);
  });
});
