# Nexa Grow Farms 🌿

A modern web presence for **Nexa Grow Farms**, an organic wellness brand focused on premium Moringa products — bringing nature's powerhouse to your daily routine.

---

## 📌 Project Overview

**Nexa Grow Farms** is committed to providing fresh organic produce and high-potency natural supplements, with a focus on premium Moringa powder. This website was created to:

* Showcase premium Moringa products and organic offerings
* Build brand credibility and online visibility
* Provide an easy shopping experience across all devices

---

## 🌐 Live Site

🔗 [Nexa Grow Farms Website](https://nexagrowfarms.com)



## 📲 Responsive Design

The website is fully responsive and optimized for desktops, tablets, and smartphones, ensuring a smooth experience for every user.

---

## 🏗️ Component Architecture (Atomic Design)

The UI follows **Atomic Design** for clean, maintainable component structure:

| Tier | Location | Description |
|------|----------|-------------|
| **Atoms** | `src/components/atoms/` | Basic building blocks (Button, etc.) |
| **Molecules** | `src/components/molecules/` | Combinations of atoms (future) |
| **Organisms** | `src/components/organisms/` | Complex sections (Navbar, Hero, ProductExcellence) |

See `src/components/ARCHITECTURE.md` for full documentation.



## Checkout and staff configuration

Use a separate MongoDB database and Razorpay test keys for preview. Run `npm test` for synthetic regressions. The tests mock persistence and external services.

* Catalogue prices exclude GST. The cart adds GST at the product rate per line, plus 18% on delivery. Both use the existing whole-rupee rounding. Free delivery starts at ₹1,000 before tax.
* Set server-side `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` as a matching pair. Vercel production accepts live keys. Preview and local runs accept test keys only. A missing or reused webhook secret disables new online checkouts. COD remains available. The availability endpoint `GET /api/razorpay/create-order` returns only the configured mode. It cannot confirm provider connectivity.
* Configure a separate `RAZORPAY_WEBHOOK_SECRET` and subscribe `/api/razorpay/webhook` to `payment.captured` and `refund.processed`. Enable capture in Razorpay. The app records refunds and does not initiate them.
* Check for duplicate payment IDs before enabling payments. Verify a sparse unique index on `orders.razorpayPaymentId` and a TTL index on `chatlimits.createdAt` of 120 seconds. Review historical paid records against Razorpay before dispatch.
* Staff access requires a stored admin role, verified email and a second factor. Set server-only `ADMIN_TOTP_KEYS` to a JSON object mapping each staff MongoDB user ID to an independent 32-character uppercase Base32 secret. Provision the same key securely in that person's authenticator (SHA-1, six digits, 30 seconds). Sign in again and open `/admin`. A successful verification lasts eight hours. Missing keys disable staff access.
* For offline enrollment, run `node scripts/staff-mfa.cjs <staff-user-id>` in a private terminal. Scan the QR on the intended device and merge the generated entry into the correct environment’s secret store. Preserve other staff entries. Clear scrollback and redeploy after changing environment variables. Rotating a key requires fresh MFA on the next session check.
* OAuth sign-in requires a verified email claim and a matching provider. Existing users with a different sign-in provider must use their original method.
