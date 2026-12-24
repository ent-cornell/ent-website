import { describe, expect, it } from "vitest";
import { portalAddress } from "./portalAddress";

describe("portalAddress", () => {
  it("keeps the page, the search and an invite's token", () => {
    expect(portalAddress({ pathname: "/portal" })).toBe("https://portal.entcornell.com/");
    expect(portalAddress({ pathname: "/portal/ventures", search: "?q=ai" })).toBe(
      "https://portal.entcornell.com/ventures?q=ai",
    );
    expect(portalAddress({ pathname: "/portal/join", hash: "#invite=made-up" })).toBe(
      "https://portal.entcornell.com/join#invite=made-up",
    );
  });

  it("never leaves the portal's address", () => {
    expect(portalAddress({ pathname: "/portal//evil.example" })).toMatch(
      /^https:\/\/portal\.entcornell\.com\//,
    );
  });
});
