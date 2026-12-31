import { describe, expect, it } from "vitest";

const originalConsoleError = console.error;
// Dynamic import: evaluating error-capture.ts wraps console.error (that is
// its job). Restore the original straight away so other suites are unaffected;
// describeError itself is pure.
const { describeError } = await import("./error-capture");
console.error = originalConsoleError;

function withCause(error: Error, cause: unknown): Error {
  (error as Error & { cause?: unknown }).cause = cause;
  return error;
}

describe("describeError", () => {
  it("keeps the message and stack of a plain Error", () => {
    const text = describeError(new Error("boom"));
    expect(text).toContain("boom");
    expect(text).not.toContain("caused by:");
  });

  it("walks the cause chain, labelling each cause", () => {
    const inner = new Error("inner failure");
    const outer = withCause(new Error("outer failure"), inner);
    const text = describeError(outer);
    expect(text).toContain("outer failure");
    expect(text).toContain("caused by:");
    expect(text).toContain("inner failure");
    expect(text.indexOf("outer failure")).toBeLessThan(text.indexOf("inner failure"));
  });

  it("stops after five levels of causes", () => {
    const errors = Array.from({ length: 8 }, (_, i) => new Error(`level${i}`));
    for (let i = 0; i < errors.length - 1; i++) withCause(errors[i] as Error, errors[i + 1] as Error);
    const text = describeError(errors[0]);
    expect(text.match(/caused by:/g)).toHaveLength(4);
    expect(text).toContain("level4");
    expect(text).not.toContain("Error: level5");
  });

  it("shows a numeric status or statusCode, and ignores non-numeric ones", () => {
    const withStatus = new Error("down") as Error & { status?: unknown };
    withStatus.status = 503;
    expect(describeError(withStatus)).toContain("(status 503)");

    const withStatusCode = new Error("missing") as Error & { statusCode?: unknown };
    withStatusCode.statusCode = 404;
    expect(describeError(withStatusCode)).toContain("(status 404)");

    const withTextStatus = new Error("odd") as Error & { status?: unknown };
    withTextStatus.status = "503";
    expect(describeError(withTextStatus)).not.toContain("(status");
  });

  it("passes strings through and stringifies other non-Errors", () => {
    expect(describeError("plain text")).toBe("plain text");
    expect(describeError(42)).toBe("42");
    expect(describeError({ a: 1 })).toBe('{"a":1}');
  });

  it("survives circular values and empty input", () => {
    const circular: Record<string, unknown> = {};
    circular["self"] = circular;
    expect(describeError(circular)).toBe("[object Object]");
    expect(describeError(null)).toBe("");
    expect(describeError(undefined)).toBe("");
  });

  it("ends a chain at a non-Error cause without inventing a label", () => {
    const text = describeError(withCause(new Error("outer"), "root cause"));
    expect(text).toContain("root cause");
    expect(text).not.toContain("caused by:");
  });

  it("truncates very long descriptions", () => {
    const text = describeError(new Error("x".repeat(9000)));
    expect(text).toHaveLength(8000);
  });
});
