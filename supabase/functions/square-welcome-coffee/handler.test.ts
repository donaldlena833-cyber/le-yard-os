import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { handleWelcomeCoffee } from "./handler.ts";

const config = {
  merchantId: "merchant-1", programId: "program-1", attributeKey: "welcome_coffee",
  signatureKey: "synthetic-signing-key", accessToken: "synthetic-access-token",
  notificationUrl: "https://functions.example.test/square-welcome-coffee",
  startsAt: Date.parse("2026-12-07T00:00:00Z"),
};

function enrollment(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    merchant_id: config.merchantId, type: "loyalty.account.created",
    data: { id: "account-1", object: { loyalty_account: {
      id: "account-1", customer_id: "customer-1", program_id: config.programId,
      enrolled_at: "2026-12-07T01:00:00Z", mapping: { phone_number: "+12125550100" },
      ...overrides,
    } } },
  });
}

function request(body: string, signatureBody = body) {
  const signature = createHmac("sha256", config.signatureKey)
    .update(config.notificationUrl).update(signatureBody).digest("base64");
  return new Request(config.notificationUrl, {
    method: "POST", body, headers: { "x-square-hmacsha256-signature": signature },
  });
}

test("issues a Square customer voucher for a signed new enrollment", async () => {
  const writes: string[] = [];
  const square = async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (!init?.method) return new Response(null, { status: 404 });
    writes.push(String(init.body));
    return new Response(null, { status: 200 });
  };
  assert.equal((await handleWelcomeCoffee(request(enrollment()), config, square)).status, 204);
  assert.equal((await handleWelcomeCoffee(request(enrollment()), config, square)).status, 204);
  assert.equal(writes.length, 2);
  assert.equal(writes[0], writes[1]);
  assert.match(writes[0], /one coffee, any size, on the next visit/);
  assert.doesNotMatch(writes[0], /12125550100/);
});

test("preserves redeemed offers on webhook replay", async () => {
  const square = async (_input: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(init?.method, undefined);
    return Response.json({ custom_attribute: { value: "Redeemed" } });
  };
  assert.equal((await handleWelcomeCoffee(request(enrollment()), config, square)).status, 204);
});

test("rejects modified payloads and ignores other programs or older registrations", async () => {
  const square = async () => { assert.fail("unexpected Square call"); };
  assert.equal((await handleWelcomeCoffee(request(enrollment(), "modified"), config, square)).status, 401);
  assert.equal((await handleWelcomeCoffee(request(enrollment({ program_id: "unrelated" })), config, square)).status, 204);
  assert.equal((await handleWelcomeCoffee(request(enrollment({ enrolled_at: "2026-12-06T23:59:59Z" })), config, square)).status, 204);
  assert.equal((await handleWelcomeCoffee(request(enrollment()), undefined, square)).status, 503);
});

test("a failure in Square leaves the enrollment event eligible for retry", async () => {
  const square = async () => new Response(null, { status: 429 });
  assert.equal((await handleWelcomeCoffee(request(enrollment()), config, square)).status, 503);
});
