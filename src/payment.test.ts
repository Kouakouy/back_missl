import { describe, expect, it } from "vitest";
import { calculateAmount } from "./payment.js";

describe("payment calculation", () => {
  it("calculates the amount from the vote quantity", () => {
    expect(calculateAmount(1)).toBe(100);
    expect(calculateAmount(10)).toBe(1000);
    expect(calculateAmount(100)).toBe(10000);
  });
});
