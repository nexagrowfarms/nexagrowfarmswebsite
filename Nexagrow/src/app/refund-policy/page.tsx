import { pageMeta } from '@/lib/seo';
export const metadata = pageMeta('Returns and Refunds', 'Check return eligibility and how to contact the farm about a damaged order or refund.', '/refund-policy');
import Navbar from '@/components/Navbar';
import Link from 'next/link';
import { BRAND } from '@/lib/brand';

export default function RefundPolicyPage() {
  return (
    <div className="min-h-screen" style={{ background: 'linear-gradient(to bottom, var(--leaf-50), var(--cream))' }}>
      <Navbar />
      <div className="max-w-3xl mx-auto px-4 pt-10 pb-16">
        <h1 className="text-3xl font-bold mb-6" style={{ color: 'var(--leaf-800)' }}>Refund Policy</h1>
        <p className="text-gray-600 mb-6">
          {BRAND.name} aims to ensure your satisfaction. If you are not satisfied with your purchase, please contact us.
        </p>
        <p className="text-gray-600 mb-6">
          Refunds are processed within 7-10 business days. Products must be in original condition for eligible returns.
          For a damaged or incorrect delivery, keep the packaging and contact us with the order number and a description of the issue. Ask us to confirm eligibility, applicable deadlines and return instructions before sending anything back.
        </p>
        <p className="text-gray-600 mb-6">
          For Razorpay orders, we deduct 3% of the original payment for payment processing charges.
          You can request up to 97% of the amount paid, less any refunds already processed.
          We apply the deduction once per payment. You can review the breakdown in My Orders.
          Contact support if you believe you are entitled to a full refund.
        </p>
        <Link href="/contact" className="inline-block font-medium" style={{ color: 'var(--leaf-600)' }}>
          Contact support →
        </Link>
      </div>
    </div>
  );
}
