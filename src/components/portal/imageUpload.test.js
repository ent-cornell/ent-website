import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_SIDE, prepareImage } from "./imageUpload";

// A canvas that records its size and gives back a small WebP.
function fakeCanvas({ webp = true } = {}) {
  const drawn = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: (...args) => drawn.push(args),
  });
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (done, type) {
    const made = webp || type === "image/jpeg" ? type : "image/png";
    done(new Blob([new Uint8Array(200_000)], { type: made }));
  });
  return drawn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const big = (type, name) => new File([new Uint8Array(5_400_000)], name, { type });

describe("prepareImage", () => {
  it("sends a small WebP or PNG as it is", async () => {
    for (const [name, type] of [
      ["me.png", "image/png"],
      ["logo.webp", "image/webp"],
    ]) {
      const file = new File(["image"], name, { type });
      expect(await prepareImage(file)).toBe(file);
    }
  });

  it("saves even a small JPEG again, which leaves out what the camera wrote into it", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 800, height: 600 })),
    );
    const drawn = fakeCanvas();
    const file = new File([new Uint8Array(300_000)], "IMG_0003.JPG", { type: "image/jpeg" });
    const result = await prepareImage(file);
    expect(result).not.toBe(file);
    expect(result.type).toBe("image/webp");
    expect(result.name).toBe("IMG_0003.webp");
    expect(drawn[0].slice(3)).toEqual([800, 600]);
  });

  it("saves again a small JPEG named as a PNG, told by its first bytes", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 800, height: 600 })),
    );
    fakeCanvas();
    const bytes = new Uint8Array(300_000);
    bytes.set([0xff, 0xd8, 0xff, 0xe1]);
    const file = new File([bytes], "headshot.png", { type: "image/png" });
    const result = await prepareImage(file);
    expect(result).not.toBe(file);
    expect(result.type).toBe("image/webp");
    expect(result.name).toBe("headshot.webp");
  });

  it("shrinks a 5.4 MB phone photo to 1200 px and saves it as WebP", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 4032, height: 3024 })),
    );
    const drawn = fakeCanvas();
    const result = await prepareImage(big("image/jpeg", "IMG_0001.JPG"));
    expect(result.type).toBe("image/webp");
    expect(result.name).toBe("IMG_0001.webp");
    expect(result.size).toBeLessThanOrEqual(1_500_000);
    expect(drawn[0].slice(3)).toEqual([MAX_SIDE, 900]);
  });

  it("takes a HEIC photo where the browser opens it, as JPEG where it can't make WebP", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 3024, height: 4032 })),
    );
    fakeCanvas({ webp: false });
    const result = await prepareImage(big("", "IMG_0002.HEIC"));
    expect(result.type).toBe("image/jpeg");
  });

  it("says so when the browser can't open the image, or it isn't one", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => Promise.reject(new Error("no"))),
    );
    await expect(prepareImage(big("image/heic", "a.heic"))).rejects.toThrow(/can't open/);
    await expect(prepareImage(new File(["x"], "a.gif", { type: "image/gif" }))).rejects.toThrow(
      /JPEG, PNG, WebP or HEIC/,
    );
  });
});
