import { afterEach, describe, expect, it, vi } from "vitest";
import { PortalError, SESSION_ENDED, api, linkHref, mailHref, photoUrl, waitMessage } from "./api";

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });

function stubFetch(response) {
  const fetch = vi.fn(async () => (typeof response === "function" ? response() : response));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe("api", () => {
  it("reads from /api/portal with the portal header and the cookie", async () => {
    const fetch = stubFetch(json({ items: [] }));
    expect(await api.get("ventures")).toEqual({ items: [] });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/portal/ventures");
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("same-origin");
    expect(init.headers["X-ENT-Portal"]).toBe("1");
    expect(init.body).toBeUndefined();
  });

  it("sends JSON and the version it last saw", async () => {
    const fetch = stubFetch(() => json({ item: { id: "v_abcdefghij" } }));
    await api.patch("ventures/v_abcdefghij", { stage: "launched" }, { version: 3 });
    await api.post("ventures", { name: "Made Up Co" });
    await api.put("admin/settings", { announcement: "" });
    await api.del("ventures/v_abcdefghij");
    const [[, patch], [, post], [, put], [, del]] = fetch.mock.calls;
    expect(patch.method).toBe("PATCH");
    expect(patch.headers["If-Match"]).toBe("3");
    expect(patch.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(patch.body)).toEqual({ stage: "launched" });
    expect(post.headers["If-Match"]).toBeUndefined();
    expect(put.method).toBe("PUT");
    expect(del.method).toBe("DELETE");
  });

  it("uploads a file as its own bytes with its type", async () => {
    const fetch = stubFetch(json({ photo: "upload:abcdefghijklmnopqrstuv" }, 201));
    const file = new File(["fake"], "logo.png", { type: "image/png" });
    expect(await api.upload("photos", file)).toEqual({ photo: "upload:abcdefghijklmnopqrstuv" });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/portal/photos");
    expect(init.method).toBe("POST");
    expect(init.headers["X-ENT-Portal"]).toBe("1");
    expect(init.headers["Content-Type"]).toBe("image/png");
    expect(init.body).toBe(file);
  });

  it("throws the API's error with its code, fields and wait", async () => {
    stubFetch(
      json(
        { error: { code: "invalid", message: "Check the fields.", fields: { name: "required" } } },
        400,
      ),
    );
    const error = await api.post("ventures", {}).catch((e) => e);
    expect(error).toBeInstanceOf(PortalError);
    expect(error).toMatchObject({ status: 400, code: "invalid", fields: { name: "required" } });

    stubFetch(
      json({ error: { code: "rate_limited", message: "Too many tries." } }, 429, {
        "Retry-After": "120",
      }),
    );
    const limited = await api.post("auth/login", { password: "x" }).catch((e) => e);
    expect(limited.retryAfter).toBe(120);
    expect(waitMessage(limited)).toBe("Too many tries. Try again in 2 minutes.");
  });

  it("says when the API can't be reached", async () => {
    stubFetch(() => Promise.reject(new TypeError("offline")));
    const error = await api.get("bootstrap").catch((e) => e);
    expect(error).toMatchObject({ status: 0, code: "network" });
  });

  it("announces an ended session, but not a wrong password", async () => {
    const ended = vi.fn();
    window.addEventListener(SESSION_ENDED, ended);
    stubFetch(() => json({ error: { code: "unauthenticated", message: "Sign in." } }, 401));
    await api.post("auth/login", { password: "x" }).catch(() => {});
    expect(ended).not.toHaveBeenCalled();
    await api.get("bootstrap").catch(() => {});
    expect(ended).toHaveBeenCalledTimes(1);
    window.removeEventListener(SESSION_ENDED, ended);
  });

  it("turns photo values into addresses", () => {
    expect(photoUrl("upload:abc123")).toBe("/api/portal/photos/abc123");
    expect(photoUrl("/headshots-fall2026/someone.webp")).toBe("/headshots-fall2026/someone.webp");
    expect(photoUrl(null)).toBeNull();
    expect(photoUrl("javascript:alert(1)")).toBeNull();
    // Nothing a browser would turn into another site or a private route.
    for (const unsafe of [
      "//elsewhere.example/x.png",
      "/\t/elsewhere.example/x.png",
      "/\\elsewhere.example/x.png",
      "/images//elsewhere.png",
      "/api/portal/public/../photos/x",
      "/images/%2e%2e/x.png",
      "https://elsewhere.example/x.png",
      "data:image/png;base64,AAAA",
    ]) {
      expect(photoUrl(unsafe)).toBeNull();
    }
    // Only a file in the site's image folders: never an API route, by any spelling.
    for (const alias of [
      "/api/portal/photos/abc123",
      "/x/../api/portal/photos/abc123",
      "/./api/portal/photos/abc123",
      "/images/./x.webp",
      "/images/",
      "/favicon.ico",
      "/newsletters/issue1/page.webp",
    ]) {
      expect([alias, photoUrl(alias)]).toEqual([alias, null]);
    }
    for (const photo of [
      "/headshots-fall2025/someone.webp",
      "/images/year/someone.webp",
      "/studentbusinesses/labs.webp",
      "/ventures/logos/labs.png",
    ]) {
      expect(photoUrl(photo)).toBe(photo);
    }
    expect(photoUrl("/headshots/O'Brien-Headshot.webp")).toBe("/headshots/O'Brien-Headshot.webp");
  });

  it("renders only http(s) links and plain email addresses", () => {
    expect(linkHref("https://venture.example/deck")).toBe("https://venture.example/deck");
    expect(linkHref("http://venture.example")).toBe("http://venture.example");
    for (const unsafe of [
      "javascript:alert(1)",
      "data:text/html,hi",
      "venture.example",
      "",
      null,
    ]) {
      expect(linkHref(unsafe)).toBeNull();
    }
    expect(mailHref("judge@example.com")).toBe("mailto:judge@example.com");
    for (const unsafe of [
      "judge@example.com?bcc=spy%40evil.example",
      "judge@example.com,spy@evil.example",
      "judge@example.com&body=hi",
      "judge@example.com#x",
      "not-an-email",
      null,
    ]) {
      expect(mailHref(unsafe)).toBeNull();
    }
  });
});
