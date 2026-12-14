import { describe, expect, it } from "vitest";
import type { Candidate } from "./collect/types.js";
import { openDatabase } from "./db.js";
import { canonicalizeUrl, dedupeCandidates, markCandidatesSeen } from "./dedupe.js";

const now = new Date("2026-12-14T00:00:00Z");
const candidate = (url: string, title: string): Candidate => ({ url, title, source: "s", publishedAt: null, snippet: "" });

describe("canonicalizeUrl", () => {
  it("убирает трекинговые параметры, якорь и завершающий слеш", () => {
    expect(canonicalizeUrl("https://Example.com/a/?utm_source=x&b=2&a=1#top")).toBe("https://example.com/a?a=1&b=2");
  });
});

describe("dedupeCandidates", () => {
  it("отбрасывает дубликаты внутри одного набора", () => {
    const db = openDatabase(":memory:");
    const batch = [candidate("https://a.com/1", "New model released"), candidate("https://b.com/2", "New model released!")];
    expect(dedupeCandidates(batch, db, "t", now)).toHaveLength(1);
  });

  it("отбрасывает уже виденное в прошлых запусках", () => {
    const db = openDatabase(":memory:");
    const batch = [candidate("https://a.com/1", "New model released")];
    markCandidatesSeen(db, batch, "t", now);
    expect(dedupeCandidates(batch, db, "t", now)).toEqual([]);
  });

  it("не склеивает соседние релизы Claude Code", () => {
    const db = openDatabase(":memory:");
    const batch = [candidate("https://g.com/1", "v2.1.346"), candidate("https://g.com/2", "v2.1.345")];
    expect(dedupeCandidates(batch, db, "t", now)).toHaveLength(2);
  });
});
