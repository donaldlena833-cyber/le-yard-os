import { handleWelcomeCoffee } from "./handler.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

const notificationUrl = "https://qcmwqnonxabdsntfsuzy.supabase.co/functions/v1/square-welcome-coffee";

Deno.serve(request => {
  const signatureKey = Deno.env.get("LY_SQUARE_WELCOME_SIGNATURE_KEY")?.trim();
  const accessToken = Deno.env.get("LY_SQUARE_WELCOME_ACCESS_TOKEN")?.trim();
  const attributeKey = Deno.env.get("LY_SQUARE_WELCOME_ATTRIBUTE_KEY")?.trim();
  const startsAt = Date.parse(Deno.env.get("LY_SQUARE_WELCOME_START_AT") ?? "");

  return handleWelcomeCoffee(request, signatureKey && accessToken && attributeKey && Number.isFinite(startsAt)
    ? {
      signatureKey, accessToken, attributeKey, startsAt, notificationUrl,
      merchantId: "ML7ZC989N8DA4",
      programId: "ec7d682b-6e89-452b-a56b-3c4827664375",
    } : undefined);
});
