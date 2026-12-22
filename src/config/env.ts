import dotenv from "dotenv";

dotenv.config();

const isProduction = process.env.NODE_ENV === "production";

function optional(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProduction,
  port: Number(process.env.PORT ?? 5000),
  clientUrl: optional("CLIENT_URL") ?? "http://localhost:3000",
  mongodbUri: optional("MONGODB_URI"),
  dbName: optional("DB_NAME") ?? "pixelmart",
  betterAuthSecret:
    optional("BETTER_AUTH_SECRET") ??
    (isProduction ? undefined : "dev-only-secret-change-me-32-chars-minimum"),
  betterAuthUrl: optional("BETTER_AUTH_URL") ?? "http://localhost:5000",
  googleClientId: optional("GOOGLE_CLIENT_ID"),
  googleClientSecret: optional("GOOGLE_CLIENT_SECRET"),
  stripeSecretKey: optional("STRIPE_SECRET_KEY"),
  stripeWebhookSecret: optional("STRIPE_WEBHOOK_SECRET"),
  sslcommerzStoreId: optional("SSLCOMMERZ_STORE_ID"),
  sslcommerzStorePasswd: optional("SSLCOMMERZ_STORE_PASSWD"),
  sslcommerzIsLive: (process.env.SSLCOMMERZ_IS_LIVE ?? "false").toLowerCase() === "true",
  // Product prices are stored in USD. SSLCommerz charges in BDT, converted
  // with this rate at checkout time. Update it when the market rate moves.
  usdToBdtRate: Number(process.env.USD_TO_BDT_RATE ?? 120),
  imgbbApiKey: optional("IMGBB_API_KEY"),
  aiApiKey: optional("AI_API_KEY"),
  aiModel: optional("AI_MODEL") ?? "gemini-2.5-flash",
  adminEmail: optional("ADMIN_EMAIL"),
  adminPassword: optional("ADMIN_PASSWORD"),
  adminName: optional("ADMIN_NAME") ?? "PixelMart Admin",
};

export function missingProductionEnv(): string[] {
  if (!env.isProduction) return [];
  const required: Array<[string, string | undefined]> = [
    ["MONGODB_URI", env.mongodbUri],
    ["BETTER_AUTH_SECRET", env.betterAuthSecret],
    ["BETTER_AUTH_URL", process.env.BETTER_AUTH_URL],
    ["CLIENT_URL", process.env.CLIENT_URL],
  ];
  return required.filter(([, v]) => !v).map(([k]) => k);
}
