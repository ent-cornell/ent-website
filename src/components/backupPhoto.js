import { EMBLEM } from "../shared/brotherText";

// Photos to show for brothers whose photo in the portal is missing or doesn't load, by the end of
// their page's address (/brothers/<name>). Delete a line once the portal has that photo.
const PHOTOS = {
  "abe-zinn-lippard": "/headshots-fall2026/AbeZinnLippard-HeadshotFA26.webp",
  "lina-bhatia": "/headshots-fall2026/LinaBhatia-HeadshotFA26.webp",
};

/**
 * For onErrorCapture around brothers' photos: one that doesn't load becomes the site's own photo
 * of that brother or, without one, the club's emblem.
 */
export function backupPhoto({ target }) {
  if (target.tagName !== "IMG") return;
  const shown = target.getAttribute("src");
  if (shown === EMBLEM) return;
  // A card's photo is inside the link to the brother's page; on that page the address names them.
  const page = target.closest("a")?.pathname ?? window.location.pathname;
  const photo = PHOTOS[page.split("/").pop()];
  if (photo && shown !== photo) {
    target.src = photo;
    return;
  }
  target.src = EMBLEM;
  target.classList.add("m-card-emblem");
}
