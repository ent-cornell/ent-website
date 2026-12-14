// A venture's logo or photo in its box: 3:2 on the cards (square on the public page on phones).
// Once the image loads, imageFit.js decides whether it fills the box or shows whole on a tile,
// and the image fades in. An image that fails to load shows the fallback instead, as a venture
// with no image does.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { imageFit } from "./imageFit";
import "./VentureImage.css";

// The canvas the image is drawn on to read its pixels.
const SAMPLE = 64;
// An image still undecided after this long shows anyway.
const SHOW_AFTER_MS = 2500;

// Only an image from this site can be read back from a canvas; another origin would taint it.
function sameOrigin(src) {
  try {
    return new URL(src, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function pixelsOf(image) {
  if (!sameOrigin(image.currentSrc || image.src)) return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE;
    canvas.height = SAMPLE;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, SAMPLE, SAMPLE);
    return context.getImageData(0, 0, SAMPLE, SAMPLE);
  } catch {
    return null;
  }
}

/**
 * How the sampled image fills its box: the box's own shape and size when laid out, else the
 * shape `box`. An image too small for the box also gets the padding that shows it at the size
 * imageFit gives, centered.
 */
function fitOf(image, sample, box) {
  const laid = image.clientWidth > 0 && image.clientHeight > 0;
  const size = laid ? { boxWidth: image.clientWidth, boxHeight: image.clientHeight } : {};
  let fit;
  try {
    fit = imageFit({
      ...sample,
      box: laid ? image.clientWidth / image.clientHeight : box,
      ...size,
    });
  } catch {
    fit = imageFit({ width: 0, height: 0 });
  }
  if (!fit.size || !laid) return fit;
  return {
    ...fit,
    padX: Math.max(0, (image.clientWidth - fit.size.width) / 2),
    padY: Math.max(0, (image.clientHeight - fit.size.height) / 2),
  };
}

const sameFit = (a, b) =>
  a?.mode === b?.mode &&
  a?.background === b?.background &&
  a?.padX === b?.padX &&
  a?.padY === b?.padY;

function FittedImage({ src, alt, className, box, fallback, onLoad, loading }) {
  const imageRef = useRef(null);
  // The loaded image's size and pixels, read once, for deciding again when the box changes.
  const sampleRef = useRef(null);
  const [fit, setFit] = useState(null);
  const [failed, setFailed] = useState(false);
  const [late, setLate] = useState(false);

  const decide = (image) => {
    sampleRef.current = {
      width: image.naturalWidth,
      height: image.naturalHeight,
      pixels: pixelsOf(image),
    };
    setFit(fitOf(image, sampleRef.current, box));
    onLoad?.(image);
  };

  // An image the browser had at hand may finish before React listens for load.
  useLayoutEffect(() => {
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth > 0) decide(image);
    // Once, for the image this component was made for (VentureImage keys it by src).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setLate(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  // A box that changes shape (the public cards turn square on phones) decides again.
  useEffect(() => {
    const image = imageRef.current;
    if (!image || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => {
      if (!sampleRef.current) return;
      const next = fitOf(image, sampleRef.current, box);
      setFit((current) => (sameFit(current, next) ? current : next));
    });
    observer.observe(image);
    return () => observer.disconnect();
  }, [box]);

  if (failed) return fallback;
  const classes = [
    className,
    "venture-image",
    fit || late ? "is-shown" : "",
    fit?.mode === "contain" ? "is-contain" : "",
    fit?.padX === undefined ? "" : "is-small",
  ];
  const style = {};
  if (fit?.background) style.backgroundColor = fit.background;
  if (fit?.padX !== undefined) {
    style["--venture-image-small-x"] = `${fit.padX}px`;
    style["--venture-image-small-y"] = `${fit.padY}px`;
  }
  return (
    <img
      ref={imageRef}
      src={src}
      alt={alt}
      className={classes.filter(Boolean).join(" ")}
      data-fit={fit?.mode}
      style={fit?.background || fit?.padX !== undefined ? style : undefined}
      loading={loading}
      onLoad={(e) => decide(e.currentTarget)}
      onError={() => setFailed(true)}
    />
  );
}

/**
 * The image at src, fitted to its box once it loads, or `fallback` when there is no src or the
 * image fails to load. box is the box's shape (width / height), used when it isn't laid out.
 * onLoad gets the loaded <img>.
 */
export default function VentureImage({
  src,
  alt = "",
  className,
  box = 3 / 2,
  fallback = null,
  onLoad,
  loading,
}) {
  if (!src) return fallback;
  return (
    <FittedImage
      key={src}
      src={src}
      alt={alt}
      className={className}
      box={box}
      fallback={fallback}
      onLoad={onLoad}
      loading={loading}
    />
  );
}
