import { ObjectId } from "mongodb";
import { orders, payments, products } from "../../db/collections.js";
import type { OrderDoc } from "../../types/index.js";
import { markCouponUsed } from "../coupons/coupons.service.js";

export interface FinalizeInput {
  gateway: "stripe" | "sslcommerz";
  transactionId: string;
  amount: number;
  currency: string;
  validationData?: Record<string, unknown>;
}

/**
 * Shared, idempotent "order paid" transition for both gateways.
 * Stripe webhooks, Stripe session verification, SSLCommerz IPN and the
 * SSLCommerz success callback all funnel through here; duplicate calls
 * (e.g. IPN + success callback) never double-count sales or payments.
 */
export async function finalizePaidOrder(
  orderId: string,
  input: FinalizeInput,
): Promise<{ order: OrderDoc | null; alreadyPaid: boolean }> {
  if (!ObjectId.isValid(orderId)) return { order: null, alreadyPaid: false };
  const order = await orders().findOne({ _id: new ObjectId(orderId) });
  if (!order) return { order: null, alreadyPaid: false };
  if (order.paymentStatus === "paid") return { order, alreadyPaid: true };

  const now = new Date();
  const result = await orders().updateOne(
    { _id: order._id, paymentStatus: { $ne: "paid" } },
    {
      $set: {
        paymentStatus: "paid",
        orderStatus: "completed",
        gateway: input.gateway,
        updatedAt: now,
      },
    },
  );
  if (result.modifiedCount === 0) {
    const fresh = await orders().findOne({ _id: order._id });
    return { order: fresh, alreadyPaid: true };
  }

  try {
    await payments().insertOne({
      _id: new ObjectId(),
      orderId,
      buyerId: order.buyerId,
      transactionId: input.transactionId,
      gateway: input.gateway,
      amount: input.amount,
      currency: input.currency,
      status: "paid",
      gatewayValidationData: input.validationData ?? {},
      validatedAt: now,
      createdAt: now,
    });
  } catch (error) {
    // Unique transactionId index: a duplicate payment record is harmless.
    if (!(error instanceof Error) || !/duplicate key/i.test(error.message)) throw error;
  }

  for (const item of order.items) {
    if (ObjectId.isValid(item.productId)) {
      await products().updateOne(
        { _id: new ObjectId(item.productId) },
        { $inc: { totalSales: item.quantity }, $set: { updatedAt: now } },
      );
    }
  }

  if (order.couponCode) {
    await markCouponUsed(order.couponCode, order.buyerId);
  }

  const fresh = await orders().findOne({ _id: order._id });
  return { order: fresh, alreadyPaid: false };
}

export async function markOrderUnpaid(
  orderId: string,
  status: "failed" | "cancelled",
): Promise<void> {
  if (!ObjectId.isValid(orderId)) return;
  await orders().updateOne(
    { _id: new ObjectId(orderId), paymentStatus: "pending" },
    {
      $set: {
        paymentStatus: status,
        orderStatus: status === "cancelled" ? "cancelled" : "pending",
        updatedAt: new Date(),
      },
    },
  );
}
