import { describe, expect, it } from "vitest";
import { sniffImageType } from "../../lib/handlers/photos.js";
import { LIMITS } from "../../lib/schema.js";
import { BROTHER_PASSWORD, createTestApp } from "../helpers/app.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const WEBP = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([36, 0, 0, 0]),
  Buffer.from("WEBPVP8 "),
]);

describe("sniffImageType", () => {
  it("reads the type from magic bytes", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(WEBP)).toBe("image/webp");
  });

  it("refuses everything else, including look-alikes", () => {
    const riffWave = Buffer.concat([
      Buffer.from("RIFF"),
      Buffer.from([36, 0, 0, 0]),
      Buffer.from("WAVE"),
    ]);
    for (const bytes of [
      Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
      Buffer.from("GIF89a"),
      Buffer.from("RIFF"),
      riffWave,
      Buffer.from([0xff, 0xd8]),
      Buffer.alloc(0),
    ]) {
      expect(sniffImageType(bytes)).toBeNull();
    }
  });
});

describe("POST /photos", () => {
  it("stores an image under a new upload id, whatever Content-Type the client claims", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "photos", {
      cookie,
      raw: JPEG,
      headers: { "Content-Type": "image/png" },
    });
    expect(result.status).toBe(201);
    expect(result.json.photo).toMatch(/^upload:[A-Za-z0-9_-]{22}$/);
    const id = result.json.photo.slice("upload:".length);
    const photo = await app.call("GET", `photos/${id}`, { cookie });
    expect(photo.status).toBe(200);
    expect(photo.headers.get("content-type")).toBe("image/jpeg");
    expect(photo.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(photo.headers.get("x-content-type-options")).toBe("nosniff");
    expect(photo.headers.get("content-security-policy")).toBeNull();
    expect(photo.bytes.equals(JPEG)).toBe(true);
  });

  it("refuses files that aren't WebP, JPEG or PNG", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "photos", {
      cookie,
      raw: Buffer.from("<svg onload='alert(1)'/>"),
      headers: { "Content-Type": "image/png" },
    });
    expect(result.status).toBe(415);
    expect(result.json.error.code).toBe("unsupported_media_type");
    const empty = await app.call("POST", "photos", { cookie, raw: Buffer.alloc(0) });
    expect(empty.status).toBe(400);
  });

  it("refuses images over 1.5 MB with 413", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const big = Buffer.concat([PNG, Buffer.alloc(LIMITS.maxPhotoBytes)]);
    const result = await app.call("POST", "photos", { cookie, raw: big });
    expect(result.status).toBe(413);
    expect(result.json.error.code).toBe("too_large");
  });

  it("take at most 20 uploads a day from a member, and any number from admins", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const upload = (session) => app.call("POST", "photos", { cookie: session, raw: PNG });
    for (let photo = 0; photo < 20; photo += 1) expect((await upload(cookie)).status).toBe(201);
    const blocked = await upload(cookie);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).not.toBeNull();
    const other = await app.member();
    expect((await upload(other.cookie)).status).toBe(201);
    const admin = await app.adminAccount();
    for (let photo = 0; photo < 25; photo += 1) {
      expect((await upload(admin.cookie)).status).toBe(201);
    }
    app.advance(24 * 60 * 60 + 1);
    expect((await upload(cookie)).status).toBe(201);
  });

  it("take at most 10 MB a day from a member", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const big = Buffer.concat([PNG, Buffer.alloc(LIMITS.maxPhotoBytes - PNG.length)]);
    const upload = () => app.call("POST", "photos", { cookie, raw: big });
    // 1.5 MB each: six fit in 10 MB, the seventh doesn't.
    for (let photo = 0; photo < 6; photo += 1) expect((await upload()).status).toBe(201);
    app.advance(60 * 60);
    const blocked = await upload();
    expect(blocked.status).toBe(429);
    // Room frees up when the first of the day's uploads is a day old.
    expect(Number(blocked.headers.get("retry-after"))).toBe(23 * 60 * 60);
    expect((await app.call("POST", "photos", { cookie, raw: PNG })).status).toBe(201);
    app.advance(23 * 60 * 60);
    expect((await upload()).status).toBe(201);
  });

  it("delete uploads no record uses once they are a day old", async () => {
    const app = await createTestApp();
    const { person, cookie } = await app.member();
    const upload = async () =>
      (await app.call("POST", "photos", { cookie, raw: PNG })).json.photo.slice("upload:".length);
    const [used, logo, onDeleted, unused] = [
      await upload(),
      await upload(),
      await upload(),
      await upload(),
    ];
    await app.call("PATCH", `people/${person.id}`, { cookie, body: { photo: `upload:${used}` } });
    await app.addRecord("ventures", { name: "Logo Co", logo: `upload:${logo}` });
    const gone = await app.addRecord("ventures", { name: "Gone Co", logo: `upload:${onDeleted}` });
    await app.store.softDelete("ventures", gone.id, { actor: "Admin" });

    const status = async (id) => (await app.call("GET", `photos/${id}`, { cookie })).status;
    app.advance(23 * 60 * 60);
    await upload();
    expect(await status(unused)).toBe(200);
    app.advance(2 * 60 * 60);
    const fresh = await upload();
    expect(await status(unused)).toBe(404);
    // Photos in use stay, on deleted records too, so restoring one brings its photo back.
    for (const id of [used, logo, onDeleted, fresh]) expect(await status(id)).toBe(200);
  });

  it("are audited with the photo id, never the bytes", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "photos", { cookie, raw: PNG });
    const [entry] = await app.store.audit.list({ limit: 1 });
    expect(entry).toMatchObject({
      action: "photo.upload",
      details: { photoId: result.json.photo.slice(7), contentType: "image/png", size: PNG.length },
    });
  });
});

