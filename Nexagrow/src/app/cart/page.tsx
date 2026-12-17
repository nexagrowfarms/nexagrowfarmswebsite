'use client';

import Link from 'next/link';
import Navbar from '@/components/Navbar';
import { useCart } from '../context/CartContext';
import { formatPricingDisplayLabel } from '@/lib/pricingDisplay';
import { displayName, packKey } from '@/lib/productDetails';
import { cartTotals } from '@/lib/checkoutTotals';
import { useSession } from 'next-auth/react';

export default function CartPage() {
  const { cart, removeFromCart, updateQuantity, error, loading } = useCart();
  const { data } = useSession();
  const totals = cartTotals(cart);
  return <><Navbar/><main className="ng"><section className="ng-wrap ng-section max-w-3xl">
    <h1 className="ng-title">Your cart</h1>
    {error && <p role="alert">{error} <button className="underline" onClick={() => location.reload()}>Refresh</button></p>}
    {!cart.length && <p>{loading ? 'Loading cart…' : 'Your cart is empty.'}</p>}
    {cart.map(({ product, selectedPricing, lineId, quantity }) => {
      const change = (qty: number, index?: number) =>
        updateQuantity(product._id, qty, lineId, index === undefined ? undefined : product.pricing?.[index]).catch(() => {});
      return <div className="border-b border-black/15 py-6 flex flex-wrap gap-4 items-center justify-between" key={lineId}>
        <div><h2 className="text-xl mb-2">{displayName(product.name)}</h2>
          <select aria-label="Pack" disabled={loading} className="p-2 border rounded-lg max-w-full"
            value={product.pricing?.findIndex(p => selectedPricing && packKey(p) === packKey(selectedPricing))}
            onChange={event => change(quantity, Number(event.target.value))}>
            <option disabled value={-1}>Choose a current pack</option>
            {product.pricing?.map((p,i) => <option key={i} value={i}>{formatPricingDisplayLabel(p, product.name)} · ₹{p.price}</option>)}
          </select></div>
        <div className="ng-counter">
          <button aria-label="Decrease quantity" disabled={loading || quantity <= 1} onClick={() => change(quantity-1)}>−</button>
          {quantity}
          <button aria-label="Increase quantity" disabled={loading || quantity >= 100} onClick={() => change(quantity+1)}>+</button>
        </div>
        <button className="underline" disabled={loading} onClick={() => removeFromCart(product._id,lineId).catch(() => {})}>Remove</button>
      </div>;
    })}
    {cart.length > 0 && <div className="my-6 grid gap-3">
      <p>Subtotal ₹{totals.subtotal} · Shipping ₹{totals.shippingCost} · GST ₹{totals.tax}</p>
      <strong>Total ₹{totals.totalAmount}</strong>
      {!loading && !error && <Link className="ng-button" href={data ? '/checkout' : '/login?callbackUrl=%2Fcheckout'}>{data ? 'Checkout' : 'Sign in to checkout'}</Link>}
    </div>}
    <Link href="/collections/moringa" className="ng-link mt-6">Continue shopping</Link>
  </section></main></>;
}
