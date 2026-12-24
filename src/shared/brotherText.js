// What a brother's card and page write, on the site and in the portal's preview of both.
// Every page downloads this file with the cards, so it stays free of the contract; classTitle.js,
// which needs it, is on its own.

// What a card with no photo shows (brothersFeed.js, the Profile page's preview): the club's
// emblem, shown whole instead of cropped to fill the box like a photo.
export const EMBLEM = "/emblem.svg";

/**
 * The line under a name on /brothers: "Hotel Administration '30", the major alone, "Class of
 * 2030" with no major, or nothing.
 */
export function cardLine(major, year) {
  const [subject, grad] = [String(major ?? "").trim(), String(year ?? "").trim()];
  if (!subject) return grad ? `Class of ${grad}` : "";
  // A no-break space keeps the year with the last word of the major.
  return /^\d{4}$/.test(grad) ? `${subject}\u00a0'${grad.slice(2)}` : subject;
}