describe("GET /photos/:id", () => {
  it("answers 404 for unknown or malformed ids", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    for (const id of ["AAAAAAAAAAAAAAAAAAAAAA", "short", "AAAAAAAAAAAAAAAAAAAAA%2F"]) {
      expect((await app.call("GET", `photos/${id}`, { cookie })).status).toBe(404);
    }
  });

  it("needs a session", async () => {
    const app = await createTestApp();
    const result = await app.call("GET", "photos/AAAAAAAAAAAAAAAAAAAAAA", {
      headers: { "X-ENT-Portal": null },
    });
    expect(result.status).toBe(401);
  });
});

// A member saw Hal's photo id while Hal was listed; then an admin hid Hal, and Dee was deleted.
// Neither old id may come back on show through a record the member writes.
async function hiddenPhotos() {
  const app = await createTestApp();
  const admin = await app.adminAccount({ person: { name: "Ada Admin" } });
  const member = await app.member({ person: { name: "Mo Member" } });
  const ids = {
    hal: "HalHalHalHalHalHalHal1",
    dee: "DeeDeeDeeDeeDeeDeeDee1",
    vic: "VicVicVicVicVicVicVic1",
  };
  const people = {
    hal: await app.addPerson({ name: "Hal Hidden" }),
    dee: await app.addPerson({ name: "Dee Deleted" }),
    vic: await app.addPerson({ name: "Vic Visible" }),
  };
  for (const [who, id] of Object.entries(ids)) {
    await app.store.photos.put({
      id,
      contentType: "image/png",
      bytes: PNG,
      createdBy: "Ada Admin",
      createdByAccountId: admin.account.id,
    });
    await app.store.update("people", people[who].id, { photo: `upload:${id}` });
  }
  await app.store.update("people", people.hal.id, { hidden: true });
  await app.store.softDelete("people", people.dee.id, { actor: "Admin" });
  const brother = await app.login(BROTHER_PASSWORD);
  const status = async (cookie, id) => (await app.call("GET", `photos/${id}`, { cookie })).status;
  return { app, admin, member, ids, people, brother, status };
}

