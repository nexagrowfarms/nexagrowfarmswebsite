export function checkoutTotals(subtotal: number, productTax: number) {
  subtotal = Math.round(subtotal * 100) / 100;
  const shippingCost = subtotal >= 1000 ? 0 : 59;
  const deliveryGst = Math.round(shippingCost * 0.18);
  const tax = productTax + deliveryGst;
  const amountInPaise = Math.round(subtotal * 100) + (shippingCost + tax) * 100;
  return { subtotal, shippingCost, deliveryGst, productTax, tax, amountInPaise, totalAmount: amountInPaise / 100 };
}

export function matchesQuote(quote: ReturnType<typeof checkoutTotals>, shown: Record<string, unknown> | undefined) {
  return (['subtotal', 'shippingCost', 'tax', 'totalAmount'] as const).every(field => {
    const amount = shown?.[field];
    return typeof amount === 'number' && Math.round(amount * 100) === Math.round(quote[field] * 100);
  });
}
