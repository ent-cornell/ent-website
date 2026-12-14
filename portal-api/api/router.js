// The Vercel Function behind every /api/portal/* request. vercel.json rewrites
// /api/portal/<route> to /api/router?__route=<route>, and lib/app.js does the rest.
import { createPortalHandler } from "../lib/handler.js";

const handle = createPortalHandler();

export async function GET(request) {
  return handle(request);
}

export async function POST(request) {
  return handle(request);
}

export async function PUT(request) {
  return handle(request);
}

export async function PATCH(request) {
  return handle(request);
}

export async function DELETE(request) {
  return handle(request);
}

export async function OPTIONS(request) {
  return handle(request);
}
