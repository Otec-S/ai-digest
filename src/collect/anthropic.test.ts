import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { collectFromAnthropicPages, parseAnthropicListing } from "./anthropic.js";

const html = readFileSync(new URL("./fixtures/anthropic-news.html", import.meta.url), "utf-8");
const BASE = "https://www.anthropic.com/news";

describe("parseAnthropicListing", () => {
  const items = parseAnthropicListing(html, BASE);
  const byUrl = (url: string) => items.find((c) => c.url === url);

  it("находит статьи не только в /news/, но и в /research/ и в корне сайта", () => {
    expect(byUrl("https://www.anthropic.com/claude-fable-and-mythos-5-2")?.title).toBe(
      "Introducing Claude Fable 5.2 and Claude Mythos 5.2",
    );
    expect(byUrl("https://www.anthropic.com/research/measuring-capabilities-pacing-frontier")).toBeDefined();
  });

  it("берёт дату из <time> и приводит её к ISO (UTC)", () => {
    expect(byUrl("https://www.anthropic.com/news/risk-report-updates")?.publishedAt).toBe("2026-12-10T23:59:59.000Z");
  });

  it("кладёт описание карточки в snippet без заголовка", () => {
    const item = byUrl("https://www.anthropic.com/claude-fable-and-mythos-5-2");
    expect(item?.snippet).toBe("Our most capable models for daunting technical work.");
  });

  it("убирает дубли по URL: карточка и строка списка — одна статья", () => {
    expect(items.filter((c) => c.url === "https://www.anthropic.com/news/risk-report-updates")).toHaveLength(1);
  });

  it("канонизирует URL (убирает utm) и понимает дату внутри ссылки", () => {
    expect(byUrl("https://www.anthropic.com/news/joint-statement-cryptography")?.publishedAt).toBe("2026-12-05T23:59:59.000Z");
  });

  it("пропускает ссылки без заголовка, без даты, с неверной датой и чужие сайты", () => {
    const urls = items.map((c) => c.url);
    expect(urls).not.toContain("https://www.anthropic.com/news/no-date-article");
    expect(urls).not.toContain("https://www.anthropic.com/news/bad-date");
    expect(urls.some((u) => u.includes("example.com"))).toBe(false);
  });

  it("статья дня D попадает в суточное окно утреннего запуска дня D+1", () => {
    // Страница даёт только день. С полуночью статья D при запуске в 02:00 UTC дня D+1 была бы «старше» 24 часов и терялась навсегда.
    const run = Date.parse("2026-12-11T02:00:00Z");
    const published = Date.parse(byUrl("https://www.anthropic.com/news/risk-report-updates")?.publishedAt ?? "");
    expect(published).toBeGreaterThanOrEqual(run - 24 * 60 * 60 * 1000);
  });

  it("задаёт источник Anthropic", () => {
    expect(items.every((c) => c.source === "Anthropic")).toBe(true);
  });

  it("возвращает пустой список для страницы без статей", () => {
    expect(parseAnthropicListing("<html><body><p>нет</p></body></html>", BASE)).toEqual([]);
  });
});

describe("collectFromAnthropicPages", () => {
  it("возвращает отчёт по каждой странице; сбой одной не прерывает сбор", async () => {
    const fetcher = async (url: string) => {
      if (url === "bad") throw new Error("HTTP 403");
      return url === "empty" ? [] : parseAnthropicListing(html, BASE);
    };
    const { candidates, reports } = await collectFromAnthropicPages(["good", "bad", "empty"], fetcher);
    expect(candidates.length).toBeGreaterThan(0);
    expect(reports.map((r) => [r.source, r.kind, r.ok, r.items > 0])).toEqual([
      ["good", "anthropic_page", true, true],
      ["bad", "anthropic_page", false, false],
      ["empty", "anthropic_page", true, false],
    ]);
  });
});
