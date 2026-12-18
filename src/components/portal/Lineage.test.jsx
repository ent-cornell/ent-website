import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

// A fake portal API. Every name and id here is made up: the repository is public.
const READER = {
  authenticated: true,
  kind: "password",
  role: "reader",
  status: "active",
  account: null,
  person: null,
  expiresAt: null,
  features: { google: false, googleClientId: null },
};
const node = (id, name, bigId, depth, rootId, family, extra = {}) => ({
  id,
  name,
  pledgeClass: "Alpha",
  status: "active",
  bigId,
  family,
  depth,
  rootId,
  photo: null,
  ...extra,
});
const LINEAGE = {
  nodes: [
    node("p_rootoak", "Robin Oak", null, 0, "p_rootoak", "Oak"),
    node("p_kimoak", "Kim Acorn", "p_rootoak", 1, "p_rootoak", "Oak"),
    node("p_leeoak", "Lee Branch", "p_rootoak", 1, "p_rootoak", "Oak"),
    node("p_jordoak", "Jordan Twig", "p_kimoak", 2, "p_rootoak", "Oak", {
      photo: "upload:ph_made_up",
    }),
    node("p_rootpine", "Casey Pine", null, 0, "p_rootpine", "Pine"),
    node("p_drewpine", "Drew Needle", "p_rootpine", 1, "p_rootpine", "Pine"),
    node("p_alone", "Sky Solo", null, 0, "p_alone", null),
  ],
  families: [
    { name: "Oak", rootIds: ["p_rootoak"], size: 4 },
    { name: "Pine", rootIds: ["p_rootpine"], size: 2 },
  ],
};
const people = LINEAGE.nodes.map(({ id, name }) => ({ id, name, status: "active", version: 1 }));
const bootstrap = (extra = {}) => ({
  people,
  ventures: [],
  contacts: [],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [],
  ...extra,
});

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function open(routes) {
  const fetch = vi.fn(async (url, init = {}) => {
    const path = url.replace("/api/portal/", "").split("?")[0];
    const answer = routes[`${init.method ?? "GET"} ${path}`];
    if (answer === undefined) return json({ error: { code: "not_found" } }, 404);
    return answer instanceof Response ? answer : json(answer);
  });
  vi.stubGlobal("fetch", fetch);
  window.history.pushState({}, "", "/portal/lineage");
  const view = render(<App />);
  return { fetch, user: userEvent.setup(), view };
}
const openMap = () =>
  open({ "GET auth/session": READER, "GET bootstrap": bootstrap({ lineage: LINEAGE }) });

