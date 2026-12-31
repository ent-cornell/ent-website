import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPause, faPlay } from "@fortawesome/free-solid-svg-icons";
import { Link } from "react-router-dom";
import Words from "../Words";
import ChapterPhotos from "./ChapterPhotos";

// The emblem's shield, closed and with soft corners, in its own 2520 x 3040 drawing.
const SHIELD = { width: 2520, height: 3040 };
const SHIELD_PATH = [
  ["M", 1180, 113],
  ["Q", 1260, 83, 1340, 113],
  ["L", 2333, 494],
  ["Q", 2413, 525, 2417, 610],
  ["C", 2460, 1850, 2350, 2560, 1340, 2928],
  ["Q", 1260, 2956, 1180, 2928],
  ["C", 170, 2560, 60, 1850, 103, 610],
  ["Q", 107, 525, 187, 494],
];
// Who ENT works with. Each logo is a file in public/images/home/; `height` is the one that makes
// it weigh the same as the others, in CSS pixels.
const PARTNERS = [
  {
    name: "Entrepreneurship at Cornell",
    site: "https://eship.cornell.edu",
    logo: "/images/home/eship.webp",
    width: 176,
    height: 26,
  },
  {
    name: "eLab",
    site: "https://www.elabstartup.com",
    logo: "/images/home/elab.webp",
    width: 72,
    height: 26,
  },
  {
    name: "Launchpad Ezra",
    site: "https://eship.cornell.edu/item/launchpad-ezra/",
    logo: "/images/home/launchpad-ezra.webp",
    width: 154,
    height: 29,
  },
  {
    name: "YEM, Ithaca’s Youth Entrepreneurship",
    site: "https://yemithaca.com",
    logo: "/images/home/yem.webp",
    width: 83,
    height: 48,
  },
];

const VIDEO_FROM = 0.13; // share of the scroll at which the video takes over from the photos
const PHONE_FRAME = 1.25; // the photos' side on a phone, in shield heights: all the group fits
const COPY_FADE = 4.5; // how fast the words fade: gone before the shield reaches them
const SHIELD_HALF = 1175; // half the width of the drawn shield, in its own units
const BELOW_CENTER = 22; // px: the middle of the room under the menu, not of the screen
const GROWN_AT = 0.6; // share of the scroll by which the photo fills the screen
const PHONE_WIDTH = 800;

const clamp = (value) => Math.min(1, Math.max(0, value));

function shieldPath(centerX, centerY, scale) {
  const place = (value, i) =>
    i % 2 === 0
      ? centerX + (value - SHIELD.width / 2) * scale
      : centerY + (value - SHIELD.height / 2) * scale;
  const steps = SHIELD_PATH.map(([command, ...points]) => {
    return command + points.map((point, i) => place(point, i).toFixed(1)).join(" ");
  });
  return `path("${steps.join("")}Z")`;
}

