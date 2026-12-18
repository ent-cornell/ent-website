import { describe, expect, it } from "vitest";
import {
  changedSinceCheck,
  isNewOnSite,
  personSiteStatus,
  siteStatus,
  toLookAtCount,
} from "./siteApproval";

// A "Looks fine" stamps siteApprovedAt with the same moment as the write's new updatedAt.
const CHECKED = "2026-12-18T23:00:00.000Z";
const LATER = "2026-12-18T23:05:00.000Z";
const checked = (extra = {}) => ({
  showOnSite: true,
  siteApprovedAt: CHECKED,
  updatedAt: CHECKED,
  ...extra,
});

describe("siteApproval", () => {
  it("puts a record on entcornell.com as soon as it is turned on, checked or not", () => {
    expect(siteStatus({ showOnSite: true })).toBe("shown");
    expect(siteStatus({ showOnSite: false, siteApprovedAt: CHECKED })).toBe("off");
    expect(personSiteStatus({ showOnSite: true, status: "new_member" })).toBe("shown");
  });

  it("holds the card of a hidden person or an alum", () => {
    expect(personSiteStatus({ showOnSite: true, status: "alumni" })).toBe("held");
    expect(personSiteStatus({ showOnSite: true, status: "active", hidden: true })).toBe("held");
    expect(personSiteStatus({ showOnSite: false, status: "alumni" })).toBe("off");
  });

  it("calls a shown record no admin has checked new", () => {
    expect(isNewOnSite({ showOnSite: true })).toBe(true);
    expect(isNewOnSite(checked())).toBe(false);
    expect(isNewOnSite({ showOnSite: false })).toBe(false);
  });

  it("keeps a record just marked Looks fine out of the changed list", () => {
    expect(changedSinceCheck(checked())).toBe(false);
  });

  it("lists a shown record changed after its check, and nothing else", () => {
    expect(changedSinceCheck(checked({ updatedAt: LATER }))).toBe(true);
    expect(changedSinceCheck(checked({ updatedAt: LATER, showOnSite: false }))).toBe(false);
    expect(changedSinceCheck(checked({ updatedAt: undefined }))).toBe(false);
    expect(changedSinceCheck({ showOnSite: true, updatedAt: LATER })).toBe(false);
  });

  it("counts what an admin has left to look at, leaving out cards the page holds", () => {
    const data = {
      ventures: [{ showOnSite: true }, checked(), checked({ updatedAt: LATER }), {}],
      people: [
        { showOnSite: true, status: "active" },
        checked({ status: "new_member", updatedAt: LATER }),
        checked({ status: "active" }),
        { showOnSite: true, status: "alumni" },
        { showOnSite: true, status: "active", hidden: true },
      ],
    };
    expect(toLookAtCount(data)).toBe(4);
  });
});
