'use client';

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useCart } from '@/app/context/CartContext';
import { cartTotals } from '@/lib/checkoutTotals';
import { track } from '@/lib/analytics';
import CheckoutForm from '@/components/CheckOutForm';
import RazorpayPayment from '@/components/organisms/RazorpayPayment';

// Import shared types to ensure consistency
export interface ShippingAddress {
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string; // Optional to match CheckoutForm
  city: string;
  state: string;
  pincode: string;
  landmark?: string; // Optional to match CheckoutForm
}

interface UPIPaymentData {
  userEmail: string;
  shippingAddress: ShippingAddress;
  totals: {
    subtotal: number;
    shippingCost: number;
    tax: number;
    totalAmount: number;
  };
}

interface CheckoutPageProps {
  /** When true, rendered inside slide-in drawer (no full page layout) */
  embedded?: boolean;
  /** Called when drawer should close (e.g. after success or user cancel) */
  onCloseDrawer?: () => void;
  /** Called whenever the checkout step changes */
  onStepChange?: (step: 'form' | 'upi') => void;
}

export default function CheckoutPage({ embedded, onCloseDrawer, onStepChange }: CheckoutPageProps = {}) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [step, setStep] = useState<'form' | 'upi'>('form');
  
  const [razorpayPaymentData, setRazorpayPaymentData] = useState<UPIPaymentData | null>(null);
  
  const { cart: cartItems, loading: isLoading, error } = useCart();
  const totals = cartTotals(cartItems);
  useEffect(() => {
    if (cartItems.length && !isLoading && !error) track('begin_checkout', {
      currency: 'INR', value: totals.subtotal,
      items: cartItems.map(row => ({ item_id: row.product._id, quantity: row.quantity, price: row.product.price })),
    });
  }, [cartItems, isLoading, error, totals.subtotal]);

  // Notify parent only when step changes (e.g. to resize drawer)
  useEffect(() => {
    onStepChange?.(step);
  }, [step, onStepChange]);

  // Redirect if not authenticated
  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/login?callbackUrl=%2Fcheckout');
    }
  }, [status, router]);

  const handleBackToCart = () => {
    if (embedded) {
      onCloseDrawer?.();
    } else {
      router.push('/cart');
    }
  };

  // Handle payment method selection from CheckoutForm
  // This signature must match exactly what CheckoutForm expects
  const handlePaymentMethodSelect = (method: 'razorpay' | 'cod', data?: UPIPaymentData | undefined) => {
    console.log('💳 Payment method selected:', method);
    
    if (method === 'razorpay') {
      if (!data || !data.userEmail || !data.shippingAddress || !data.totals) {
        alert('Missing required information for payment. Please try again.');
        return;
      }
      setRazorpayPaymentData(data);
      setStep('upi');
    } else if (method === 'cod') {
      // COD is handled within the CheckoutForm component
      console.log('💰 COD payment selected - handled in CheckoutForm');
    }
  };

  const handleBackToForm = () => {
    console.log('⬅️ Going back to form from UPI');
    setStep('form');
  };

  const handlePaymentSuccess = () => {
    console.log('🎉 Payment successful, redirecting to orders');
    onCloseDrawer?.();
    window.location.assign('/my-orders');
  };

  if (status === 'loading' || isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 mx-auto mb-4" style={{ borderColor: 'var(--leaf-500)' }}></div>
          <p className="text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return null; // Will redirect
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-red-600 mb-4">Error loading cart</h2>
          <button
            onClick={() => router.push('/cart')}
            className="bg-blue-600 text-white px-6 py-2 rounded-lg hover:bg-blue-700"
          >
            Go to Cart
          </button>
        </div>
      </div>
    );
  }

  if (step === 'upi') {
    if (!razorpayPaymentData || !razorpayPaymentData.userEmail || !razorpayPaymentData.shippingAddress || cartItems.length === 0) {
      setStep('form');
      alert('Session data lost. Please complete the checkout form again.');
      return null;
    }
  }

  if (cartItems.length === 0) {
    return (
      <div className={embedded ? 'p-8 text-center' : 'min-h-screen flex items-center justify-center bg-gray-50 p-4'}>
        <div className="bg-white rounded-lg shadow-md p-8 text-center max-w-md mx-auto">
          <h2 className="text-2xl font-semibold text-gray-700 mb-3">Your cart is empty</h2>
          <p className="text-gray-500 mb-6">Add some items to your cart to proceed with checkout.</p>
          <button
            type="button"
            onClick={() => {
              onCloseDrawer?.();
              router.push('/collections/moringa');
            }}
            className="text-white px-6 py-3 rounded-lg font-medium transition-colors"
            style={{ backgroundColor: 'var(--leaf-600)' }}
          >
            Continue Shopping
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? 'min-h-0 bg-gray-50' : 'min-h-screen bg-gray-50'}>
      <div className="@container container mx-auto px-4 py-6">
        {!embedded && <h1 className="text-3xl font-bold text-gray-800 mb-8">Checkout</h1>}
        
        {step === 'form' && (
          <CheckoutForm
            cartItems={cartItems}
            totals={totals}
            userEmail={session?.user?.email || ''}
            userName={session?.user?.name || ''}
            onBack={handleBackToCart}
            onPaymentMethodSelect={handlePaymentMethodSelect}
          />
        )}
        
        {step === 'upi' && razorpayPaymentData && (
          <RazorpayPayment
            cartItems={cartItems}
            totals={razorpayPaymentData.totals}
            userEmail={razorpayPaymentData.userEmail}
            shippingAddress={{
              fullName: razorpayPaymentData.shippingAddress.fullName,
              phone: razorpayPaymentData.shippingAddress.phone,
              addressLine1: razorpayPaymentData.shippingAddress.addressLine1,
              addressLine2: razorpayPaymentData.shippingAddress.addressLine2 || '',
              city: razorpayPaymentData.shippingAddress.city,
              state: razorpayPaymentData.shippingAddress.state,
              pincode: razorpayPaymentData.shippingAddress.pincode,
              landmark: razorpayPaymentData.shippingAddress.landmark || '',
            }}
            onBack={handleBackToForm}
            onPaymentSuccess={handlePaymentSuccess}
          />
        )}
      </div>
    </div>
  );
}