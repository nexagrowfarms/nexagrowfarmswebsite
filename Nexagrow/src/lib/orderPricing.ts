import mongoose from 'mongoose';
import { Product } from '@/models/Product';
import { Cart } from '@/models/Cart';
import { Order } from '@/models/Order';

export interface RequestedCartItem {
  productId?: string;
  product?: { _id?: string };
  quantity: number;
  selectedPricing?: {
    quantity: number;
    unit: string;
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
  userId: string,
  requestedItems?: RequestedCartItem[]
): Promise<{ ok: true; quote: ServerQuote } | { ok: false; error: string; status: number }> {
  let rawItems: RequestedCartItem[] = Array.isArray(requestedItems) ? requestedItems : [];

  if (rawItems.length === 0) {
    const cart = await Cart.findOne({ userId }).lean<{
      items?: Array<{
        productId: mongoose.Types.ObjectId;
        quantity: number;
        selectedPricing?: { quantity: number; unit: string; sizeLabel?: string };
      }>;
    }>();
    if (!cart?.items?.length) {
      return { ok: false, error: 'Cart is empty', status: 400 };
    }
    rawItems = cart.items.map((item) => ({
      productId: String(item.productId),
      quantity: item.quantity,
      selectedPricing: item.selectedPricing,
    }));
  }

  const orderItems: ServerOrderItem[] = [];
  let subtotal = 0;
  let productTax = 0;

  for (const item of rawItems) {
    const rawId = item.productId || item.product?._id;
    if (!rawId || !mongoose.Types.ObjectId.isValid(String(rawId))) {
      return { ok: false, error: 'Invalid or unavailable product in cart', status: 400 };
    }

    const quantity = Number(item.quantity);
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
            (!item.selectedPricing?.sizeLabel ||
              (p.sizeLabel || '') === item.selectedPricing.sizeLabel)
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
        const first = product.pricing[0];
        matchedPricing = {
          quantity: Number(first.quantity),
          unit: first.unit,
          price: Number(first.price),
          ...(first.sizeLabel ? { sizeLabel: first.sizeLabel } : {}),
        };
      }
    } else if (typeof product.price === 'number' && product.price > 0) {
      matchedPricing = {
        quantity: 1,
        unit: 'piece',
        price: Number(product.price),
      };
    }

    if (!matchedPricing || matchedPricing.price <= 0) {
      return { ok: false, error: `No valid pricing found for ${product.name}`, status: 400 };
    }

    const itemTotal = matchedPricing.price * quantity;
    const gstRate = (typeof product.gstPercentage === 'number' ? product.gstPercentage : 18) / 100;
    productTax += Math.round(itemTotal * gstRate);
    subtotal += itemTotal;

    orderItems.push({
      productId: product._id,
      productName: product.name,
      productImage: product.image || '',
      quantity,
      selectedPricing: matchedPricing,
      itemTotal,
    });
  }

  const shippingCost = subtotal >= 1000 ? 0 : 59;
  const deliveryGst = Math.round(shippingCost * 0.18);
  const tax = productTax + deliveryGst;
  const totalAmount = subtotal + shippingCost + tax;
  const amountInPaise = Math.round(totalAmount * 100);

  if (amountInPaise < 100) {
    return { ok: false, error: 'Minimum order amount is ₹1.00', status: 400 };
  }

  return {
    ok: true,
    quote: {
      orderItems,
      subtotal,
      shippingCost,
      productTax,
      deliveryGst,
      tax,
      totalAmount,
      amountInPaise,
    },
  };
}

/** Generate a unique human-readable order ID. */
export async function generateOrderId(): Promise<string> {
  const year = new Date().getFullYear();
  const count = await Order.countDocuments();
  const candidate = `ORD-${year}-${String(count + 1).padStart(4, '0')}`;
  const exists = await Order.exists({ orderId: candidate });
  if (!exists) return candidate;
  return `ORD-${year}-${Date.now().toString(36).toUpperCase()}`;
}
