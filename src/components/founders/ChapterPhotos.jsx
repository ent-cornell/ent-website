import { useEffect, useState } from "react";

// The same group, serious and then not: photos taken in a row from one spot, shown like a flip
// book. Each step is a photo (public/images/home/chapter/<n>.webp) and how long it stays, in ms.
const STEPS = [
  [1, 2200],
  [2, 480],
  [3, 480],
  [4, 480],
  [5, 1100],
  [6, 1500],
  [5, 380],
  [6, 900],
];
const PHOTOS = [1, 2, 3, 4, 5, 6];

/** The chapter's photos in turn, or only the first one while `playing` is false. */
export default function ChapterPhotos({ playing }) {
  const [step, setStep] = useState(0);
  // The rest load after the first, so none of them delays the page.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!playing || !ready) return undefined;
    const timer = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), STEPS[step][1]);
    return () => clearTimeout(timer);
  }, [playing, ready, step]);

  const [shown] = STEPS[step];
  return PHOTOS.filter((photo) => photo === 1 || ready).map((photo) => (
    <picture key={photo} style={{ visibility: photo === shown ? "visible" : "hidden" }}>
      <source
        media="(max-width: 600px) and (orientation: portrait)"
        srcSet={`/images/home/chapter/${photo}-phone.webp`}
      />
      <img
        src={`/images/home/chapter/${photo}.webp`}
        alt={photo === 1 ? "The ENT chapter in suits on a stone staircase" : ""}
        width="2400"
        height="1351"
        fetchPriority={photo === 1 ? "high" : "low"}
        onLoad={photo === 1 ? () => setReady(true) : undefined}
      />
    </picture>
  ));
}
