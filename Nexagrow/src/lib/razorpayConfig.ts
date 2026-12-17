// NODE_ENV is also production for a preview build. Only Vercel production may use live keys.
export function paymentCredentials() {
  const mode = process.env.VERCEL_ENV === 'production' ? 'live' : 'test';
  const key_id = (process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID)?.trim();
  const key_secret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!key_id?.startsWith('rzp_' + mode + '_') || !key_secret) return null;
  return { key_id, key_secret, mode };
}

export function checkoutCredentials() {
  const credentials = paymentCredentials();
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!credentials || !secret || secret === credentials.key_secret) return null;
  return credentials;
}
