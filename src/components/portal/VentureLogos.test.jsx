import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { loadImage, mockCanvas, photo, wordmark } from "../../test/images";

// The venture cards' logos and the form's preview (VentureImage.jsx), with a fake portal API.
// Every name and id here is made up: the repository is public.
const READER = {
  authenticated: true,
  kind: "password",
  role: "reader",
  status: "active",
  account: null,
  person: null,
  expiresAt: null,
  features: { google: true, googleClientId: "test-client.apps.googleusercontent.com" },
};
const ADMIN = {
  ...READER,
  kind: "account",
  role: "admin",
  account: { id: "a_testaccount", name: "Pat Example", personId: "p_patexample", status: "active" },
};
const venture = (id, name, logo) => ({ id, name, logo, status: "active", version: 1 });
// Ledgerly with a logo, and Brightpath with an uploaded photo.
const BOOTSTRAP = {
  people: [{ id: "p_patexample", name: "Pat Example", status: "active", version: 1 }],
  ventures: [
    venture("v_ledgerly00", "Ledgerly", "/ventures/logos/ledgerly.webp"),
    venture("v_brightpth0", "Brightpath", "upload:brightpathphoto000000"),
  ],
  contacts: [],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [],
};

const json = (body) =>
  new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

function open(session) {
  const canEdit = session.role === "admin";
  const answers = {
    "auth/session": session,
    bootstrap: { ...BOOTSTRAP, ventures: BOOTSTRAP.ventures.map((v) => ({ ...v, canEdit })) },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => json(answers[url.replace("/api/portal/", "").split("?")[0]] ?? {})),
  );
  window.history.pushState({}, "", "/portal/ventures");
  render(<App />);
  return { user: userEvent.setup() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const logoOf = async (name) =>
  (await screen.findByRole("heading", { name }))
    .closest("li")
    .querySelector(".portal-venture-logo");

describe("Venture logos", () => {
  it("shows a wide light logo whole on a dark tile once it loads", async () => {
    const canvas = mockCanvas(wordmark([255, 255, 255, 255]));
    open(READER);
    const image = (await logoOf("Ledgerly")).querySelector("img");
    expect(image).toHaveAttribute("src", "/ventures/logos/ledgerly.webp");
    // Hidden until its fit is decided, so it never shows cropped first.
    expect(image).not.toHaveClass("is-shown");

    loadImage(image, 900, 169);
    expect(canvas.drawImage).toHaveBeenCalledWith(image, 0, 0, 64, 64);
    expect(image).toHaveClass("is-shown", "is-contain");
    expect(image).toHaveAttribute("data-fit", "contain");
    expect(image).toHaveStyle({ backgroundColor: "#111111" });
  });

  it("fills the box with a photo, and samples an upload on the site's own origin", async () => {
    const canvas = mockCanvas(photo());
    open(READER);
    const image = (await logoOf("Brightpath")).querySelector("img");
    expect(image).toHaveAttribute("src", "/api/portal/photos/brightpathphoto000000");

    loadImage(image, 1600, 1000);
    expect(canvas.getImageData).toHaveBeenCalled();
    expect(image).toHaveClass("is-shown");
    expect(image).not.toHaveClass("is-contain");
    expect(image).toHaveAttribute("data-fit", "cover");
    expect(image.style.backgroundColor).toBe("");
  });

  it("shows a wide logo whole on the beige when its pixels can't be read", async () => {
    mockCanvas(null);
    open(READER);
    const image = (await logoOf("Ledgerly")).querySelector("img");
    loadImage(image, 900, 156);
    expect(image).toHaveClass("is-shown", "is-contain");
    expect(image).toHaveStyle({ backgroundColor: "#f6efe9" });
  });

  it("shows the venture's name, as with no logo, when the logo fails to load", async () => {
    open(READER);
    const box = await logoOf("Ledgerly");
    fireEvent.error(box.querySelector("img"));
    expect(box.querySelector("img")).toBeNull();
    expect(box).toHaveTextContent("Ledgerly");
    expect(box.querySelector("span")).toHaveAttribute("aria-hidden", "true");
  });

  it("fits the logo preview in the venture form", async () => {
    mockCanvas(wordmark([20, 20, 20, 255]));
    const { user } = open(ADMIN);
    await user.click(await screen.findByRole("button", { name: "Edit Ledgerly" }));
    const preview = document.querySelector(".portal-form-logo img");
    expect(preview).toHaveAttribute("src", "/ventures/logos/ledgerly.webp");
    loadImage(preview, 900, 156);
    expect(preview).toHaveClass("is-shown", "is-contain");
    expect(preview).toHaveStyle({ backgroundColor: "#f6efe9" });
  });
});