describe("linking an uploaded photo", () => {
  it("is refused to a member for a hidden or deleted person's photo, as for an unknown id", async () => {
    const { app, member, ids, brother, status } = await hiddenPhotos();
    const venture = (
      await app.call("POST", "ventures", { cookie: member.cookie, body: { name: "Mo Labs" } })
    ).json.item;
    for (const id of [ids.hal, ids.dee, "UnknownUnknownUnknown1"]) {
      const writes = [
        app.call("PATCH", `ventures/${venture.id}`, {
          cookie: member.cookie,
          body: { logo: `upload:${id}`, showOnSite: true },
        }),
        app.call("POST", "ventures", {
          cookie: member.cookie,
          body: { name: "Copy Co", logo: `upload:${id}`, showOnSite: true },
        }),
        app.call("PATCH", "me/profile", { cookie: member.cookie, body: { photo: `upload:${id}` } }),
        app.call("POST", "people", {
          cookie: member.cookie,
          body: { name: "New Person", status: "active", photo: `upload:${id}` },
        }),
      ];
      for (const result of await Promise.all(writes)) {
        expect(result.status).toBe(400);
        expect(result.json.error.code).toBe("invalid");
        expect(Object.values(result.json.error.fields)).toEqual(["unknown photo"]);
      }
    }
    for (const cookie of [member.cookie, brother]) {
      expect([await status(cookie, ids.hal), await status(cookie, ids.dee)]).toEqual([404, 404]);
    }
    const listed = await app.call("GET", "public/ventures", { headers: { "X-ENT-Portal": null } });
    expect(listed.json.ventures).toEqual([]);
  });

  it("lets a member link their own upload, not a photo they may only see, and send back one unchanged", async () => {
    const { app, admin, member, ids, status } = await hiddenPhotos();
    const own = await app.call("POST", "photos", { cookie: member.cookie, raw: JPEG });
    const created = await app.call("POST", "ventures", {
      cookie: member.cookie,
      body: { name: "Mo Labs", logo: own.json.photo },
    });
    expect(created.status).toBe(201);
    // The venture links that upload now, so it can't become the member's photo too.
    const twice = await app.call("PATCH", "me/profile", {
      cookie: member.cookie,
      body: { photo: own.json.photo },
    });
    expect([twice.status, twice.json.error?.fields]).toEqual([400, { photo: "unknown photo" }]);
    const second = await app.call("POST", "photos", { cookie: member.cookie, raw: JPEG });
    const profile = await app.call("PATCH", "me/profile", {
      cookie: member.cookie,
      body: { photo: second.json.photo },
    });
    expect(profile.status).toBe(200);
    // Vic's photo loads for the member, but it isn't theirs to link.
    expect(await status(member.cookie, ids.vic)).toBe(200);
    const reused = await app.call("PATCH", "me/profile", {
      cookie: member.cookie,
      body: { photo: `upload:${ids.vic}` },
    });
    expect([reused.status, reused.json.error?.fields]).toEqual([400, { photo: "unknown photo" }]);
    // An admin linked Hal's photo; the member edits the venture and sends the logo back.
    await app.call("PATCH", `ventures/${created.json.item.id}`, {
      cookie: admin.cookie,
      body: { logo: `upload:${ids.hal}` },
    });
    const kept = await app.call("PATCH", `ventures/${created.json.item.id}`, {
      cookie: member.cookie,
      body: { name: "Mo Labs Inc", logo: `upload:${ids.hal}` },
    });
    expect(kept.status).toBe(200);
  });

  it("is refused for another venture's logo as a profile photo, so that logo stays on the public page", async () => {
    const app = await createTestApp();
    const admin = await app.adminAccount({ person: { name: "Ada Admin" } });
    const gus = await app.member({ person: { name: "Gus Grower" } });
    const fran = await app.member({ person: { name: "Fran Founder" } });
    const upload = async (who) =>
      (await app.call("POST", "photos", { cookie: who.cookie, raw: PNG })).json.photo;
    const gusLogo = await upload(gus);
    const venture = await app.call("POST", "ventures", {
      cookie: gus.cookie,
      body: { name: "Gus Labs", founderIds: [gus.person.id], logo: gusLogo, showOnSite: true },
    });
    expect(venture.status).toBe(201);
    const id = venture.json.item.id;
    const approved = await app.call("PATCH", `ventures/${id}`, {
      cookie: admin.cookie,
      body: { siteApproved: true },
    });
    expect(approved.status).toBe(200);
    const publicLogo = async () =>
      (
        await app.call("GET", `public/ventures/${id}/logo`, {
          headers: { "X-ENT-Portal": null },
        })
      ).status;
    expect(await publicLogo()).toBe(200);

    // Fran may load Gus's logo in the portal, but may not make it her profile photo.
    const loaded = await app.call("GET", `photos/${gusLogo.slice("upload:".length)}`, {
      cookie: fran.cookie,
    });
    expect(loaded.status).toBe(200);
    for (const [method, path, body] of [
      ["PATCH", "me/profile", { photo: gusLogo }],
      ["PATCH", `people/${fran.person.id}`, { photo: gusLogo }],
      ["POST", "people", { name: "Nora New", status: "active", photo: gusLogo }],
    ]) {
      const result = await app.call(method, path, { cookie: fran.cookie, body });
      expect([path, result.status, result.json.error?.fields]).toEqual([
        path,
        400,
        { photo: "unknown photo" },
      ]);
    }
    expect((await app.store.get("people", fran.person.id)).photo ?? null).toBeNull();
    expect(await publicLogo()).toBe(200);

    // Her own upload links.
    const own = await upload(fran);
    const mine = await app.call("PATCH", "me/profile", {
      cookie: fran.cookie,
      body: { photo: own },
    });
    expect(mine.status).toBe(200);

    // An admin may link any photo; Fran sending it back unchanged keeps it.
    const byAdmin = await app.call("PATCH", `people/${fran.person.id}`, {
      cookie: admin.cookie,
      body: { photo: gusLogo },
    });
    expect(byAdmin.status).toBe(200);
    const same = await app.call("PATCH", "me/profile", {
      cookie: fran.cookie,
      body: { photo: gusLogo, location: "Ithaca" },
    });
    expect([same.status, same.json.person.photo]).toEqual([200, gusLogo]);
  });

  it("is up to admins for any photo, and a photo a hidden or deleted person has stays a 404", async () => {
    const { app, admin, member, ids, brother, status } = await hiddenPhotos();
    for (const id of [ids.hal, ids.dee]) {
      const result = await app.call("POST", "ventures", {
        cookie: admin.cookie,
        body: { name: `Admin Co ${id.slice(0, 3)}`, logo: `upload:${id}`, showOnSite: true },
      });
      expect(result.status).toBe(201);
      for (const cookie of [member.cookie, brother]) expect(await status(cookie, id)).toBe(404);
      expect(await status(admin.cookie, id)).toBe(200);
      const logo = await app.call("GET", `public/ventures/${result.json.item.id}/logo`, {
        headers: { "X-ENT-Portal": null },
      });
      expect(logo.status).toBe(404);
    }
    expect(await status(member.cookie, ids.vic)).toBe(200);
  });
});

