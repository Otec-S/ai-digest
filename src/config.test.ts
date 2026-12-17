import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, parseSince } from "./config.js";

function load(defaultsExtra: string, topicExtra = "", topics = 1) {
  const topic = `  - id: t\n    title: T\n    relevance_prompt: p\n${topicExtra}`;
  const yaml = `defaults:\n  lookback_hours: 24\n  max_items: 8\n  max_articles_to_fetch: 15\n  language: ru\n  model: m\n${defaultsExtra}topics:\n${topic.repeat(topics)}`;
  const path = join(mkdtempSync(join(tmpdir(), "cfg-")), "topics.yaml");
  writeFileSync(path, yaml);
  return loadConfig(path);
}

describe("loadConfig", () => {
  it("берёт filter_model и max_candidates_to_filter из defaults", () => {
    const [topic] = load("  filter_model: f\n  max_candidates_to_filter: 7\n").topics;
    expect(topic).toMatchObject({ filter_model: "f", max_candidates_to_filter: 7 });
  });

  it("даёт приоритет значению темы", () => {
    const [topic] = load("  filter_model: f\n", "    filter_model: own\n").topics;
    expect(topic?.filter_model).toBe("own");
  });

  it("подставляет значения по умолчанию из кода", () => {
    const [topic] = load("").topics;
    expect(topic).toMatchObject({ filter_model: "claude-haiku-5-5", max_candidates_to_filter: 40 });
  });

  it("читает anthropic_pages темы и по умолчанию оставляет список пустым", () => {
    const [withPages] = load("", "    anthropic_pages:\n      - https://www.anthropic.com/news\n").topics;
    expect(withPages?.anthropic_pages).toEqual(["https://www.anthropic.com/news"]);
    expect(load("").topics[0]?.anthropic_pages).toEqual([]);
  });

  it("отклоняет anthropic_pages не с адресом", () => {
    expect(() => load("", "    anthropic_pages: [not-a-url]\n")).toThrow();
  });

  it("отклоняет дублирующиеся id", () => {
    expect(() => load("", "", 2)).toThrow("Дублирующийся id");
  });
});

describe("parseSince", () => {
  it("понимает часы и дни", () => {
    expect(parseSince("2d")).toBe(parseSince("48h"));
  });

  it("отклоняет неверный формат", () => {
    expect(() => parseSince("2w")).toThrow("--since");
  });
});
