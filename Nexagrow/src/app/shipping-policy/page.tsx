import Link from 'next/link';
import Navbar from '@/components/Navbar';
import { FREE_SHIPPING, DELIVERY_FEE, priceLine } from '@/lib/checkoutTotals';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Shipping Policy', 'See delivery charges, the free shipping threshold, GST and how to check delivery to your PIN code.', '/shipping-policy');

export default function Shipping() {
  return <><Navbar/><main className="ng"><section className="ng-wrap ng-section max-w-3xl">
    <h1 className="ng-title">Shipping policy</h1>
    <div className="space-y-5 leading-8">
      <p>Shipping is free when the product subtotal before GST reaches ₹{FREE_SHIPPING.toLocaleString('en-IN')}. Below that, delivery costs ₹{DELIVERY_FEE} plus ₹{priceLine(DELIVERY_FEE, 1, 18).gst} GST.</p>
      <p>Product prices are shown before GST. Your cart shows the delivery charge, combined GST and total before payment.</p>
      <p>To check delivery availability and timing before you order, <Link className="underline" href="/contact">send us your PIN code</Link>. For an existing delivery, include your order number.</p>
      <Link className="ng-link" href="/refund-policy">Returns and refunds</Link>
    </div>
  </section></main></>;
}
