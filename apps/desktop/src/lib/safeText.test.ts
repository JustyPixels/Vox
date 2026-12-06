import { describe, expect, it } from "vitest";

import { parseSafeMessageSegments } from "./safeText";

describe("parseSafeMessageSegments (T-05 XSS/URL hardening)", () => {
  it("parses https/http/mailto links and strips trailing punctuation", () => {
    const segments = parseSafeMessageSegments(
      "Check https://vox.example.com/docs, or mailto:hi@vox.test!",
    );
    expect(segments).toEqual([
      { type: "text", text: "Check " },
      { type: "link", href: "https://vox.example.com/docs", label: "https://vox.example.com/docs" },
      { type: "text", text: ", or " },
      { type: "link", href: "mailto:hi@vox.test", label: "mailto:hi@vox.test" },
      { type: "text", text: "!" },
    ]);
  });

  it("never turns javascript:, data:, or file: URIs into links", () => {
    const segments = parseSafeMessageSegments(
      "Try javascript:alert(1) or data:text/html,<script>alert(1)</script> or file:///etc/passwd",
    );
    expect(segments.every((s) => s.type === "text")).toBe(true);
  });

  it("preserves inline code spans without executing or linking inside them", () => {
    const segments = parseSafeMessageSegments("Run `https://localhost:8080/health` now");
    expect(segments).toEqual([
      { type: "text", text: "Run " },
      { type: "code", text: "https://localhost:8080/health" },
      { type: "text", text: " now" },
    ]);
  });
});
