import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { env } from "../../config/env.js";
import { orders } from "../../db/collections.js";
import { ApiError } from "../../utils/ApiError.js";
import { ok } from "../../utils/respond.js";
import { finalizePaidOrder, markOrderUnpaid } from "./finalize.service.js";
import { retrieveStripeSession, verifyStripeWebhook } from "./stripe.service.js";
import { isValidSslcommerzPayment, validateSslcommerzPayment } from "./sslcommerz.service.js";

/** POST /api/payments/webhook — raw body, signature verified. */
export async function stripeWebhook(req: Request, res: Response): Promise<void> {
  const signature = req.headers["stripe-signature"];
  if (!signature || typeof signature !== "string") {
    throw new ApiError(400, "Missing Stripe signature");
  }
  let event;
  try {
    event = verifyStripeWebhook(req.body as Buffer, signature);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "Stripe webhook signature verification failed");
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const orderId = session.metadata?.orderId;
    if (orderId && session.payment_status === "paid") {
      await finalizePaidOrder(orderId, {
        gateway: "stripe",
        transactionId:
          typeof session.payment_intent === "string" ? session.payment_intent : session.id,
        amount: (session.amount_total ?? 0) / 100,
        currency: (session.currency ?? "usd").toUpperCase(),
        validationData: { sessionId: session.id, paymentStatus: session.payment_status },
      });
    }
  }
  if (event.type === "checkout.session.expired") {
    const orderId = event.data.object.metadata?.orderId;
    if (orderId) await markOrderUnpaid(orderId, "cancelled");
  }
  res.json({ received: true });
}

/**
 * GET /api/payments/stripe/verify?session_id=...
 * Lets the success page confirm payment even before the webhook lands.
 */
export async function stripeVerify(req: Request, res: Response): Promise<void> {
  const sessionId = (req.query as { session_id: string }).session_id;
  const session = await retrieveStripeSession(sessionId);
  const orderId = session.metadata?.orderId;
  if (!orderId) throw new ApiError(404, "Order not found for this session");
  const order = await orders().findOne({ _id: new ObjectId(orderId) });
  if (!order) throw new ApiError(404, "Order not found");
  if (req.user!.role !== "admin" && order.buyerId !== req.user!.id) {
    throw new ApiError(403, "You can only verify your own payments");
  }
  if (session.payment_status === "paid") {
    const { order: paid } = await finalizePaidOrder(orderId, {
      gateway: "stripe",
      transactionId:
        typeof session.payment_intent === "string" ? session.payment_intent : session.id,
      amount: (session.amount_total ?? 0) / 100,
      currency: (session.currency ?? "usd").toUpperCase(),
      validationData: { sessionId: session.id, verifiedVia: "session-retrieve" },
    });
    ok(res, { orderId, paymentStatus: paid?.paymentStatus ?? "paid", gateway: "stripe" });
    return;
  }
  ok(res, { orderId, paymentStatus: order.paymentStatus, gateway: "stripe" });
}

async function handleSslcommerzSuccessLike(
  body: Record<string, string | undefined>,
): Promise<{ orderId: string | null; paid: boolean }> {
  const tranId = body.tran_id;
  const valId = body.val_id;
  if (!tranId || !ObjectId.isValid(tranId)) return { orderId: null, paid: false };
  const order = await orders().findOne({ _id: new ObjectId(tranId) });
  if (!order) return { orderId: tranId, paid: false };
  if (order.paymentStatus === "paid") return { orderId: tranId, paid: true };
  if (!valId) return { orderId: tranId, paid: false };

  // Never trust the callback itself — validate server-to-server first.
  const validation = await validateSslcommerzPayment(valId);
  if (!isValidSslcommerzPayment(validation, order)) {
    return { orderId: tranId, paid: false };
  }
  await finalizePaidOrder(tranId, {
    gateway: "sslcommerz",
    transactionId: String(validation.bank_tran_id ?? valId),
    amount: Number(validation.amount ?? order.gatewayAmount ?? 0),
    currency: "BDT",
    validationData: {
      valId,
      status: validation.status,
      cardType: validation.card_type ?? null,
      bankTranId: validation.bank_tran_id ?? null,
    },
  });
  return { orderId: tranId, paid: true };
}

/** Browser redirect callbacks from SSLCommerz. */
export async function sslcommerzSuccess(req: Request, res: Response): Promise<void> {
  const { orderId, paid } = await handleSslcommerzSuccessLike(req.body ?? {});
  const target = paid
    ? `${env.clientUrl}/payment/success?orderId=${orderId ?? ""}&gateway=sslcommerz`
    : `${env.clientUrl}/payment/failed?orderId=${orderId ?? ""}&gateway=sslcommerz`;
  res.redirect(303, target);
}

export async function sslcommerzFail(req: Request, res: Response): Promise<void> {
  const tranId = (req.body as { tran_id?: string } | undefined)?.tran_id;
  if (tranId) await markOrderUnpaid(tranId, "failed");
  res.redirect(303, `${env.clientUrl}/payment/failed?orderId=${tranId ?? ""}&gateway=sslcommerz`);
}

export async function sslcommerzCancel(req: Request, res: Response): Promise<void> {
  const tranId = (req.body as { tran_id?: string } | undefined)?.tran_id;
  if (tranId) await markOrderUnpaid(tranId, "cancelled");
  res.redirect(303, `${env.clientUrl}/payment/cancelled?orderId=${tranId ?? ""}&gateway=sslcommerz`);
}

/** Server-to-server IPN — same validation + idempotent finalize. */
export async function sslcommerzIpn(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as Record<string, string | undefined>;
  if (body.status === "FAILED") {
    if (body.tran_id) await markOrderUnpaid(body.tran_id, "failed");
    res.json({ received: true });
    return;
  }
  if (body.status === "CANCELLED") {
    if (body.tran_id) await markOrderUnpaid(body.tran_id, "cancelled");
    res.json({ received: true });
    return;
  }
  const { paid } = await handleSslcommerzSuccessLike(body);
  res.json({ received: true, paid });
}
