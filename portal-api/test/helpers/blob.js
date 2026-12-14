// A fake of the Vercel Blob client the backups use ({ put, list, del } with @vercel/blob's
// signatures), keeping files in memory. `pageSize` keeps list pages small so the cursor is
// exercised; `fail` makes one method throw, like the SDK's own error classes.
class FakeBlobError extends Error {}

export function createFakeBlob({ pageSize = 4, fail = null } = {}) {
  const files = new Map();
  const urlOf = (pathname) => `https://fake-store.private.blob.vercel-storage.com/${pathname}`;

  function add(pathname, body = "{}", options = { access: "private" }) {
    files.set(pathname, { pathname, url: urlOf(pathname), body, options });
  }

  return {
    files,
    add,
    async put(pathname, body, options) {
      if (fail === "put") throw new FakeBlobError("Vercel Blob: refused at https://secret.example");
      if (files.has(pathname) && !options?.allowOverwrite) {
        throw new FakeBlobError("Vercel Blob: this blob already exists");
      }
      add(pathname, body, options);
      return { pathname, url: urlOf(pathname), contentType: options?.contentType };
    },
    async list({ prefix = "", cursor } = {}) {
      if (fail === "list") throw new FakeBlobError("Vercel Blob: list failed");
      const names = [...files.keys()].filter((name) => name.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = names.slice(start, start + pageSize);
      const hasMore = start + pageSize < names.length;
      return {
        blobs: page.map((name) => ({ pathname: name, url: files.get(name).url, size: 2 })),
        hasMore,
        cursor: hasMore ? String(start + pageSize) : undefined,
      };
    },
    async del(urls) {
      if (fail === "del") throw new FakeBlobError("Vercel Blob: delete failed");
      for (const url of [urls].flat()) {
        for (const [name, file] of files) if (file.url === url) files.delete(name);
      }
    },
  };
}
