import type { Collection } from "mongodb";
import { getDb } from "./mongo.js";
import type { CategoryDoc, OrderDoc, PaymentDoc, ProductDoc, ReviewDoc, UserDoc } from "../types/index.js";

/** The six mandatory domain collections. Better Auth additionally manages its
 *  own session/account/verification collections; its user records live in the
 *  domain `users` collection (see src/auth.ts). */
export const users = (): Collection<UserDoc> => getDb().collection<UserDoc>("users");
export const categories = (): Collection<CategoryDoc> => getDb().collection<CategoryDoc>("categories");
export const products = (): Collection<ProductDoc> => getDb().collection<ProductDoc>("products");
export const orders = (): Collection<OrderDoc> => getDb().collection<OrderDoc>("orders");
export const payments = (): Collection<PaymentDoc> => getDb().collection<PaymentDoc>("payments");
export const reviews = (): Collection<ReviewDoc> => getDb().collection<ReviewDoc>("reviews");
