import { ObjectId } from "mongodb";
import { auth } from "./auth.js";
import { env } from "./config/env.js";
import { categories, orders, payments, products, reviews, users } from "./db/collections.js";
import { connectDb, getMongoClient } from "./db/mongo.js";
import type { ProductDoc, UserDoc } from "./types/index.js";
import { effectivePrice, roundMoney, splitCommission } from "./utils/pricing.js";
import { slugify } from "./utils/slug.js";
import { getPlatformDoc, listCoupons, saveCoupons } from "./modules/coupons/coupons.service.js";
import { refreshProductRating } from "./modules/reviews/reviews.service.js";

/**
 * Idempotent seed: safe to run repeatedly.
 * Demo accounts are created through Better Auth itself, so the seeded
 * admin/sellers/buyers can really log in with the passwords below.
 * Change the admin credentials via ADMIN_EMAIL / ADMIN_PASSWORD env vars
 * before seeding production.
 */

const img = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1200&q=80`;

async function ensureUser(input: {
  name: string;
  email: string;
  password: string;
  image: string;
  patch: Record<string, unknown>;
}): Promise<UserDoc> {
  const email = input.email.toLowerCase();
  let user = await users().findOne({ email });
  if (!user) {
    await auth.api.signUpEmail({
      body: { name: input.name, email, password: input.password, image: input.image },
    });
    user = await users().findOne({ email });
  }
  if (!user) throw new Error(`Seed user ${email} could not be created`);
  await users().updateOne(
    { _id: user._id },
    { $set: { ...input.patch, profileImage: input.image, updatedAt: new Date() } },
  );
  const fresh = await users().findOne({ _id: user._id });
  return fresh!;
}

async function seed(): Promise<void> {
  await connectDb();
  const now = new Date();

  /* Categories */
  const categorySeed = [
    ["UI Kits", "Pixel-perfect interface kits and design systems"],
    ["Website Templates", "Production-ready website and landing page templates"],
    ["Source Code", "Starter kits and full source-code packages"],
    ["Graphics", "Illustrations, icons and graphic asset packs"],
    ["E-books", "Guides and e-books for creators and developers"],
    ["Presentation Templates", "Pitch decks and presentation templates"],
  ] as const;
  const categoryBySlug = new Map<string, string>();
  for (const [name, description] of categorySeed) {
    const slug = slugify(name);
    await categories().updateOne(
      { slug },
      {
        $set: { name, description, isActive: true, updatedAt: now },
        $setOnInsert: { _id: new ObjectId(), slug, createdAt: now },
      },
      { upsert: true },
    );
    const doc = await categories().findOne({ slug });
    categoryBySlug.set(slug, String(doc!._id));
  }
  console.log(`Categories ready: ${categorySeed.length}`);

  /* Coupons (embedded platform document) */
  await getPlatformDoc();
  const existingCoupons = await listCoupons();
  if (!existingCoupons.some((c) => c.code === "WELCOME10")) {
    existingCoupons.push({
      code: "WELCOME10",
      discountType: "percent",
      discountValue: 10,
      expiryDate: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
      usageLimit: 100,
      usedCount: 0,
      usedBy: [],
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    await saveCoupons(existingCoupons);
  }
  console.log("Coupon WELCOME10 ready");

  /* Users */
  const admin = await ensureUser({
    name: env.adminName,
    email: env.adminEmail ?? "admin@pixelmart.com",
    password: env.adminPassword ?? "Admin123",
    image: img("photo-1472099645785-5658abf4ff4e"),
    patch: { role: "admin", status: "active", bio: "PixelMart platform administrator" },
  });
  console.log(`Admin ready: ${admin.email}`);

  const sellerSeed = [
    {
      name: "Ayesha Rahman",
      email: "seller1@pixelmart.com",
      storeName: "Ayesha Design Studio",
      storeDescription: "Premium UI kits and design systems for product teams.",
      image: img("photo-1494790108377-be9c29b29330"),
      verified: true,
    },
    {
      name: "Tanvir Hasan",
      email: "seller2@pixelmart.com",
      storeName: "Tanvir Code Labs",
      storeDescription: "Full-stack starter kits and source-code packages.",
      image: img("photo-1500648767791-00dcc994a43e"),
      verified: true,
    },
    {
      name: "Nusrat Jahan",
      email: "seller3@pixelmart.com",
      storeName: "Nusrat Creative",
      storeDescription: "Illustrations, e-books and presentation templates.",
      image: img("photo-1438761681033-6461ffad8d80"),
      verified: false,
    },
  ];
  const sellers: UserDoc[] = [];
  for (const s of sellerSeed) {
    sellers.push(
      await ensureUser({
        name: s.name,
        email: s.email,
        password: "Seller123",
        image: s.image,
        patch: {
          role: "seller",
          status: "active",
          bio: s.storeDescription,
          sellerApplication: {
            status: "approved",
            storeName: s.storeName,
            storeDescription: s.storeDescription,
            submittedAt: now,
            reviewedAt: now,
          },
          sellerVerification: s.verified
            ? { status: "approved", info: "Seeded verified seller", verifiedBadge: true, submittedAt: now, reviewedAt: now }
            : { status: "none", verifiedBadge: false },
        },
      }),
    );
  }
  console.log(`Sellers ready: ${sellers.length} (password: Seller123)`);

  const buyerSeed = [
    { name: "Rahim Uddin", email: "buyer1@pixelmart.com", image: img("photo-1507003211169-0a1dd7228f2d") },
    { name: "Fatema Akter", email: "buyer2@pixelmart.com", image: img("photo-1544005313-94ddf0286df2") },
    { name: "Karim Sheikh", email: "buyer3@pixelmart.com", image: img("photo-1506794778202-cad84cf45f1d") },
  ];
  const buyers: UserDoc[] = [];
  for (const b of buyerSeed) {
    buyers.push(
      await ensureUser({
        name: b.name,
        email: b.email,
        password: "Buyer123",
        image: b.image,
        patch: { role: "buyer", status: "active" },
      }),
    );
  }
  console.log(`Buyers ready: ${buyers.length} (password: Buyer123)`);

  /* Products */
  type SeedProduct = {
    name: string;
    seller: number;
    category: string;
    short: string;
    price: number;
    discount?: number;
    tags: string[];
    fileType: string;
    fileSize: string;
    image: string;
    sales: number;
  };
  const productSeed: SeedProduct[] = [
    { name: "Nebula Dashboard UI Kit", seller: 0, category: "ui-kits", short: "240+ dashboard screens, dark and light modes, Figma variables included.", price: 79, discount: 59, tags: ["figma", "dashboard", "ui kit", "saas"], fileType: "Figma", fileSize: "182 MB", image: img("photo-1551288049-bebda4e38f71"), sales: 142 },
    { name: "Aurora Landing Page Template", seller: 0, category: "website-templates", short: "Conversion-focused SaaS landing template built with Next.js and Tailwind.", price: 49, discount: 39, tags: ["nextjs", "landing", "tailwind", "saas"], fileType: "ZIP", fileSize: "24 MB", image: img("photo-1467232004584-a241de8bcf5d"), sales: 98 },
    { name: "Pixel Commerce Starter Kit", seller: 1, category: "source-code", short: "Full-stack e-commerce starter with auth, payments and admin panel.", price: 129, discount: 99, tags: ["nextjs", "express", "mongodb", "stripe"], fileType: "ZIP", fileSize: "96 MB", image: img("photo-1556742049-0cfed4f6a45d"), sales: 76 },
    { name: "Orbit Icon Pack — 1200 Icons", seller: 2, category: "graphics", short: "1200 hand-crafted line icons in SVG, PNG and icon-font formats.", price: 29, tags: ["icons", "svg", "graphics"], fileType: "SVG", fileSize: "18 MB", image: img("photo-1561070791-2526d30994b5"), sales: 210 },
    { name: "Freelance Design Playbook", seller: 2, category: "e-books", short: "A 180-page practical guide to pricing, clients and design business.", price: 19, discount: 14, tags: ["ebook", "freelance", "business"], fileType: "PDF", fileSize: "42 MB", image: img("photo-1544716278-ca5e3f4abd8c"), sales: 64 },
    { name: "Vertex Pitch Deck Template", seller: 2, category: "presentation-templates", short: "Investor-ready pitch deck with 60 slides and data-viz components.", price: 39, tags: ["pitch deck", "presentation", "startup"], fileType: "PPTX", fileSize: "58 MB", image: img("photo-1557804506-669a67965ba0"), sales: 51 },
    { name: "Lumen Mobile App UI Kit", seller: 0, category: "ui-kits", short: "iOS and Android app screens for fintech, health and social apps.", price: 69, discount: 49, tags: ["figma", "mobile", "app", "ui kit"], fileType: "Figma", fileSize: "210 MB", image: img("photo-1512941937669-90a1b58e7e9c"), sales: 87 },
    { name: "Atlas Portfolio Template", seller: 0, category: "website-templates", short: "Minimal portfolio template for designers and photographers.", price: 35, tags: ["portfolio", "html", "template"], fileType: "ZIP", fileSize: "12 MB", image: img("photo-1460925895917-afdab827c52f"), sales: 43 },
    { name: "AuthForge Boilerplate", seller: 1, category: "source-code", short: "Production auth boilerplate with roles, sessions and rate limiting.", price: 89, discount: 69, tags: ["auth", "express", "typescript", "boilerplate"], fileType: "ZIP", fileSize: "31 MB", image: img("photo-1555066931-4365d14bab8c"), sales: 58 },
    { name: "Botanica Illustration Bundle", seller: 2, category: "graphics", short: "300 botanical illustrations in editable vector formats.", price: 24, discount: 18, tags: ["illustration", "vector", "graphics"], fileType: "AI", fileSize: "340 MB", image: img("photo-1490750967868-88aa4486c946"), sales: 37 },
    { name: "TypeScript in Practice", seller: 1, category: "e-books", short: "From basics to advanced patterns with real project examples.", price: 27, tags: ["ebook", "typescript", "programming"], fileType: "PDF", fileSize: "28 MB", image: img("photo-1515879218367-8466d910aaa4"), sales: 92 },
    { name: "Summit Webinar Deck Pack", seller: 2, category: "presentation-templates", short: "Webinar and workshop slides with speaker-note templates.", price: 33, discount: 25, tags: ["webinar", "presentation", "slides"], fileType: "PPTX", fileSize: "47 MB", image: img("photo-1540575467063-178a50c2df87"), sales: 29 },
    { name: "Halo Design System Pro", seller: 0, category: "ui-kits", short: "Enterprise design system with tokens, components and documentation.", price: 149, discount: 119, tags: ["design system", "figma", "tokens"], fileType: "Figma", fileSize: "260 MB", image: img("photo-1581291518857-4e27b48ff24e"), sales: 66 },
    { name: "Marketplace API Starter", seller: 1, category: "source-code", short: "Multi-vendor marketplace API with orders, payouts and reviews.", price: 119, tags: ["api", "express", "mongodb", "marketplace"], fileType: "ZIP", fileSize: "44 MB", image: img("photo-1551434678-e076c223a692"), sales: 41 },
  ];

  const seededProducts: ProductDoc[] = [];
  for (const p of productSeed) {
    const slug = slugify(p.name);
    const existing = await products().findOne({ slug });
    if (existing) {
      seededProducts.push(existing);
      continue;
    }
    const doc: ProductDoc = {
      _id: new ObjectId(),
      sellerId: String(sellers[p.seller]._id),
      name: p.name,
      slug,
      categoryId: categoryBySlug.get(p.category)!,
      shortDescription: p.short,
      fullDescription: `${p.short} This premium digital product includes lifetime updates, clear documentation and a commercial licence for use in client and personal projects. Files are delivered instantly after purchase through your PixelMart library.`,
      thumbnailUrl: p.image,
      previewImages: [p.image],
      fileStorageKey: `pixelmart-private/${slug}.zip`,
      fileType: p.fileType,
      fileSize: p.fileSize,
      regularPrice: p.price,
      discountPrice: p.discount ?? null,
      tags: p.tags,
      status: "approved",
      rejectionReason: null,
      totalSales: p.sales,
      averageRating: 0,
      reviewCount: 0,
      updateNotices: [],
      createdAt: new Date(now.getTime() - Math.floor(Math.random() * 60) * 24 * 60 * 60 * 1000),
      updatedAt: now,
    };
    await products().insertOne(doc);
    seededProducts.push(doc);
  }
  console.log(`Products ready: ${seededProducts.length}`);

  /* Paid orders + payments + reviews so dashboards/trending are alive */
  const reviewSeed: Array<{ buyer: number; product: number; rating: number; comment: string }> = [
    { buyer: 0, product: 0, rating: 5, comment: "Beautifully organised Figma file. Saved our team weeks of dashboard work." },
    { buyer: 1, product: 0, rating: 5, comment: "Dark mode variants are excellent and the variables are clean." },
    { buyer: 2, product: 2, rating: 5, comment: "Payments and admin panel worked out of the box. Great documentation." },
    { buyer: 0, product: 3, rating: 4, comment: "Huge icon set with consistent stroke widths. Would love more arrows." },
    { buyer: 1, product: 6, rating: 5, comment: "Mobile screens feel native and the flows are thoughtful." },
    { buyer: 2, product: 10, rating: 5, comment: "Clear examples, especially the generics chapter. Highly recommended." },
    { buyer: 0, product: 12, rating: 4, comment: "Solid design system. Token naming took a day to learn, then it clicked." },
    { buyer: 1, product: 4, rating: 5, comment: "Pricing chapter alone paid for the book several times over." },
  ];

  for (const [index, r] of reviewSeed.entries()) {
    const buyer = buyers[r.buyer];
    const product = seededProducts[r.product];
    const buyerId = String(buyer._id);
    const productId = String(product._id);
    const tranId = `seed-payment-${index + 1}`;
    let order = await orders().findOne({ buyerId, "items.productId": productId, paymentStatus: "paid" });
    if (!order) {
      const unitPrice = effectivePrice(product);
      const { platformCommission, sellerNet } = splitCommission(unitPrice);
      const createdAt = new Date(now.getTime() - (index + 3) * 6 * 24 * 60 * 60 * 1000);
      order = {
        _id: new ObjectId(),
        buyerId,
        items: [
          {
            productId,
            sellerId: product.sellerId,
            title: product.name,
            unitPrice,
            quantity: 1,
            grossAmount: unitPrice,
            platformCommission,
            sellerNet,
          },
        ],
        subtotal: unitPrice,
        couponCode: null,
        discountAmount: 0,
        finalAmount: roundMoney(unitPrice),
        paymentStatus: "paid",
        orderStatus: "completed",
        gateway: index % 3 === 2 ? "sslcommerz" : "stripe",
        currency: "USD",
        gatewayAmount: index % 3 === 2 ? roundMoney(unitPrice * env.usdToBdtRate) : unitPrice,
        gatewayCurrency: index % 3 === 2 ? "BDT" : "USD",
        createdAt,
        updatedAt: createdAt,
      };
      await orders().insertOne(order);
      await payments().updateOne(
        { transactionId: tranId },
        {
          $setOnInsert: {
            _id: new ObjectId(),
            orderId: String(order._id),
            buyerId,
            transactionId: tranId,
            gateway: order.gateway,
            amount: order.gatewayAmount!,
            currency: order.gatewayCurrency!,
            status: "paid",
            gatewayValidationData: { seeded: true },
            validatedAt: createdAt,
            createdAt,
          },
        },
        { upsert: true },
      );
    }
    const existingReview = await reviews().findOne({ productId, buyerId });
    if (!existingReview) {
      await reviews().insertOne({
        _id: new ObjectId(),
        productId,
        buyerId,
        orderId: String(order._id),
        rating: r.rating,
        comment: r.comment,
        isRemoved: false,
        moderationReason: null,
        createdAt: new Date(now.getTime() - (index + 2) * 5 * 24 * 60 * 60 * 1000),
        updatedAt: now,
      });
    }
  }
  for (const product of seededProducts) {
    await refreshProductRating(String(product._id));
  }
  console.log(`Reviews ready: ${reviewSeed.length}`);
  console.log("Seed complete.");
}

seed()
  .catch((error) => {
    console.error("Seed failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await getMongoClient().close().catch(() => undefined);
  });