// A site path a browser would load as something other than one of the site's own images: an
// API route (another member's photo), dot segments that resolve to one, another host, or a
// file outside the image folders.
const ALIASES = (id) => [
  `/api/portal/photos/${id}`,
  `/x/../api/portal/photos/${id}`,
  `/images/../api/portal/photos/${id}`,
  `/./api/portal/photos/${id}`,
  `/images/./x.webp`,
  "//elsewhere.example/x.png",
  "/images//elsewhere.example/x.png",
  "/images/",
  "/favicon.ico",
  "/newsletters/issue1/page.webp",
  "/api/portal/public/ventures/v_aaaaaaaaaa/logo",
];

describe("a site image path as a photo or logo", () => {
  it("is refused unless it names a file in the site's image folders, on every write path", async () => {
    const app = await createTestApp();
    const admin = await app.adminAccount({ person: { name: "Ada Admin" } });
    const member = await app.member({ person: { name: "Mo Member" } });
    const own = (await app.call("POST", "photos", { cookie: member.cookie, raw: PNG })).json.photo;
    const id = own.slice("upload:".length);
    const venture = (
      await app.call("POST", "ventures", { cookie: member.cookie, body: { name: "Mo Labs" } })
    ).json.item;
    for (const alias of ALIASES(id)) {
      const writes = [
        [member, "PATCH", `ventures/${venture.id}`, { logo: alias }],
        [member, "POST", "ventures", { name: "Copy Co", logo: alias }],
        [member, "PATCH", "me/profile", { photo: alias }],
        [member, "PATCH", `people/${member.person.id}`, { photo: alias }],
        [member, "POST", "people", { name: "New Person", status: "active", photo: alias }],
        [admin, "PATCH", `ventures/${venture.id}`, { logo: alias }],
        [admin, "PATCH", `people/${member.person.id}`, { photo: alias }],
      ];
      for (const [who, method, path, body] of writes) {
        const result = await app.call(method, path, { cookie: who.cookie, body });
        expect([alias, path, result.status, result.json.error?.code]).toEqual([
          alias,
          path,
          400,
          "invalid",
        ]);
        expect(Object.keys(result.json.error.fields)).toEqual(Object.keys(body).slice(-1));
      }
    }
    expect((await app.store.get("ventures", venture.id)).logo ?? null).toBeNull();
    expect((await app.store.get("people", member.person.id)).photo ?? null).toBeNull();
  });

  it("still works for an image in the site's folders, which only an admin links", async () => {
    const app = await createTestApp();
    const admin = await app.adminAccount({ person: { name: "Ada Admin" } });
    const member = await app.member({ person: { name: "Mo Member" } });
    for (const photo of [
      "/headshots/O'Brien-Headshot.webp",
      "/headshots-fall2025/Mo-Member.webp",
      "/headshots-fall2026/Mo-Member.webp",
      "/images/year/mo.webp",
    ]) {
      const result = await app.call("PATCH", `people/${member.person.id}`, {
        cookie: admin.cookie,
        body: { photo },
      });
      expect([photo, result.status, result.json.item?.photo]).toEqual([photo, 200, photo]);
    }
    for (const logo of ["/studentbusinesses/mo-labs.webp", "/ventures/logos/mo-labs.png"]) {
      const result = await app.call("POST", "ventures", {
        cookie: admin.cookie,
        body: { name: `Mo Labs ${logo.length}`, logo },
      });
      expect([logo, result.status, result.json.item?.logo]).toEqual([logo, 201, logo]);
    }
  });

  it("is refused to a member for a file the site shows, such as another brother's headshot, unless sent back unchanged", async () => {
    const app = await createTestApp();
    const admin = await app.adminAccount({ person: { name: "Ada Admin" } });
    const member = await app.member({ person: { name: "Mo Member" } });
    const other = "/headshots-fall2026/Bo-Example.webp";
    const venture = (
      await app.call("POST", "ventures", { cookie: member.cookie, body: { name: "Mo Labs" } })
    ).json.item;
    const writes = [
      ["PATCH", "me/profile", { photo: other }],
      ["PATCH", `people/${member.person.id}`, { photo: other }],
      ["PATCH", `ventures/${venture.id}`, { logo: other }],
      ["POST", "ventures", { name: "Copy Co", logo: "/studentbusinesses/copy-co.webp" }],
    ];
    for (const [method, path, body] of writes) {
      const result = await app.call(method, path, { cookie: member.cookie, body });
      expect([path, result.status, result.json.error?.fields]).toEqual([
        path,
        400,
        { [Object.keys(body).at(-1)]: "unknown photo" },
      ]);
    }
    expect((await app.store.get("people", member.person.id)).photo ?? null).toBeNull();
    // An admin set the member's headshot; the member's own save sends it back as it is.
    const own = "/headshots-fall2026/Mo-Member.webp";
    await app.call("PATCH", `people/${member.person.id}`, {
      cookie: admin.cookie,
      body: { photo: own },
    });
    const kept = await app.call("PATCH", "me/profile", {
      cookie: member.cookie,
      body: { photo: own, hobbies: "Chess" },
    });
    expect([kept.status, kept.json.person?.photo]).toEqual([200, own]);
  });
});

