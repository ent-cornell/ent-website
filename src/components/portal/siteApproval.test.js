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

  it("is true for any other space or invisible character, in the name or the other founders", () => {
    for (const char of [" ", "　", " ", " ", "﻿"]) {
      for (const change of [
        { name: `Fran${char}Labs` },
        { name: `Fran Labs${char}` },
        { otherFounders: `Ann${char}Roe` },
        { otherFounders: `${char}Ann Roe` },
      ]) {
        const label = JSON.stringify(change);
        expect([label, needsApprovalAgain(APPROVED, { ...APPROVED, ...change })]).toEqual([
          label,
          true,
        ]);
      }
    }
  });
});
