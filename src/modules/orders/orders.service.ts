import { ObjectId } from "mongodb";
import { orders, products, users } from "../../db/collections.js";
import type { OrderDoc, OrderItem } from "../../types/index.js";
import { ApiError } from "../../utils/ApiError.js";
import { checkCoupon, effectivePrice, roundMoney, splitCommission } from "../../utils/pricing.js";
import { findCoupon } from "../coupons/coupons.service.js";
import {
  createSslcommerzSession,
  sslcommerzConfigured,
  usdToBdt,
} from "../payments/sslcommerz.service.js";
import { createStripeCheckoutSession, stripeConfigured } from "../payments/stripe.service.js";
import type { CheckoutBody } from "./orders.validation.js";

export function serializeOrder(order: OrderDoc): Record<string, unknown> {
  return { ...order, _id: String(order._id), id: String(order._id) };
}

export async function checkout(
  buyer: { id: string; name: string; email: string },
  input: CheckoutBody,
) {
  // Fail before creating an order when the chosen gateway has no credentials.
  if (input.gateway === "stripe" && !stripeConfigured()) {
    throw new ApiError(503, "Stripe is not configured yet");
  }
  if (input.gateway === "sslcommerz" && !sslcommerzConfigured()) {
    throw new ApiError(503, "SSLCommerz is not configured yet");
  }

  // Merge duplicate cart lines, then price everything from the database —
  // client-sent prices are never accepted (they are not even in the schema).
  const merged = new Map<string, number>();
  for (const item of input.items) {
    merged.set(item.productId, Math.min(5, (merged.get(item.productId) ?? 0) + item.quantity));
  }
  const productDocs = await products()
    .find({ _id: { $in: [...merged.keys()].map((id) => new ObjectId(id)) }, status: "approved" })
    .toArray();
  if (productDocs.length !== merged.size) {
    throw new ApiError(400, "One or more products are unavailable for purchase");
  }

  const items: OrderItem[] = productDocs.map((product) => {
    const quantity = merged.get(String(product._id)) ?? 1;
    const unitPrice = effectivePrice(product);
    const grossAmount = roundMoney(unitPrice * quantity);
    const { platformCommission, sellerNet } = splitCommission(grossAmount);
    return {
      productId: String(product._id),
      sellerId: product.sellerId,
      title: product.name,
      unitPrice,
      quantity,
      grossAmount,
      platformCommission,
      sellerNet,
    };
  });
  const subtotal = roundMoney(items.reduce((sum, i) => sum + i.grossAmount, 0));

  let discountAmount = 0;
  let couponCode: string | null = null;
  if (input.couponCode) {
    const coupon = await findCoupon(input.couponCode);
    const check = checkCoupon(coupon, subtotal, buyer.id);
    if (!check.valid) throw new ApiError(400, check.reason);
    discountAmount = check.discountAmount;
    couponCode = coupon!.code;
  }
  const finalAmount = roundMoney(subtotal - discountAmount);
  if (finalAmount <= 0) throw new ApiError(400, "Order total must be greater than zero");

  const now = new Date();
  const order: OrderDoc = {
    _id: new ObjectId(),
    buyerId: buyer.id,
    items,
    subtotal,
    couponCode,
    discountAmount,
    finalAmount,
    paymentStatus: "pending",
    orderStatus: "pending",
    gateway: input.gateway,
    currency: "USD",
    gatewayAmount: input.gateway === "sslcommerz" ? usdToBdt(finalAmount) : finalAmount,
    gatewayCurrency: input.gateway === "sslcommerz" ? "BDT" : "USD",
    createdAt: now,
    updatedAt: now,
  };
  await orders().insertOne(order);

  try {
    if (input.gateway === "stripe") {
      const session = await createStripeCheckoutSession(order, buyer.email);
      await orders().updateOne(
        { _id: order._id },
        { $set: { stripeSessionId: session.sessionId, updatedAt: new Date() } },
      );
      return {
        orderId: String(order._id),
        gateway: input.gateway,
        currency: "USD",
        subtotal,
        discountAmount,
        finalAmount,
        checkoutUrl: session.checkoutUrl,
      };
    }
    const buyerDoc = ObjectId.isValid(buyer.id)
      ? await users().findOne({ _id: new ObjectId(buyer.id) })
      : null;
    const session = await createSslcommerzSession(order, {
      name: buyer.name,
      email: buyer.email,
      phone: buyerDoc?.phone,
    });
    await orders().updateOne(
      { _id: order._id },
      { $set: { tranId: session.tranId, updatedAt: new Date() } },
    );
    return {
      orderId: String(order._id),
      gateway: input.gateway,
      currency: "USD",
      subtotal,
      discountAmount,
      finalAmount,
      gatewayAmount: session.amountBdt,
      gatewayCurrency: "BDT",
      checkoutUrl: session.checkoutUrl,
    };
  } catch (error) {
    await orders().updateOne(
      { _id: order._id, paymentStatus: "pending" },
      { $set: { paymentStatus: "failed", updatedAt: new Date() } },
    );
    throw error;
  }
}

export async function getOwnOrder(user: { id: string; role: string }, orderId: string) {
  const order = await orders().findOne({ _id: new ObjectId(orderId) });
  if (!order) throw new ApiError(404, "Order not found");
  if (user.role !== "admin" && order.buyerId !== user.id) {
    throw new ApiError(403, "You can only view your own orders");
  }
  return serializeOrder(order);
}

export async function secureDownload(userId: string, productId: string) {
  const product = await products().findOne({ _id: new ObjectId(productId) });
  if (!product) throw new ApiError(404, "Product not found");
  const paidOrder = await orders().findOne({
    buyerId: userId,
    paymentStatus: "paid",
    "items.productId": productId,
  });
  if (!paidOrder) {
    throw new ApiError(403, "Purchase this product to download it");
  }
  if (ObjectId.isValid(userId)) {
    await users().updateOne(
      { _id: new ObjectId(userId) },
      {
        $push: {
          downloadHistory: {
            $each: [{ productId, downloadedAt: new Date() }],
            $slice: -20,
          },
        },
      } as never,
    );
  }
  const key = product.fileStorageKey;
  return {
    productId,
    title: product.name,
    fileType: product.fileType,
    fileSize: product.fileSize,
    // Private storage integration point: when the storage key is a URL the
    // paid buyer receives it only after the ownership check above. Swap
    // this for a signed URL when object storage (S3/R2) is connected.
    downloadUrl: /^https?:\/\//i.test(key) ? key : null,
    storageKey: /^https?:\/\//i.test(key) ? null : key,
  };
}