describe("linking an upload another record already links", () => {
  it("is refused to a member even for their own upload, so a former founder can't take a logo off the public page", async () => {
    const app = await createTestApp();
    const admin = await app.adminAccount({ person: { name: "Ada Admin" } });
    const gus = await app.member({ person: { name: "Gus Grower" } });
    const fran = await app.member({ person: { name: "Fran Founder" } });
    const logo = (await app.call("POST", "photos", { cookie: gus.cookie, raw: PNG })).json.photo;
    const venture = await app.call("POST", "ventures", {
      cookie: gus.cookie,
      body: {
        name: "Gus Labs",
        founderIds: [gus.person.id, fran.person.id],
        logo,
        showOnSite: true,
      },
    });
    expect(venture.status).toBe(201);
    const id = venture.json.item.id;
    await app.call("PATCH", `ventures/${id}`, {
      cookie: admin.cookie,
      body: { siteApproved: true },
    });
    // Fran takes Gus off the founders; Gus uploaded the logo but is no longer a founder.
    const dropped = await app.call("PATCH", `ventures/${id}`, {
      cookie: fran.cookie,
      body: { founderIds: [fran.person.id] },
    });
    expect(dropped.status).toBe(200);
    await app.call("PATCH", `ventures/${id}`, {
      cookie: admin.cookie,
      body: { siteApproved: true },
    });
    const publicLogo = async () =>
      (await app.call("GET", `public/ventures/${id}/logo`, { headers: { "X-ENT-Portal": null } }))
        .status;
    expect(await publicLogo()).toBe(200);
    for (const [method, path, body] of [
      ["PATCH", "me/profile", { photo: logo }],
      ["PATCH", `people/${gus.person.id}`, { photo: logo }],
      ["POST", "ventures", { name: "Gus Two", logo }],
    ]) {
      const result = await app.call(method, path, { cookie: gus.cookie, body });
      expect([path, result.status, result.json.error?.fields]).toEqual([
        path,
        400,
        { [Object.keys(body).at(-1)]: "unknown photo" },
      ]);
    }
    expect((await app.store.get("people", gus.person.id)).photo ?? null).toBeNull();
    expect(await publicLogo()).toBe(200);
    // Fran, a founder, sends the logo back unchanged; an admin may link it anywhere.
    const kept = await app.call("PATCH", `ventures/${id}`, {
      cookie: fran.cookie,
      body: { tagline: "Still growing", logo },
    });
    expect(kept.status).toBe(200);
    const byAdmin = await app.call("POST", "ventures", {
      cookie: admin.cookie,
      body: { name: "Admin Copy", logo },
    });
    expect(byAdmin.status).toBe(201);
  });

  it("is allowed again once the record that linked it is deleted", async () => {
    const app = await createTestApp();
    const gus = await app.member({ person: { name: "Gus Grower" } });
    const logo = (await app.call("POST", "photos", { cookie: gus.cookie, raw: PNG })).json.photo;
    const venture = await app.call("POST", "ventures", {
      cookie: gus.cookie,
      body: { name: "Gus Labs", founderIds: [gus.person.id], logo },
    });
    await app.store.softDelete("ventures", venture.json.item.id, { actor: "Admin" });
    const result = await app.call("PATCH", "me/profile", {
      cookie: gus.cookie,
      body: { photo: logo },
    });
    expect(result.status).toBe(200);
  });
});
