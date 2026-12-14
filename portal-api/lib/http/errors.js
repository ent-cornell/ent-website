// Errors that end a request with a JSON error body: { error: { code, message, fields? } }.
// Handlers throw them; the pipeline in lib/app.js turns them into responses. Messages never
// repeat a submitted value, so an error can't leak a members-only field.

export class HttpError extends Error {
  constructor(status, code, message, { fields = null, headers = {} } = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.headers = headers;
  }
}

export const invalid = (message = "Check the highlighted fields.", fields = null) =>
  new HttpError(400, "invalid", message, { fields });

export const unauthenticated = (message = "Sign in to continue.") =>
  new HttpError(401, "unauthenticated", message);

export const badPassword = () => new HttpError(401, "bad_password", "That password isn't right.");

export const forbidden = (message = "You can't do that.", fields = null) =>
  new HttpError(403, "forbidden", message, { fields });

export const signInRequired = () =>
  new HttpError(
    403,
    "sign_in_required",
    "The brother password only reads the portal. Sign in with Google to make changes.",
  );

export const pendingApproval = () =>
  new HttpError(403, "pending_approval", "An admin still has to approve your account.");

export const accountDisabled = () =>
  new HttpError(403, "account_disabled", "This account is disabled. Ask the exec board.");

export const notFound = (message = "Not found.") => new HttpError(404, "not_found", message);

export const methodNotAllowed = (allow) =>
  new HttpError(405, "method_not_allowed", "That method isn't allowed here.", {
    headers: { Allow: allow.join(", ") },
  });

export const conflict = (message, fields = null) =>
  new HttpError(409, "conflict", message, { fields });

export const versionConflict = () =>
  new HttpError(
    409,
    "version_conflict",
    "Someone changed this since you opened it. Reload and try again.",
  );

export const tooLarge = () => new HttpError(413, "too_large", "That request is too large.");

export const unsupportedMediaType = (message = "Send JSON with Content-Type: application/json.") =>
  new HttpError(415, "unsupported_media_type", message);

export const rateLimited = (retryAfterSeconds) =>
  new HttpError(429, "rate_limited", "Too many tries. Wait a few minutes and try again.", {
    headers: { "Retry-After": String(Math.max(1, Math.ceil(Number(retryAfterSeconds) || 1))) },
  });

export const serverError = () =>
  new HttpError(500, "server_error", "Something went wrong on our side. Try again later.");

export const googleNotConfigured = () =>
  new HttpError(503, "google_not_configured", "Google sign-in isn't set up yet.");

// The store (lib/store) throws StoreError with one of these codes. It is recognised by its code
// rather than by class, so this layer never has to import the store.
const STORE_CODES = new Set([
  "invalid",
  "invalid_ref",
  "lineage_cycle",
  "conflict",
  "version_conflict",
  "not_found",
]);

export function isStoreError(error) {
  return error instanceof Error && !(error instanceof HttpError) && STORE_CODES.has(error.code);
}

// The store's reasons in the words the validator uses for the same problems.
const REASON_MESSAGES = {
  required: "required",
  unknown_fields: "unknown field",
  type: "wrong type",
  bad_id: "not a valid id",
  duplicate_id: "repeated id",
  invalid_ref: "unknown or deleted record",
  lineage_cycle: "would make a loop",
  conflict: "already used",
  already_listed: "already listed",
};

function fieldNames(details) {
  if (Array.isArray(details.fields)) {
    return details.fields.filter((name) => typeof name === "string");
  }
  return typeof details.field === "string" ? [details.field] : [];
}

// The fields an "invalid" StoreError names, as { path: message }. Import errors also name the
// record ({ collection, id }), so their paths read "people.p_k3x9m2q7wd.bigId".
function fieldsFrom(details) {
  const message = REASON_MESSAGES[details.reason] ?? "invalid";
  const names = fieldNames(details);
  const collection = typeof details.collection === "string" ? details.collection : null;
  const id = typeof details.id === "string" ? details.id : null;
  const record = collection && id ? `${collection}.${id}` : collection;
  if (names.length === 0) return record ? { [record]: message } : null;
  return Object.fromEntries(names.map((name) => [record ? `${record}.${name}` : name, message]));
}

export function fromStoreError(error) {
  const details = error.details ?? {};
  const field = typeof details.field === "string" ? details.field : null;
  switch (error.code) {
    case "not_found":
      return notFound();
    case "version_conflict":
      return versionConflict();
    case "conflict":
      if (details.reason === "already_listed") {
        return conflict("A venture with that name is already listed.", {
          [field ?? "name"]: "already listed",
        });
      }
      return conflict(
        "That value is already used by another record.",
        field ? { [field]: "already used" } : null,
      );
    case "invalid_ref":
      return invalid(
        "A linked record doesn't exist or was deleted.",
        field ? { [field]: "unknown or deleted record" } : null,
      );
    case "lineage_cycle":
      return invalid("That big would make a loop in the lineage.", {
        [field ?? "bigId"]: "would make a loop",
      });
    default:
      return invalid(
        details.collection
          ? "The import didn't pass the database checks, so nothing was imported."
          : "The data didn't pass the database checks.",
        fieldsFrom(details),
      );
  }
}
