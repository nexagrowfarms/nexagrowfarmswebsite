# Staff dashboard

Use the account menu or open `/admin/staff`. Each verified account has one role. Guests have no account. Customer accounts keep their shopping permissions.

| Role | Scope | Roles it can assign or revoke |
| --- | --- | --- |
| CTO | All website operations, financial reporting, final review and founder access | Founder and all roles below |
| Founder | Financial reporting, business decisions, operations and review overrides | Business Admin and all three teams |
| Business Admin | Catalogue, images, pricing, orders, enquiries, campaign and journal review | Support, Marketing, Content |
| Support | Read one order by number, view refund status and submit requests | None |
| Marketing | Submit homepage slides with a picture and text | None |
| Content | Submit illustrated journal posts with an optional public Instagram post or reel | None |

Existing `admin` accounts have Business Admin permissions, including team management. Review these accounts before deploying. A founder or CTO can convert them to Business Admin or revoke them. The website cannot assign the CTO role. Hosting, domain, payment provider, database and recovery permissions are managed separately.

## Activation checklist

1. Use an isolated preview database, separate authentication secrets, test payments and a separate Cloudinary environment. Confirm that preview changes cannot affect production. Use synthetic orders and dedicated test logins.
2. For the initial owner only, verify the owner's identity independently and confirm the correct verified account and provider. Provision an individual authenticator in a private terminal with `node scripts/staff-mfa.cjs <MongoDB-user-id>`. Scan the QR privately. Merge the entry into the server-only `ADMIN_TOTP_KEYS` JSON through the secret manager. Keep existing keys, clear terminal history and redeploy to load the secret. Never send a QR or key through chat.
3. A trusted database operator must set the initial verified owner's role to `cto` by exact account ID, increment `accessVersion` and record the change. Keep separate, securely stored recovery credentials and test recovery. No account is automatically promoted to CTO.
4. Sign in again, open the dashboard and verify the authenticator. Staff verification lasts up to eight hours. Verify the person’s identity independently. Enter their verified account email under Staff access, select the role and use a fresh code from your own authenticator. A code used to log in cannot be reused. The recipient must sign in again. Share the /admin/staff link. New staff generate a private QR code, scan it with their authenticator app and confirm a six-digit code within 10 minutes. They sign in again with a fresh code before using staff tools. Existing staff keep their authenticators.
5. Test all roles in separate sessions. Test approval, removal, a founder override and revocation while signed in. Check that only approved items appear on fresh public page loads. Confirm the founder and CTO can reconcile the totals against test payments. Verify Instagram playback using an embeddable public post and test image uploads on preview.
6. To revoke staff access choose Change role, then Customer. Role changes increment the session version and append a record to the account. This clears dashboard enrollment and any pending setup. For legacy accounts, also remove the individual key from the server configuration and redeploy before reassigning access.

## Operating details

- Only the CTO and founder see the financial summary. Gross collections sum paid orders. Net collections deduct recorded refunds and show pending refunds separately. These figures are order records, not bank settlement or profit figures. Business Admin has individual order amounts, order changes and existing cash-on-delivery payment and refund controls.
- Review decisions record the actor and time. A lower role cannot change a higher role's decision on the same item. Business decisions are internal records. Approval does not automatically change a price, issue a refund or block independent operational changes.
- Approved banners appear newest first with up to eight campaigns and the original hero. The journal and sitemap include approved stories. To replace an item, submit a new one and remove the old one. Removal leaves the review history and uploaded image in storage. Only upload images suitable for public distribution. Instagram controls playback availability.
- Before production, prioritize phishing-resistant WebAuthn credentials for privileged staff and independent alerts for role changes. Authenticator codes can be phished.

## Order emails

Set `RESEND_API_KEY` and `EMAIL_FROM` in production. Preview order mail is disabled. The verified Founder account receives separate placement and cancellation emails. Assign that role under Staff access before launch. If no verified Founder exists, customer updates continue and the missing recipient is logged.

COD orders are confirmed when saved. Online orders are confirmed after payment capture. Mark orders Shipped and Delivered in Orders as each event occurs. Cancellations notify the buyer and Founder. Customers get a separate refund email only after the provider confirms processing or a manager records a completed COD refund. For COD, return the money first. The dashboard button only records the refund.

## Razorpay refunds

A signed-in customer can request a refund in My Orders. Support and managers use order lookup. Enter a reason and the amount in rupees. Cancellation of a paid order creates an outstanding balance in the queue. A manager can create a request for that balance.

The CTO, founder or Business Admin can reject a request or approve the displayed amount with a fresh authenticator code. Approval submits a normal refund to the original Razorpay payment. Cash on delivery needs separate manual handling. Review any legacy admin accounts before enabling staff access.

Configure payment.captured, refund.processed and refund.failed webhooks. After a timeout, use Check / retry on the existing request. The server looks up its receipt and reuses the same idempotency key. Investigate persistent uncertainty in Razorpay before taking further action. Only a confirmed failure or rejection permits a replacement request for the same outstanding amount. A processed partial refund permits a new request for the balance.
