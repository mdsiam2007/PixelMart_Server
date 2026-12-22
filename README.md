# PixelMart — Digital Product Marketplace (Server)

Express.js + TypeScript + MongoDB backend for the PixelMart multi-vendor digital marketplace.

## Links
- **Live API**: _To be added after production deployment_
- **Client Repository**: https://github.com/mdsiam2007/PixelMart

## Key Features
- Modular Express + TypeScript architecture with **Zod** request validation
- **Better Auth** (MongoDB Adapter) + JWT/session verification middleware (`verifyToken`, `verifyAdmin`, `verifySeller`, `verifyBuyer`)
- MongoDB 6-collection design with compound/text indexes and **Aggregation Pipelines**
- Server-side search, filtering, sorting, and pagination
- Stripe / SSLCommerz payment initiation and webhook verification (10% platform commission, 90% seller net)
- AI-powered product recommendation endpoint

## Better Auth Verification Architecture (Challenge 4)
_To be documented with exact implementation details once auth middleware is built._

## Tech Stack & Packages
_To be updated with exact installed npm packages._

## Setup
1. Copy `.env.example` to `.env` and fill in your credentials.
2. Run `npm install` and `npm run dev`.
