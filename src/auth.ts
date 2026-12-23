import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { bearer, jwt } from "better-auth/plugins";
import { env } from "./config/env.js";
import { getDbHandle, getMongoClient } from "./db/mongo.js";

/**
 * Better Auth configuration.
 *
 * - MongoDB adapter; user records are stored in the domain `users`
 *   collection (modelName "users", Better Auth `image` mapped to the domain
 *   field `profileImage`), so there is a single source of truth for accounts.
 * - `role` and `status` are additional fields with `input: false`: clients
 *   can never set them through registration or profile updates. Every new
 *   account (email/password or Google) starts as an active buyer.
 * - No email verification and no forgot-password flow, per assignment rules.
 * - bearer() lets API clients send the session token as
 *   `Authorization: Bearer <token>`; jwt() exposes /api/auth/token and a
 *   JWKS endpoint for JWT-based verification (Challenge 4).
 */
export const auth = betterAuth({
  appName: "PixelMart",
  secret: env.betterAuthSecret,
  baseURL: env.betterAuthUrl,
  database: mongodbAdapter(getDbHandle(), {
    client: getMongoClient(),
    // Atlas supports transactions, a standalone local MongoDB does not;
    // disabling keeps the same code working in both environments.
    transaction: false,
  }),
  trustedOrigins: [env.clientUrl],
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
    requireEmailVerification: false,
  },
  socialProviders:
    env.googleClientId && env.googleClientSecret
      ? {
          google: {
            clientId: env.googleClientId,
            clientSecret: env.googleClientSecret,
          },
        }
      : undefined,
  user: {
    modelName: "users",
    fields: {
      image: "profileImage",
    },
    additionalFields: {
      role: { type: "string", required: false, defaultValue: "buyer", input: false },
      status: { type: "string", required: false, defaultValue: "active", input: false },
      phone: { type: "string", required: false, input: true },
      bio: { type: "string", required: false, input: true },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      // Assignment password rule: >= 6 chars, >= 1 uppercase, >= 1 lowercase.
      if (ctx.path === "/sign-up/email") {
        const password = (ctx.body as { password?: unknown } | undefined)?.password;
        if (
          typeof password !== "string" ||
          password.length < 6 ||
          !/[A-Z]/.test(password) ||
          !/[a-z]/.test(password)
        ) {
          throw new APIError("BAD_REQUEST", {
            message:
              "Password must be at least 6 characters and contain at least one uppercase and one lowercase letter",
          });
        }
      }
    }),
  },
  plugins: [bearer(), jwt()],
});

export type Auth = typeof auth;
