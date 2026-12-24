import { GREEK_LETTERS } from "./contract";

// "Xi" is shown as "Xi Class", the way the page names its classes (also the preview on the
// portal's Profile page). Greek letters are written as the page writes them whatever their
// letter case ("kappa" is "Kappa Class"), and runs of spaces count as one, so however the portal
// spells a class, its people share one heading.
export function classTitle(name) {
  const given = String(name ?? "")
    .trim()
    .replace(/\s+/g, " ");
  const base = given.replace(/(?:^| )class$/i, "");
  if (!base) return given;
  const letters = base
    .split(" ")
    .map((word) => GREEK_LETTERS.find((letter) => letter.toLowerCase() === word.toLowerCase()));
  return `${letters.every(Boolean) ? letters.join(" ") : base} Class`;
}
