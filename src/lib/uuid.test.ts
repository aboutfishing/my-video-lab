import { describe, expect, it } from "vitest";
import { isUuid } from "@/lib/uuid";

describe("isUuid", () => {
  it("uuid 형식만 통과", () => {
    expect(isUuid("66a3250e-7a59-41ce-93ea-f4609948dfaf")).toBe(true);
    expect(isUuid("66A3250E-7A59-41CE-93EA-F4609948DFAF")).toBe(true);
    expect(isUuid("abc")).toBe(false);
    expect(isUuid("66a3250e-7a59-41ce-93ea-f4609948dfaf'")).toBe(false);
    expect(isUuid("66a3250e-7a59-41ce-93ea-f4609948dfaf\n")).toBe(false);
    expect(isUuid("")).toBe(false);
  });
  it("문자열이 아니면 false", () => {
    expect(isUuid(1)).toBe(false);
    expect(isUuid(null)).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });
});
