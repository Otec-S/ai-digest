import { JSDOM, VirtualConsole } from "jsdom";
import { logger } from "../logger.js";
import { canonicalizeUrl } from "../dedupe.js";
import type { Candidate, SourceReport } from "./types.js";

const FETCH_TIMEOUT_MS = 15_000;
const SOURCE_NAME = "Anthropic";
const ALLOWED_HOST = "www.anthropic.com";
const MAX_ANCESTOR_LEVELS = 5;
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

const silentConsole = new VirtualConsole();

/**
 * "Dec 10, 2026" -> ISO в UTC. Страница даёт только день без времени, поэтому берём конец дня:
 * с полуночью статья дня D в утреннем запуске дня D+1 выходила бы за суточное окно и терялась.
 * Неразобранная дата даёт null.
 */
function parseListingDate(text: string): string | null {
  const ms = Date.parse(`${text.trim()} 23:59:59 UTC`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/**
 * Дата карточки: сначала <time> внутри самой ссылки, затем поднимаемся по предкам, пока
 * не встретим уровень ровно с одним <time>. Если на уровне их несколько, карточка
 * неоднозначна (список): дату лучше не угадывать.
 */
function findDate(link: Element): string | null {
  const own = link.querySelectorAll("time");
  if (own.length === 1) return parseListingDate(own[0]?.textContent ?? "");
  if (own.length > 1) return null;

  let node: Element | null = link.parentElement;
  for (let level = 0; level < MAX_ANCESTOR_LEVELS && node; level += 1) {
    const times = node.querySelectorAll("time");
    if (times.length === 1) return parseListingDate(times[0]?.textContent ?? "");
    if (times.length > 1) return null;
    node = node.parentElement;
  }
  return null;
}

/**
 * Разбирает страницу-листинг anthropic.com (/news, /engineering): каждая статья — ссылка
 * с заголовком h1–h4 внутри и датой в <time>. Статьи лежат не только в /news/, но и в
 * /research/ и в корне, поэтому путь не фильтруем, только хост. Ссылки без заголовка,
 * без внятной даты и чужие сайты пропускаются; дубли склеиваются по каноническому URL.
 */
export function parseAnthropicListing(html: string, baseUrl: string): Candidate[] {
  const document = new JSDOM(html, { url: baseUrl, virtualConsole: silentConsole }).window.document;
  const seen = new Set<string>();
  const candidates: Candidate[] = [];

  for (const link of document.querySelectorAll("a[href]")) {
    const heading = link.querySelector("h1, h2, h3, h4");
    const title = heading?.textContent?.replace(/\s+/g, " ").trim();
    if (!heading || !title) continue;

    let url: string;
    try {
      const resolved = new URL(link.getAttribute("href") ?? "", baseUrl);
      if (resolved.hostname !== ALLOWED_HOST) continue;
      url = canonicalizeUrl(resolved.toString());
    } catch {
      continue;
    }
    if (seen.has(url)) continue;

    const publishedAt = findDate(link);
    if (!publishedAt) continue;
    seen.add(url);

    const clone = link.cloneNode(true) as Element;
    clone.querySelectorAll("h1, h2, h3, h4, time").forEach((el) => el.remove());
    candidates.push({
      url,
      title,
      source: SOURCE_NAME,
      publishedAt,
      snippet: (clone.textContent ?? "").replace(/\s+/g, " ").trim(),
    });
  }

  return candidates;
}

export async function fetchPage(pageUrl: string): Promise<Candidate[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(pageUrl, { signal: controller.signal, headers: { "User-Agent": BROWSER_USER_AGENT } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const candidates = parseAnthropicListing(await response.text(), pageUrl);
    if (candidates.length === 0) {
      logger.warn({ pageUrl }, "На странице Anthropic не найдено статей — возможно, изменилась вёрстка");
    }
    return candidates;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Опрашивает страницы-листинги Anthropic. Упавшая страница логируется и не прерывает сбор;
 * по каждой странице возвращается отчёт. Загрузчик передаётся параметром для тестов.
 */
export async function collectFromAnthropicPages(
  pageUrls: string[],
  fetcher: (url: string) => Promise<Candidate[]> = fetchPage,
): Promise<{ candidates: Candidate[]; reports: SourceReport[] }> {
  const results = await Promise.allSettled(pageUrls.map(fetcher));
  const candidates: Candidate[] = [];
  const reports: SourceReport[] = [];
  results.forEach((result, index) => {
    const source = pageUrls[index] as string;
    if (result.status === "fulfilled") {
      candidates.push(...result.value);
      reports.push({ source, kind: "anthropic_page", ok: true, items: result.value.length });
    } else {
      const error = String(result.reason);
      logger.warn({ pageUrl: source, error }, "Не удалось загрузить страницу Anthropic");
      reports.push({ source, kind: "anthropic_page", ok: false, items: 0, error });
    }
  });
  return { candidates, reports };
}
