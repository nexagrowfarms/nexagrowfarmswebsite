'use client';

import { useCart } from "../context/CartContext";
import { formatPricingDisplayLabel } from "@/lib/pricingDisplay";

export default function CartPage() {
  const { cart, removeFromCart, updateQuantity, error } = useCart();

  if (cart.length === 0) {
    return <p className="p-4">Your cart is empty.</p>;
  }

  return (
    <div className="p-4">
      <h2 className="text-2xl font-bold mb-4">Your Cart</h2>
      {error && <p role="alert">{error}</p>}
      {cart.map((item) => (
        <div key={item.lineId} className="mb-3 p-3 border rounded shadow">
          <h3 className="text-lg font-semibold">{item.product.name}</h3>
          {item.product.pricing?.length ? (
            <select aria-label="Pack" value={item.product.pricing.findIndex(p =>
              p.quantity === item.selectedPricing?.quantity && p.unit === item.selectedPricing.unit &&
              p.sizeLabel === item.selectedPricing.sizeLabel)}
              onChange={e => updateQuantity(item.product._id, item.quantity, item.lineId,
                item.product.pricing?.[Number(e.target.value)])}>
              {item.product.pricing.map((pack, index) =>
                <option key={index} value={index}>{formatPricingDisplayLabel(pack, item.product.name)} · ₹{pack.price}</option>)}
            </select>
          ) : null}
          <div>
            <button disabled={item.quantity <= 1} onClick={() => updateQuantity(item.product._id, item.quantity - 1, item.lineId)}>−</button>
            <span className="px-3">Quantity {item.quantity}</span>
            <button disabled={item.quantity >= 100} onClick={() => updateQuantity(item.product._id, item.quantity + 1, item.lineId)}>+</button>
          </div>
          <button
            className="mt-2 bg-red-500 text-white px-2 py-1 rounded"
            onClick={() => item.product._id && removeFromCart(item.product._id, item.lineId)}
          >
            Remove
          </button>
        </div>
      ))}
    </div>
  );
}
