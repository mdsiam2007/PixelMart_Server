import type { NextFunction, Request, Response } from "express";
import { ObjectId } from "mongodb";
import { fromNodeHeaders } from "better-auth/node";
import { auth } from "../auth.js";
import { users } from "../db/collections.js";
import type { Role, UserDoc } from "../types/index.js";
import { ApiError } from "../utils/ApiError.js";
import { idString } from "../utils/serialize.js";

async function findFreshUser(sessionUser: { id: string; email: string }): Promise<UserDoc | null> {
  // One query instead of up to three sequential lookups: the session user
  // id may be stored as an ObjectId or a plain string depending on how the
  // account was created, and email is the final fallback.
  const candidates: Array<Record<string, unknown>> = [];
  if (ObjectId.isValid(sessionUser.id)) candidates.push({ _id: new ObjectId(sessionUser.id) });
  candidates.push({ _id: sessionUser.id });
  candidates.push({ email: sessionUser.email.toLowerCase() });
  return users().findOne({ $or: candidates } as never);
}

/**
 * Challenge 4 — verifyToken.
 * Identity comes only from the verified Better Auth session (cookie or
 * Bearer session token; a JWT from /api/auth/token can also be presented to
 * Better Auth). The fresh user record is then loaded from MongoDB so role
 * changes and blocking take effect immediately. Client-supplied userId/role
 * values are never trusted.
 */
export async function verifyToken(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const hasCredential =
      Boolean(req.headers.authorization) || Boolean(req.headers.cookie);
    if (!hasCredential) throw new ApiError(401, "Authentication required");

    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session?.user) throw new ApiError(401, "Invalid or expired session");

    const fresh = await findFreshUser({ id: session.user.id, email: session.user.email });
    if (!fresh) throw new ApiError(401, "User account no longer exists");
    if ((fresh.status ?? "active") === "blocked") {
      throw new ApiError(403, "Your account has been blocked by the admin");
    }

    req.user = {
      id: idString(fresh._id),
      name: fresh.name,
      email: fresh.email,
      role: fresh.role ?? "buyer",
      status: fresh.status ?? "active",
      profileImage: fresh.profileImage ?? null,
    };
    next();
  } catch (error) {
    if (error instanceof ApiError) {
      next(error);
      return;
    }
    next(new ApiError(401, "Invalid or expired session"));
  }
}

/**
 * For guest-accessible endpoints (e.g. the AI chatbot): guests pass through,
 * but a positively identified blocked account is still refused. Session or
 * lookup failures fail open as guest — identity is never trusted from the
 * client, only from the verified Better Auth session.
 */
export async function optionalBlockedGuard(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const hasCredential =
      Boolean(req.headers.authorization) || Boolean(req.headers.cookie);
    if (!hasCredential) {
      next();
      return;
    }
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (session?.user) {
      const fresh = await findFreshUser({ id: session.user.id, email: session.user.email });
      if (fresh && (fresh.status ?? "active") === "blocked") {
        next(new ApiError(403, "Your account has been blocked by the admin"));
        return;
      }
    }
    next();
  } catch {
    next();
  }
}

function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new ApiError(401, "Authentication required"));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new ApiError(403, "You do not have permission to perform this action"));
      return;
    }
    next();
  };
}

export const verifyAdmin = requireRole("admin");
export const verifySeller = requireRole("seller");
export const verifyBuyer = requireRole("buyer");
