import type { ObjectId } from "mongodb";

export type Role = "buyer" | "seller" | "admin";
export type UserStatus = "active" | "blocked";
export type ProductStatus = "pending" | "approved" | "rejected" | "archived";
export type PaymentStatus = "pending" | "paid" | "failed" | "cancelled";

export interface SellerApplication {
  status: "none" | "pending" | "approved" | "rejected";
  storeName?: string;
  storeDescription?: string;
  details?: string;
  submittedAt?: Date;
  reviewedAt?: Date;
  rejectionReason?: string;
}

export interface SellerVerification {
  status: "none" | "pending" | "approved" | "rejected";
  info?: string;
  verifiedBadge: boolean;
  submittedAt?: Date;
  reviewedAt?: Date;
  rejectionReason?: string;
}

export interface UserDoc {
  _id: ObjectId | string;
  name: string;
  email: string;
  emailVerified?: boolean;
  profileImage?: string | null;
  phone?: string;
  bio?: string;
  role: Role;
  status: UserStatus;
  wishlist?: string[];
  downloadHistory?: Array<{ productId: string; downloadedAt: Date }>;
  sellerApplication?: SellerApplication;
  sellerVerification?: SellerVerification;
  createdAt: Date;
  updatedAt: Date;
}

export interface Coupon {
  code: string;
  discountType: "percent" | "fixed";
  discountValue: number;
  minSubtotal?: number;
  expiryDate: Date;
  usageLimit: number;
  usedCount: number;
  usedBy: string[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CategoryDoc {
  _id: ObjectId;
  name: string;
  slug: string;
  description?: string;
  isActive: boolean;
  /** Optional 3: coupons live embedded in the platform document of this
   *  collection so the mandatory 6-collection design stays unchanged. */
  coupons?: Coupon[];
  createdAt: Date;
  updatedAt?: Date;
}

export interface UpdateNotice {
  version: string;
  message: string;
  updatedAt: Date;
}

export interface ProductDoc {
  _id: ObjectId;
  sellerId: string;
  name: string;
  slug: string;
  categoryId: string;
  shortDescription: string;
  fullDescription: string;
  thumbnailUrl: string;
  previewImages: string[];
  fileStorageKey: string;
  fileType: string;
  fileSize: string;
  regularPrice: number;
  discountPrice?: number | null;
  tags: string[];
  status: ProductStatus;
  rejectionReason?: string | null;
  totalSales: number;
  averageRating: number;
  reviewCount: number;
  updateNotices?: UpdateNotice[];
  createdAt: Date;
  updatedAt: Date;
}

export interface OrderItem {
  productId: string;
  sellerId: string;
  title: string;
  unitPrice: number;
  quantity: number;
  grossAmount: number;
  platformCommission: number;
  sellerNet: number;
}

export interface OrderDoc {
  _id: ObjectId;
  buyerId: string;
  items: OrderItem[];
  subtotal: number;
  couponCode?: string | null;
  discountAmount: number;
  finalAmount: number;
  paymentStatus: PaymentStatus;
  orderStatus: "pending" | "completed" | "cancelled";
  /** Payment gateway chosen at checkout: "stripe" (USD) or "sslcommerz" (BDT). */
  gateway: "stripe" | "sslcommerz";
  /** Base currency of subtotal/finalAmount (product prices are USD). */
  currency: string;
  /** Amount actually charged by the gateway, in gatewayCurrency. */
  gatewayAmount?: number;
  gatewayCurrency?: string;
  stripeSessionId?: string;
  tranId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentDoc {
  _id: ObjectId;
  orderId: string;
  buyerId: string;
  transactionId: string;
  gateway: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  gatewayValidationData?: Record<string, unknown>;
  validatedAt?: Date;
  createdAt: Date;
}

export interface ReviewDoc {
  _id: ObjectId;
  productId: string;
  buyerId: string;
  orderId: string;
  rating: number;
  comment: string;
  isRemoved: boolean;
  moderationReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: UserStatus;
  profileImage?: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}
