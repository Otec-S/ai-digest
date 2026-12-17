import Parser from "rss-parser";
import { logger } from "../logger.js";
import type { Candidate, SourceReport } from "./types.js";

const FEED_TIMEOUT_MS = 10_000;
const parser = new Parser({ timeout: FEED_TIMEOUT_MS });

/** Скачивает один RSS-фид и превращает его записи в кандидатов. Ошибка фида не бросается наружу. */
export async function fetchFeed(feedUrl: string): Promise<Candidate[]> {
  const feed = await parser.parseURL(feedUrl);
  const source = feed.title ?? new URL(feedUrl).hostname;

  return (feed.items ?? [])
    .filter((item): item is typeof item & { link: string } => Boolean(item.link))
    .map((item) => ({
      url: item.link,
      title: item.title ?? "(без заголовка)",
      source,
      publishedAt: item.isoDate ?? item.pubDate ?? null,
      snippet: item.contentSnippet ?? item.content ?? "",
    }));
}

/**
 * Параллельно опрашивает все фиды. Упавший фид логируется как предупреждение и не прерывает сбор;
 * по каждому фиду возвращается отчёт. Загрузчик передаётся параметром для тестов.
 */
export async function collectFromFeeds(
  feedUrls: string[],
  fetcher: (url: string) => Promise<Candidate[]> = fetchFeed,
): Promise<{ candidates: Candidate[]; reports: SourceReport[] }> {
  const results = await Promise.allSettled(feedUrls.map(fetcher));

  const candidates: Candidate[] = [];
  const reports: SourceReport[] = [];
  results.forEach((result, index) => {
    const source = feedUrls[index] as string;
    if (result.status === "fulfilled") {
      candidates.push(...result.value);
      reports.push({ source, kind: "feed", ok: true, items: result.value.length });
    } else {
      const error = String(result.reason);
      logger.warn({ feedUrl: source, error }, "Не удалось загрузить RSS-фид");
      reports.push({ source, kind: "feed", ok: false, items: 0, error });
    }
  });

  return { candidates, reports };
}