const map = () => document.querySelector(".portal-lineage-map");
const drawn = (id) => map().querySelector(`[data-id="${id}"]`);
const asked = (fetch, path) => fetch.mock.calls.some(([url]) => url === `/api/portal/${path}`);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Lineage", () => {
  it("draws every family from the bootstrap, with photos or initials", async () => {
    const { fetch } = openMap();
    expect(await screen.findByRole("heading", { level: 1, name: "Lineage" })).toBeInTheDocument();
    expect(screen.getByText("families").parentElement).toHaveTextContent("2 families");
    for (const { id } of LINEAGE.nodes) expect(drawn(id)).not.toBeNull();
    expect(map().querySelectorAll("path")).toHaveLength(4);
    expect(drawn("p_jordoak").querySelector("image")).toHaveAttribute(
      "href",
      "/api/portal/photos/ph_made_up",
    );
    expect(drawn("p_rootoak")).toHaveTextContent("RO");
    const labels = [...map().querySelectorAll(".portal-lineage-label")].map((l) => l.textContent);
    expect(labels).toEqual(["Oak", "Pine", "Not on a line yet"]);
    expect(screen.getByText("7 people")).toBeInTheDocument();
    expect(asked(fetch, "lineage")).toBe(false);
  });

  it("asks GET /lineage when the bootstrap has no map", async () => {
    const { fetch } = open({
      "GET auth/session": READER,
      "GET bootstrap": bootstrap(),
      "GET lineage": LINEAGE,
    });
    expect(await screen.findByText("7 people")).toBeInTheDocument();
    expect(asked(fetch, "lineage")).toBe(true);
    const call = fetch.mock.calls.find(([url]) => url === "/api/portal/lineage");
    expect(call[1].headers["X-ENT-Portal"]).toBe("1");
  });

  it("says so when the map can't load, and tries again", async () => {
    let fails = true;
    const { user } = open({
      "GET auth/session": READER,
      "GET bootstrap": bootstrap(),
      get "GET lineage"() {
        return fails
          ? json({ error: { code: "server_error", message: "The map didn't load." } }, 500)
          : LINEAGE;
      },
    });
    expect(await screen.findByText("The map didn't load.")).toBeInTheDocument();
    fails = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("7 people")).toBeInTheDocument();
  });

  it("finds a name and lights up its line to the top", async () => {
    const { user } = openMap();
    await user.type(await screen.findByLabelText("Find a name on the map"), "jord");
    const results = screen.getByRole("list", { name: "Names on the map" });
    await user.click(within(results).getByRole("button", { name: "Jordan Twig" }));

    expect(screen.getByText("Jordan Twig: 2 generations below Robin Oak")).toBeInTheDocument();
    for (const id of ["p_jordoak", "p_kimoak", "p_rootoak"]) {
      expect(drawn(id)).toHaveClass("is-lit");
    }
    for (const id of ["p_leeoak", "p_rootpine", "p_alone"])
      expect(drawn(id)).toHaveClass("is-faded");
    expect(map().querySelectorAll("path.is-lit")).toHaveLength(2);
    expect(screen.getByLabelText("Find a name on the map")).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(drawn("p_leeoak")).not.toHaveClass("is-faded");
  });

  it("jumps to the first match on Enter, and says when nobody matches", async () => {
    const { user } = openMap();
    const search = await screen.findByLabelText("Find a name on the map");
    await user.type(search, "zzz");
    expect(screen.getByText("Nobody by that name is on the map.")).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, "casey{Enter}");
    expect(screen.getByText("Casey Pine is at the top of the line")).toBeInTheDocument();
  });

  it("shows one family at a time", async () => {
    const { user } = openMap();
    const family = await screen.findByLabelText("Family");
    expect(
      within(family)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["All families", "Oak (4)", "Pine (2)", "No family (1)"]);
    await user.selectOptions(family, "Pine (2)");
    expect(screen.getByText("2 people")).toBeInTheDocument();
    expect(drawn("p_rootoak")).toBeNull();
    expect(drawn("p_drewpine")).not.toBeNull();

    // Finding someone from another family goes back to every family.
    await user.type(screen.getByLabelText("Find a name on the map"), "Kim{Enter}");
    expect(drawn("p_rootoak")).not.toBeNull();
    expect(family).toHaveValue("");
  });

  it("opens each family's map at its top, with its first line in view", async () => {
    const { user } = openMap();
    await screen.findByText("7 people");
    const box = document.querySelector(".portal-lineage-box");
    box.scrollTop = 400;
    box.scrollLeft = 900;
    await user.selectOptions(screen.getByLabelText("Family"), "Pine (2)");
    const [x] = drawn("p_rootpine")
      .getAttribute("transform")
      .match(/[\d.]+/g)
      .map(Number);
    expect(box.scrollTop).toBe(0);
    expect(box.scrollLeft).toBeCloseTo(Math.max(0, x * 0.8 - box.clientWidth / 2));
    expect(box.scrollLeft).not.toBe(900);
  });

  it("opens a person from the map and from the list", async () => {
    const { user } = openMap();
    await screen.findByText("7 people");
    await user.click(drawn("p_kimoak"));
    const dialog = await screen.findByRole("dialog", { name: "Kim Acorn" });
    expect(drawn("p_kimoak")).toHaveClass("is-lit");
    await user.click(within(dialog).getByRole("button", { name: "Close" }));

    await user.click(screen.getByText("The lines as a list"));
    const list = document.querySelector(".portal-lineage-list");
    await user.click(within(list).getByRole("button", { name: "Lee Branch" }));
    expect(await screen.findByRole("dialog", { name: "Lee Branch" })).toBeInTheDocument();
  });

  it("drags the map with a mouse without opening anyone", async () => {
    openMap();
    await screen.findByText("7 people");
    const box = document.querySelector(".portal-lineage-box");
    const mouse = (x) => ({
      pointerType: "mouse",
      button: 0,
      pointerId: 1,
      clientX: x,
      clientY: 0,
    });
    fireEvent.pointerDown(drawn("p_kimoak"), mouse(100));
    fireEvent.pointerMove(box, mouse(160));
    expect(box).toHaveClass("is-panning");
    fireEvent.pointerUp(box, mouse(160));
    fireEvent.click(drawn("p_kimoak"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(drawn("p_kimoak")).not.toHaveClass("is-lit");

    // A press that doesn't move is a click.
    fireEvent.pointerDown(drawn("p_kimoak"), mouse(100));
    fireEvent.pointerUp(box, mouse(101));
    fireEvent.click(drawn("p_kimoak"));
    expect(await screen.findByRole("dialog", { name: "Kim Acorn" })).toBeInTheDocument();
  });

  it("zooms in and out within its limits", async () => {
    const { user } = openMap();
    await screen.findByText("7 people");
    const width = Number(map().getAttribute("width"));
    expect(screen.getByLabelText("Zoom level")).toHaveTextContent("80%");
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByLabelText("Zoom level")).toHaveTextContent("100%");
    expect(Number(map().getAttribute("width"))).toBeCloseTo(width * 1.25);
    for (let i = 0; i < 10; i++) await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByLabelText("Zoom level")).toHaveTextContent("200%");
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByLabelText("Zoom level")).toHaveTextContent("160%");
  });

  it("says when nobody is on the map", async () => {
    open({
      "GET auth/session": READER,
      "GET bootstrap": bootstrap({ lineage: { nodes: [], families: [] } }),
    });
    expect(await screen.findByText("Nobody is on the map yet.")).toBeInTheDocument();
  });
});