// The chapter inside the ENT shield. Scrolling grows the shield until it fills the screen, while
// a video of the semester takes over from the photos. `data-header` tells the navbar what it lies on: the white page ("page"), the
// video under the menu only ("menu"), the video ("photo"), or neither, once the hero is gone
// ("past").
export default function ShieldHero() {
  const heroRef = useRef(null);
  const photoRef = useRef(null);
  const videoRef = useRef(null);
  const copyRef = useRef(null);
  const toggleRef = useRef(null);
  // The photos and the video move unless the visitor pauses them or asks for reduced motion.
  const [playing, setPlaying] = useState(
    () => !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  );
  const [onVideo, setOnVideo] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!onVideo || !playing) {
      if (!video.paused) video.pause();
      return;
    }
    video.play().catch((error) => {
      // The browser won't play it by itself (a phone saving battery): the button can.
      if (error.name === "NotAllowedError") setPlaying(false);
    });
  }, [onVideo, playing]);

  // Layout effect: the photo must never show uncut before the first frame.
  useLayoutEffect(() => {
    const hero = heroRef.current;
    const photo = photoRef.current;
    const update = () => {
      const { innerWidth: width, scrollY } = window;
      const height = photo.offsetHeight;
      const phone = width <= PHONE_WIDTH;
      const run = hero.offsetHeight - height;
      const progress = run > 0 ? clamp(scrollY / run) : 0;
      const linear = clamp(progress / GROWN_AT);
      const grown = linear * linear * (3 - 2 * linear);

      // On a phone the shield takes the room the words leave under them; elsewhere it sits beside
      // them.
      const copy = copyRef.current;
      const top = copy.offsetTop + copy.offsetHeight + 16;
      // It ends level with the pause button, which stays clear of a phone's address bar.
      const button = toggleRef.current;
      const foot = button.offsetTop + button.offsetHeight + 8;
      const tall = phone ? Math.max(190, foot - top) : 0.8 * height;
      const down = phone ? top + tall / 2 - height / 2 : BELOW_CENTER;
      const start = tall / SHIELD.height;
      // Its right side lines up with the menu's. The words start at the page's left margin, and the
      // right one is the same.
      const side = phone ? 0 : width / 2 - copy.offsetLeft - SHIELD_HALF * start;
      const end = Math.max(width / (SHIELD.width * 0.65), height / (SHIELD.height * 0.5));
      const scale = start * (end / start) ** grown;
      const shift = 1 - grown;
      // Off center, the picture would end before the shield does and show a straight edge: it
      // grows just enough to fill all of the shield that is on the screen.
      const reach = (half, offset, room) => Math.min(half * scale, room + Math.abs(offset)) / room;
      const fill = Math.max(
        1,
        reach(SHIELD_HALF, side * shift, width / 2),
        reach(SHIELD.height / 2, down * shift, height / 2),
      );
      photo.style.transform = `translate(${side * shift}px, ${down * shift}px) scale(${fill})`;
      photo.style.clipPath = grown === 1 ? "none" : shieldPath(width / 2, height / 2, scale / fill);
      // On a phone the photos grow with the shield, so the whole group stays inside it.
      const frame = (SHIELD.height * scale * PHONE_FRAME) / fill;
      photo.style.setProperty("--frame", `${frame.toFixed(1)}px`);
      setOnVideo(progress > VIDEO_FROM);
      const words = clamp(1 - progress * COPY_FADE);
      hero.style.setProperty("--copy", words);
      // On a phone the shield comes up from under the words, so they scroll away ahead of it.
      copy.style.transform = phone && run > 0 ? `translateY(${-scrollY}px)` : "";
      // Faded out, its links must not catch clicks or the keyboard.
      copy.style.visibility = words === 0 ? "hidden" : "visible";
      hero.style.setProperty("--caption", clamp((progress - GROWN_AT) / 0.2));
      if (scrollY > hero.offsetHeight - 70) hero.dataset.header = "past";
      else {
        // The shield reaches the menu, on the right, well before the logo.
        const shoulders = height / 2 + down * shift + (525 - SHIELD.height / 2) * scale;
        const left = width / 2 + side * shift - SHIELD_HALF * scale;
        const overMenu = phone ? shoulders < 20 : shoulders < 0.13 * height && left < width * 0.5;
        const overLogo = overMenu && (phone || left < width * 0.09);
        hero.dataset.header = overLogo ? "photo" : overMenu ? "menu" : "page";
      }
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    // The words take another size once the web font is in.
    document.fonts?.ready.then(update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <section ref={heroRef} className="home-hero" aria-labelledby="home-title">
      <div className="home-hero-pin">
        <div ref={photoRef} className="home-hero-photo">
          <ChapterPhotos playing={playing && !onVideo} />
          {/* Takes over from the photos as the shield grows. No sound. It starts at the scene of
              members facing the camera (#t), like the photos; after a loop, at its beginning. */}
          <video
            className={onVideo ? "is-on" : undefined}
            ref={videoRef}
            width="1280"
            height="720"
            preload="metadata"
            muted
            loop
            playsInline
            aria-label="ENT members at pitches, on a trip to New York and together on campus"
          >
            {/* A phone's screen is upright: its own cut of the video, each scene framed on its people. */}
            <source
              media="(max-width: 600px) and (orientation: portrait)"
              src="/videos/hero-phone.mp4#t=0.85"
              type="video/mp4"
            />
            <source src="/videos/hero.mp4#t=0.85" type="video/mp4" />
          </video>
        </div>
        <div ref={copyRef} className="home-hero-copy">
          <h1 id="home-title">
            <Words>Where Cornell’s founders find their people</Words>
          </h1>
          <p>Epsilon Nu Tau is the nation’s first entrepreneurship fraternity.</p>
          <div className="home-hero-ways">
            <Link className="ent-button" to="/contact">
              Work with us
            </Link>
            <Link className="ent-link" to="/recruitment">
              Join ENT
            </Link>
          </div>
          <div className="home-hero-partners">
            {PARTNERS.map(({ name, site, logo, width, height }) => (
              <a key={name} href={site} target="_blank" rel="noopener noreferrer">
                <img
                  src={logo}
                  alt={name}
                  width={width}
                  height={height}
                  style={{ "--tall": height / 28 }}
                />
              </a>
            ))}
          </div>
        </div>
        <p className="home-hero-caption">The people behind Cornell’s next companies</p>
        <button
          ref={toggleRef}
          type="button"
          className="home-hero-toggle"
          onClick={() => setPlaying((p) => !p)}
        >
          <FontAwesomeIcon icon={playing ? faPause : faPlay} />
          <span className="home-hero-toggle-label">{playing ? "Pause motion" : "Play motion"}</span>
        </button>
      </div>
    </section>
  );
}
