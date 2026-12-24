const PORTAL = "https://portal.entcornell.com";

/** Where an old /portal address lives now: "/portal/ventures?q=ai" is "/ventures?q=ai" there. */
export function portalAddress({ pathname, search = "", hash = "" }) {
  return `${PORTAL}${pathname.replace(/^\/portal\/?/i, "/")}${search}${hash}`;
}
