import "server-only";

import { z } from "zod";
import { appSurface } from "@/lib/app-surface";
import type { WorkspaceContextValue } from "@/lib/auth/workspace-context";
import { createAdminClient } from "@/lib/supabase/admin";
import { welcomeCoffeeOffer, type WelcomeCoffeeAction } from "./church-square-loyalty";

const squareId = z.string().regex(/^[A-Za-z0-9_:-]{1,192}$/);
const instant = z.iso.datetime({ offset: true });

export function churchWelcomeCoffeeConfiguration() {
  if (appSurface !== "operations" || process.env.VERCEL_ENV !== "production") return;
  const program = squareId.safeParse(process.env.SQUARE_CHURCH_WELCOME_COFFEE_PROGRAM_ID?.trim());
  const start = instant.safeParse(process.env.LE_YARD_CHURCH_WELCOME_COFFEE_START_AT?.trim());
  if (program.success && start.success) return { programId: program.data, startAt: Date.parse(start.data) };
}

const enrollment = z.object({
  merchant_id: squareId,
  location_id: squareId.optional(),
  type: z.literal("loyalty.account.created"),
  data: z.object({
    type: z.literal("loyalty_account"),
    id: squareId,
    object: z.object({
      loyalty_account: z.object({
        id: squareId,
        customer_id: squareId,
        program_id: squareId,
        enrolled_at: instant,
      }),
    }),
  }),
});

export async function issueChurchWelcomeCoffee(
  payload: unknown,
  scope: { merchantId: string; squareLocationId: string },
) {
  const settings = churchWelcomeCoffeeConfiguration();
  if (!settings) return;
  const event = enrollment.parse(payload);
  if (event.merchant_id !== scope.merchantId) return;
  if (event.location_id && event.location_id !== scope.squareLocationId) return;

  const account = event.data.object.loyalty_account;
  if (account.id !== event.data.id || account.program_id !== settings.programId) return;
  if (Date.parse(account.enrolled_at) < settings.startAt) return;

  const { error } = await createAdminClient().rpc("service_issue_church_welcome_coffee", {
    p_account_id: account.id,
    p_customer_id: account.customer_id,
    p_enrolled_at: account.enrolled_at,
  }).abortSignal(AbortSignal.timeout(6_000));
  if (error) throw new Error("Welcome coffee could not be issued.");
}

export async function manageChurchWelcomeCoffee(
  workspace: WorkspaceContextValue,
  accountId: string,
  change?: WelcomeCoffeeAction,
) {
  const { data, error } = await createAdminClient().rpc("service_manage_church_welcome_coffee", {
    p_actor_id: workspace.identity.userId,
    p_location_id: workspace.activeLocation.id,
    p_account_id: accountId,
    p_action: change?.action ?? "read",
    p_reservation_id: change?.reservationId,
  }).abortSignal(AbortSignal.timeout(6_000));
  if (error) throw new Error("Welcome coffee could not be checked.");
  return welcomeCoffeeOffer.parse(data);
}
