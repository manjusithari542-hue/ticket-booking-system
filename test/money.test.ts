import { describe, it, expect } from "vitest";
import { sumMinor, formatMoney, toMinor } from "@/lib/money";

describe("money (integer minor units)", () => {
  it("sums integer minor units exactly", () => {
    expect(sumMinor([100, 250, 45_000])).toBe(45_350);
  });

  it("throws on non-integer amounts (guards against float drift)", () => {
    expect(() => sumMinor([10.5])).toThrow();
    expect(() => formatMoney(10.5)).toThrow();
  });

  it("parses major units into minor without float error", () => {
    expect(toMinor("450")).toBe(45_000);
    expect(toMinor("450.50")).toBe(45_050);
    expect(toMinor("0.01")).toBe(1);
  });

  it("formats and parses are consistent (no off-by-100)", () => {
    expect(toMinor("450")).toBe(45_000);
    expect(formatMoney(45_000)).toContain("450");
  });
});
