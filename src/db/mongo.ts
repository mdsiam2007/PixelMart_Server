import { MongoClient, type Db } from "mongodb";
import { env } from "../config/env.js";

let client: MongoClient | null = null;
let db: Db | null = null;
let connecting: Promise<Db> | null = null;
let lastAttempt = 0;

export function getMongoClient(): MongoClient {
  if (!client) {
    client = new MongoClient(env.mongodbUri ?? "mongodb://127.0.0.1:27017", {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
  }
  return client;
}

/** Db handle without forcing a connection (Better Auth adapter needs one). */
export function getDbHandle(): Db {
  return getMongoClient().db(env.dbName);
}

export function dbStatus(): "connected" | "disconnected" {
  return db ? "connected" : "disconnected";
}

export async function connectDb(): Promise<Db> {
  if (db) return db;
  if (connecting) return connecting;
  if (!env.mongodbUri) {
    throw new Error("MONGODB_URI is not set");
  }
  lastAttempt = Date.now();
  connecting = (async () => {
    const mongo = getMongoClient();
    await mongo.connect();
    await mongo.db(env.dbName).command({ ping: 1 });
    db = mongo.db(env.dbName);
    await ensureIndexes(db);
    console.log(`Connected to MongoDB database "${env.dbName}"`);
    return db;
  })();
  try {
    return await connecting;
  } catch (error) {
    db = null;
    throw error;
  } finally {
    connecting = null;
  }
}

/** Connect if needed, but do not hammer a down database on every request. */
export async function ensureDb(): Promise<Db> {
  if (db) return db;
  if (Date.now() - lastAttempt < 5000 && lastAttempt !== 0) {
    throw new Error("Database is unavailable");
  }
  return connectDb();
}

export function getDb(): Db {
  if (!db) throw new Error("Database is not connected");
  return db;
}

export async function ensureIndexes(database: Db): Promise<void> {
  await Promise.all([
    database.collection("products").createIndexes([
      {
        key: { status: 1, categoryId: 1, regularPrice: 1, averageRating: -1, totalSales: -1, createdAt: -1 },
        name: "products_status_category_price_rating_sales_created",
      },
      { key: { sellerId: 1, status: 1 }, name: "products_seller_status" },
      {
        key: { name: "text", shortDescription: "text", fullDescription: "text", tags: "text" },
        name: "products_text_search",
      },
    ]),
    database.collection("orders").createIndexes([
      { key: { buyerId: 1, createdAt: -1 }, name: "orders_buyer_created" },
      { key: { "items.sellerId": 1, paymentStatus: 1 }, name: "orders_seller_payment" },
      { key: { paymentStatus: 1 }, name: "orders_payment_status" },
    ]),
    database.collection("payments").createIndexes([
      { key: { transactionId: 1 }, name: "payments_transaction_unique", unique: true },
      { key: { orderId: 1 }, name: "payments_order" },
      { key: { status: 1 }, name: "payments_status" },
    ]),
    database.collection("reviews").createIndexes([
      { key: { productId: 1, buyerId: 1 }, name: "reviews_product_buyer_unique", unique: true },
      { key: { productId: 1, isRemoved: 1, createdAt: -1 }, name: "reviews_product_active_created" },
    ]),
    // Better Auth also creates a unique users.email index named
    // users_email_uidx; reusing that exact name keeps this idempotent.
    database.collection("users").createIndexes([
      { key: { email: 1 }, name: "users_email_uidx", unique: true },
      { key: { role: 1, status: 1 }, name: "users_role_status" },
    ]),
    database.collection("categories").createIndexes([
      { key: { slug: 1 }, name: "categories_slug_unique", unique: true },
    ]),
  ]);
}
