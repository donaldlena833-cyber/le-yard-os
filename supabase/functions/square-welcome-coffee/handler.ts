type Settings = {
  merchantId: string;
  programId: string;
  attributeKey: string;
  signatureKey: string;
  accessToken: string;
  notificationUrl: string;
  startsAt: number;
};

const offerValue = "Available — one coffee, any size, on the next visit";
const squareVersion = "2026-09-16";
const maxBodyBytes = 64 * 1024;
const squareId = /^[A-Za-z0-9_-]{1,192}$/;
const signatureFormat = /^[A-Za-z0-9+/]{43}=$/;
const encoder = new TextEncoder();

function reply(status: number) {
  return new Response(null, { status, headers: { "cache-control": "no-store" } });
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function validId(value: unknown): value is string {
  return typeof value === "string" && squareId.test(value);
}

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBodyBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const raw = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    raw.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return raw;
}

async function verifySignature(raw: Uint8Array, signature: string, settings: Settings) {
  const url = encoder.encode(settings.notificationUrl);
  const input = new Uint8Array(url.length + raw.length);
  input.set(url);
  input.set(raw, url.length);
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(settings.signatureKey), { name: "HMAC", hash: "SHA-256" }, false, ["verify"],
  );
  const signed = Uint8Array.from(atob(signature), char => char.charCodeAt(0));
  return crypto.subtle.verify("HMAC", key, signed, input);
}

async function issueOnce(customerId: string, settings: Settings, squareFetch: typeof fetch) {
  const path = `https://connect.squareup.com/v2/customers/${encodeURIComponent(customerId)}/custom-attributes/${encodeURIComponent(settings.attributeKey)}`;
  const headers = { authorization: `Bearer ${settings.accessToken}`, "square-version": squareVersion };
  const existing = await squareFetch(path, {
    headers, redirect: "error", signal: AbortSignal.timeout(2500),
  });
  if (existing.ok) {
    const current = record(record(await existing.json()).custom_attribute);
    // An existing status, including a redeemed voucher, is never overwritten.
    if (Object.keys(current).length) return;
    throw new Error("Unexpected Square attribute response.");
  }
  await existing.body?.cancel();
  if (existing.status !== 404) throw new Error("Square attribute lookup failed.");

  const digest = await crypto.subtle.digest(
    "SHA-256", encoder.encode(`le-yard-welcome:${settings.merchantId}:${customerId}`),
  );
  const key = Array.from(new Uint8Array(digest).slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
  const issued = await squareFetch(path, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ idempotency_key: `ly-welcome-${key}`, custom_attribute: { value: offerValue } }),
    redirect: "error",
    signal: AbortSignal.timeout(2500),
  });
  await issued.body?.cancel();
  if (!issued.ok) throw new Error("Square voucher issuance failed.");
}

export async function handleWelcomeCoffee(
  request: Request, settings: Settings | undefined, squareFetch: typeof fetch = fetch,
) {
  if (request.method !== "POST") return reply(405);
  if (!settings) return reply(503);
  const signature = request.headers.get("x-square-hmacsha256-signature");
  if (!signature || !signatureFormat.test(signature)) return reply(401);
  if (Number(request.headers.get("content-length")) > maxBodyBytes) return reply(413);

  try {
    const raw = await readBody(request);
    if (!raw) return reply(413);
    if (!await verifySignature(raw, signature, settings)) return reply(401);

    const event = record(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)));
    if (event.type !== "loyalty.account.created" || event.merchant_id !== settings.merchantId) return reply(204);
    const data = record(event.data);
    const account = record(record(data.object).loyalty_account);
    if (account.program_id !== settings.programId) return reply(204);
    if (!validId(account.id) || data.id !== account.id || !validId(account.customer_id) ||
      typeof account.enrolled_at !== "string" || !Number.isFinite(Date.parse(account.enrolled_at))) return reply(400);
    if (Date.parse(account.enrolled_at) < settings.startsAt) return reply(204);

    await issueOnce(account.customer_id, settings, squareFetch);
    return reply(204);
  } catch (error) {
    return reply(error instanceof SyntaxError ? 400 : 503);
  }
}
