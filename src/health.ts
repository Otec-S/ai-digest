import type { SourceReport } from "./collect/types.js";
import type { AppDatabase } from "./db.js";
import { escapeMarkdownV2 } from "./render/telegram.js";

/** Сколько запусков подряд источник должен быть в ошибке, чтобы отправить предупреждение. */
export const FAILURE_THRESHOLD = 3;
/** Как часто повторять предупреждение по всё ещё неработающему источнику. */
export const ALERT_REPEAT_DAYS = 7;
const MAX_ERROR_CHARS = 100;

export interface SourceAlert {
  source: string;
  failures: number;
  lastError: string | null;
}

/**
 * Ошибка — это сбой загрузки либо 0 статей на странице Anthropic (изменилась вёрстка).
 * Пустая, но загрузившаяся RSS-лента ошибкой не считается: у arXiv по выходным записей нет.
 */
export function isFailure(report: SourceReport): boolean {
  return !report.ok || (report.kind === "anthropic_page" && report.items === 0);
}

/** Учитывает результаты запуска: наращивает серию неудач источника или обнуляет её при успехе. */
export function recordSourceReports(db: AppDatabase, topicId: string, reports: SourceReport[], now: Date): void {
  const nowIso = now.toISOString();
  const upsert = db.prepare(
    `INSERT INTO source_health (topic_id, source, consecutive_failures, last_error, last_ok_at, updated_at)
     VALUES (@topic, @source, @failures, @error, @okAt, @now)
     ON CONFLICT(topic_id, source) DO UPDATE SET
       consecutive_failures = CASE WHEN @failures = 0 THEN 0 ELSE consecutive_failures + 1 END,
       last_error = CASE WHEN @failures = 0 THEN last_error ELSE @error END,
       last_ok_at = CASE WHEN @failures = 0 THEN @okAt ELSE last_ok_at END,
       updated_at = @now`,
  );
  db.transaction(() => {
    for (const report of reports) {
      const failed = isFailure(report);
      upsert.run({
        topic: topicId,
        source: report.source,
        failures: failed ? 1 : 0,
        error: failed ? (report.error ?? "0 статей на странице") : null,
        okAt: failed ? null : nowIso,
        now: nowIso,
      });
    }
  })();
}

interface HealthRow {
  source: string;
  consecutive_failures: number;
  last_error: string | null;
  last_alert_at: string | null;
}

/** Источники из текущего конфига, у которых серия неудач достигла порога и предупреждение пора слать. */
export function findAlerts(db: AppDatabase, topicId: string, activeSources: string[], now: Date): SourceAlert[] {
  const repeatMs = ALERT_REPEAT_DAYS * 24 * 60 * 60 * 1000;
  const rows = db
    .prepare(
      `SELECT source, consecutive_failures, last_error, last_alert_at FROM source_health
       WHERE topic_id = ? AND consecutive_failures >= ? ORDER BY source`,
    )
    .all(topicId, FAILURE_THRESHOLD) as HealthRow[];

  return rows
    .filter((row) => activeSources.includes(row.source))
    .filter((row) => !row.last_alert_at || now.getTime() - Date.parse(row.last_alert_at) >= repeatMs)
    .map((row) => ({ source: row.source, failures: row.consecutive_failures, lastError: row.last_error }));
}

/** Запоминает, что по источникам предупреждение отправлено. */
export function markAlerted(db: AppDatabase, topicId: string, sources: string[], now: Date): void {
  const update = db.prepare(`UPDATE source_health SET last_alert_at = ? WHERE topic_id = ? AND source = ?`);
  db.transaction(() => {
    for (const source of sources) update.run(now.toISOString(), topicId, source);
  })();
}

/** «1 запуск», «3 запуска», «5 запусков». */
function runsLabel(count: number): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return `${count} запусков`;
  if (last === 1) return `${count} запуск`;
  if (last >= 2 && last <= 4) return `${count} запуска`;
  return `${count} запусков`;
}

/** Сообщение для Telegram (MarkdownV2): какие источники молчат и сколько запусков подряд. */
export function formatHealthMessage(alerts: SourceAlert[]): string {
  const lines = alerts.map((alert) => {
    const error = (alert.lastError ?? "").replace(/\s+/g, " ").slice(0, MAX_ERROR_CHARS);
    const detail = error ? `, последняя ошибка: ${error}` : "";
    return escapeMarkdownV2(`• ${alert.source}: ${runsLabel(alert.failures)} подряд${detail}`);
  });
  return [`⚠️ *${escapeMarkdownV2("Источники дайджеста не работают")}*`, ...lines].join("\n");
}
