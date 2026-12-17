import { describe, expect, it } from "vitest";
import { collectFromFeeds } from "./rss.js";
import type { Candidate } from "./types.js";

const item = (url: string): Candidate => ({ url, title: "t", source: "s", publishedAt: null, snippet: "" });

describe("collectFromFeeds", () => {
  it("возвращает кандидатов и отчёт по каждой ленте, сбой одной не прерывает сбор", async () => {
    const fetcher = async (url: string) => {
      if (url === "bad") throw new Error("Status code 502");
      return url === "empty" ? [] : [item("https://a.com/1"), item("https://a.com/2")];
    };
    const { candidates, reports } = await collectFromFeeds(["good", "bad", "empty"], fetcher);
    expect(candidates).toHaveLength(2);
    expect(reports).toEqual([
      { source: "good", kind: "feed", ok: true, items: 2 },
      { source: "bad", kind: "feed", ok: false, items: 0, error: "Error: Status code 502" },
      { source: "empty", kind: "feed", ok: true, items: 0 },
    ]);
  });
});
