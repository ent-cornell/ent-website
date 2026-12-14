import { describe, expect, it } from "vitest";
import { needsApprovalAgain } from "./siteApproval";

// What the venture form warns about before a save, judged as the API judges it. Made-up names.
const APPROVED = {
  name: "Fran Labs",
  otherFounders: "Ann Roe",
  founderIds: ["p_fran0001"],
  logo: "upload:FranFranFranFranFran1",
};

describe("needsApprovalAgain", () => {
  it("is false for a change of letter case or ASCII spacing", () => {
    for (const change of [
      { name: "FRAN labs" },
      { name: "  Fran   Labs\t" },
      { name: "Fran\tLabs" },
      { otherFounders: "ann   ROE" },
      { otherFounders: "\tAnn Roe " },
    ]) {
      expect([change, needsApprovalAgain(APPROVED, { ...APPROVED, ...change })]).toEqual([
        change,
        false,
      ]);
    }
  });

  it("is true for any other space or invisible character inside the name or the other founders", () => {
    for (const char of ["\u00A0", "\u3000", "\u2028", "\u2029", "\uFEFF"]) {
      for (const change of [{ name: `Fran${char}Labs` }, { otherFounders: `Ann${char}Roe` }]) {
        const label = JSON.stringify(change);
        expect([label, needsApprovalAgain(APPROVED, { ...APPROVED, ...change })]).toEqual([
          label,
          true,
        ]);
      }
    }
  });

  it("is false for what the form and the API trim or strip before saving", () => {
    for (const char of ["\u00A0", "\u3000", "\u2028", "\u2029", "\uFEFF", "\n", "\u0007"]) {
      for (const change of [
        { name: `Fran Labs${char}` },
        { name: `${char}Fran Labs` },
        { otherFounders: `Ann Roe${char}` },
        { otherFounders: `${char}Ann Roe` },
      ]) {
        const label = JSON.stringify(change);
        expect([label, needsApprovalAgain(APPROVED, { ...APPROVED, ...change })]).toEqual([
          label,
          false,
        ]);
      }
    }
    // A control character inside is stripped too, and a line break becomes a space.
    expect(needsApprovalAgain(APPROVED, { ...APPROVED, name: "Fran\u0007 Labs" })).toBe(false);
    expect(needsApprovalAgain(APPROVED, { ...APPROVED, name: "Fran\nLabs" })).toBe(false);
  });
});
