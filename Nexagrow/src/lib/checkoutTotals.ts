export const FREE_SHIPPING = 1000;
export const DELIVERY_FEE = 59;

export function validPrice(value: unknown): value is number {
  return typeof value === 'number' && value > 0 &&
    Number.isSafeInteger(Math.round(value * 100)) && Math.round(value * 100) / 100 === value;
}

export function validGst(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 100 && Math.round(value * 100) / 100 === value;
}

// Prices exclude GST. Use paise and basis points until the existing whole-rupee tax rounding step.
export function priceLine(price: number, quantity: number, gstPercentage = 18) {
  const paise = Math.round(price * 100) * quantity;
  const basisPoints = Math.round(gstPercentage * 100);
  return { paise, gst: Math.round(paise * basisPoints / 1_000_000) };
}

export function cartTotals(items: ReadonlyArray<{
  product: { price: number; gstPercentage?: number };
  selectedPricing?: { price: number };
  quantity: number;
}>) {
  let subtotalPaise = 0;
  let productTax = 0;
  for (const item of items) {
    const line = priceLine(item.selectedPricing?.price ?? item.product.price, item.quantity, item.product.gstPercentage);
    subtotalPaise += line.paise;
    productTax += line.gst;
  }
  return checkoutTotals(subtotalPaise / 100, productTax);
}

export function checkoutTotals(subtotal: number, productTax: number) {
  subtotal = Math.round(subtotal * 100) / 100;
  const shippingCost = subtotal === 0 || subtotal >= FREE_SHIPPING ? 0 : DELIVERY_FEE;
  const deliveryGst = priceLine(shippingCost, 1, 18).gst;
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
