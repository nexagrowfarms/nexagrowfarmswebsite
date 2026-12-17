import { checkoutTotals, priceLine, validPrice, validGst } from './checkoutTotals';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { Product } from '@/models/Product';


export interface RequestedCartItem {
  productId?: string;
  product?: { _id?: string };
  quantity: number;
  selectedPricing?: {
    quantity: number;
    unit: string;
    price?: number;
    sizeLabel?: string;
  };
}

export interface ServerOrderItem {
  productId: mongoose.Types.ObjectId;
  productName: string;
  productImage: string;
  quantity: number;
  selectedPricing: {
    quantity: number;
    unit: 'gm' | 'kg' | 'piece' | 'dozen' | 'ml' | 'mg' | 'l';
    price: number;
    sizeLabel?: string;
  };
  itemTotal: number;
}

export interface ServerQuote {
  orderItems: ServerOrderItem[];
  subtotal: number;
  shippingCost: number;
  productTax: number;
  deliveryGst: number;
  tax: number;
  totalAmount: number;
  amountInPaise: number;
}

/**
 * Resolve cart items from MongoDB Product catalogue and compute authoritative
 * server-side prices, product-specific GST, delivery fee, and paise total.
 */
export async function quoteOrderFromCatalogue(
  requestedItems?: RequestedCartItem[]
): Promise<{ ok: true; quote: ServerQuote } | { ok: false; error: string; status: number }> {
  if (!Array.isArray(requestedItems) || !requestedItems.length) {
    return { ok: false, error: 'Select items before checkout', status: 400 };
  }

  const orderItems: ServerOrderItem[] = [];
  let subtotalPaise = 0;
  let productTax = 0;

  for (const item of requestedItems) {
    const rawId = item?.productId || item?.product?._id;
    if (typeof rawId !== 'string' || !mongoose.Types.ObjectId.isValid(rawId)) {
      return { ok: false, error: 'Invalid or unavailable product in cart', status: 400 };
    }

    const quantity = item.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
      return { ok: false, error: 'Invalid item quantity', status: 400 };
    }

    const product = await Product.findById(rawId).lean<{
      _id: mongoose.Types.ObjectId;
      name: string;
      image?: string;
      price?: number;
      gstPercentage?: number;
      pricing?: Array<{
        quantity: number;
        unit: 'gm' | 'kg' | 'piece' | 'dozen' | 'ml' | 'mg' | 'l';
        price: number;
        sizeLabel?: string;
      }>;
    }>();

    if (!product) {
      return { ok: false, error: `Product not found: ${rawId}`, status: 404 };
    }

    let matchedPricing: ServerOrderItem['selectedPricing'] | null = null;
    if (Array.isArray(product.pricing) && product.pricing.length > 0) {
      if (item.selectedPricing) {
        const found = product.pricing.find(
          (p) =>
            Number(p.quantity) === Number(item.selectedPricing?.quantity) &&
            p.unit === item.selectedPricing?.unit &&
            (p.sizeLabel || '') === (item.selectedPricing?.sizeLabel || '')
        );
        if (!found) {
          return {
            ok: false,
            error: `Selected pack is no longer available for ${product.name}`,
            status: 400,
          };
        }
        matchedPricing = {
          quantity: Number(found.quantity),
          unit: found.unit,
          price: Number(found.price),
          ...(found.sizeLabel ? { sizeLabel: found.sizeLabel } : {}),
        };
      } else {
        return { ok: false, error: 'Choose a pack before checkout', status: 400 };
      }
    } else if (typeof product.price === 'number' && product.price > 0) {
      matchedPricing = {
        quantity: 1,
        unit: 'piece',
        price: Number(product.price),
      };
    }

    if (!matchedPricing || !validPrice(matchedPricing.price) || !validGst(product.gstPercentage ?? 18)) {
      return { ok: false, error: `No valid pricing found for ${product.name}`, status: 400 };
    }

    if (item.selectedPricing && item.selectedPricing.price !== matchedPricing.price) {
      return { ok: false, error: 'Price changed. Refresh your cart and review before ordering.', status: 409 };
    }
    const line = priceLine(matchedPricing.price, quantity, product.gstPercentage ?? 18);
    if (!Number.isSafeInteger(line.paise)) return { ok: false, error: 'Invalid pack total', status: 400 };
    productTax += line.gst;
    subtotalPaise += line.paise;

    orderItems.push({
      productId: product._id,
      productName: product.name,
      productImage: product.image || '',
      quantity,
      selectedPricing: matchedPricing,
      itemTotal: line.paise / 100,
    });
  }

  const totals = checkoutTotals(subtotalPaise / 100, productTax);
  if (!Number.isSafeInteger(totals.amountInPaise) || totals.amountInPaise < 100) {
    return { ok: false, error: 'Invalid order total', status: 400 };
  }
  return { ok: true, quote: { orderItems, ...totals } };
}

export function generateOrderId(): string {
  return `ORD-${new Date().getFullYear()}-${randomUUID().slice(0, 13).toUpperCase()}`;
}
