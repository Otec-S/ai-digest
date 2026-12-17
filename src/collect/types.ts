export interface Candidate {
  url: string;
  title: string;
  source: string;
  publishedAt: string | null;
  snippet: string;
  fullText?: string | null;
}

/** Состояние одного источника за запуск: нужно, чтобы замечать источники, молча умершие на несколько дней. */
export interface SourceReport {
  /** URL ленты или страницы. */
  source: string;
  kind: "feed" | "anthropic_page";
  /** false — источник не удалось загрузить. */
  ok: boolean;
  /** Сколько записей найдено. */
  items: number;
  error?: string;
}
