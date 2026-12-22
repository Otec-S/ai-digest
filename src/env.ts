import { z } from "zod";

const envSchema = z.object({
  ANTHROPIC_API_KEY: z.string().min(1, "ANTHROPIC_API_KEY обязателен"),
  TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
  TELEGRAM_CHAT_ID: z.string().min(1).optional(),
  // Без .min(1): пустая строка из .env.example означает «не задано»
  TELEGRAM_ALERT_BOT_TOKEN: z.string().optional(),
  TELEGRAM_ALERT_CHAT_ID: z.string().optional(),
  TAVILY_API_KEY: z.string().optional(),
  DB_PATH: z.string().default("./data/digest.db"),
  LOG_LEVEL: z.string().default("info"),
});

export type Env = z.infer<typeof envSchema>;

/** Валидирует переменные окружения, обязательные всегда (агент нужен и в --dry-run). */
export function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Некорректные переменные окружения: ${details}`);
  }
  return parsed.data;
}

/** Дополнительно требует TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID — нужны только для реальной отправки. */
export function requireTelegramConfig(env: Env): { botToken: string; chatId: string } {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    throw new Error("TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID обязательны для отправки дайджеста (не в --dry-run)");
  }
  return { botToken: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID };
}

interface AlertEnv {
  TELEGRAM_BOT_TOKEN?: string | undefined;
  TELEGRAM_CHAT_ID?: string | undefined;
  TELEGRAM_ALERT_BOT_TOKEN?: string | undefined;
  TELEGRAM_ALERT_CHAT_ID?: string | undefined;
}

/**
 * Куда слать служебные сообщения (сбои запуска, неработающие источники). Канал дайджеста читают
 * подписчики, поэтому у алертов свой чат. Без TELEGRAM_ALERT_CHAT_ID всё уходит в канал ботом
 * дайджеста, даже если задан токен бота алертов: этого бота в канале может не быть.
 * Те же правила повторены в deploy/ai-digest-alert@.service — меняйте вместе.
 */
export function resolveAlertConfig(env: AlertEnv): { botToken: string; chatId: string } | null {
  const personalChat = env.TELEGRAM_ALERT_CHAT_ID;
  const botToken = (personalChat && env.TELEGRAM_ALERT_BOT_TOKEN) || env.TELEGRAM_BOT_TOKEN;
  const chatId = personalChat || env.TELEGRAM_CHAT_ID;
  return botToken && chatId ? { botToken, chatId } : null;
}
