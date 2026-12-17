'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import axios from 'axios';
import { BRAND } from '@/lib/brand';
import { packKey } from '@/lib/productDetails';
import { formatPricingDisplayLabel } from '@/lib/pricingDisplay';
import type { IPricing as Pricing } from '@/models/Product';
import type { CartItem } from '@/hooks/useCart';
export type { CartItem } from '@/hooks/useCart';
export type Product = CartItem['product'];

interface CartContextType {
  cart: CartItem[];
  addToCart: (productId: string, quantity: number, selectedPricing?: Pricing, product?: Omit<Product, 'price'>) => Promise<void>;
  removeFromCart: (productId: string, lineId?: string) => Promise<void>;
  updateQuantity: (productId: string, quantity: number, lineId?: string, selectedPricing?: Pricing) => Promise<void>;
  loading: boolean;
  error: string | null;
}

const CartContext = createContext<CartContextType | null>(null);
const guestKey = BRAND.storageKeys.cart + '-guest-v1';

function guestLines(): CartItem[] {
  try {
    const lines = JSON.parse(sessionStorage.getItem(guestKey) || '[]');
    if (Array.isArray(lines)) return lines.filter(line => line?.product?._id && line.lineId && line.selectedPricing);
  } catch { /* A blocked storage provider must not prevent signed-in checkout. */ }
  return [];
}

function saveGuest(lines: CartItem[]) {
  if (lines.length) sessionStorage.setItem(guestKey, JSON.stringify(lines));
  else sessionStorage.removeItem(guestKey);
}

async function restoreCart(userId?: string): Promise<CartItem[]> {
  const guest = guestLines();
  if (!userId) return guest;
  for (const line of guest) {
    try {
      await axios.post('/api/cart', { productId: line.product._id, quantity: line.quantity,
        selectedPricing: line.selectedPricing, guestLineId: line.lineId });
    } catch (err) {
      if (!axios.isAxiosError(err) || ![400, 404].includes(err.response?.status || 0)) throw err;
      const { toast } = await import('sonner');
      toast.error(line.product.name + ' could not be transferred. Check availability and pack quantity.');
    }
    saveGuest(guestLines().filter(row => row.lineId !== line.lineId));
  }
  return (await axios.get('/api/cart')).data.items;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const userId = session?.user?.id;
  const [cart, setCart] = useState<CartItem[]>([]);
  const [owner, setOwner] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(true);
  const locked = useRef(false);
  const identity = userId || 'guest';

  useEffect(() => {
    if (status === 'loading') return;
    let active = true;
    setPending(true);
    setError(null);
    Promise.resolve().then(() => active ? restoreCart(userId) : []).then(items => {
      if (active) setCart(items);
    }).catch(() => {
      if (active) {
        setCart([]);
        setError('Unable to load your cart. Refresh to retry.');
      }
    }).finally(() => {
      if (active) { setOwner(userId || 'guest'); setPending(false); }
    });
    return () => { active = false; };
  }, [status, userId]);

  const loading = pending || owner !== identity || status === 'loading';
  async function modify(method: 'post' | 'put' | 'delete', productId: string, quantity: number,
    lineId?: string, selectedPricing?: Pricing, source?: Omit<Product, 'price'>) {
    if (loading || locked.current || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw Error('Cart busy or invalid quantity');
    locked.current = true;
    setPending(true);
    setError(null);
    try {
      if (userId) {
        await axios({ method, url: '/api/cart', data: { productId, quantity, lineId, selectedPricing } });
        setCart((await axios.get('/api/cart')).data.items);
        return;
      }
      const lines = guestLines();
      const index = lines.findIndex(row => row.lineId === lineId);
      if (method !== 'post' && index < 0) throw Error('Missing line');
      const original = index >= 0 ? lines.splice(index, 1)[0] : undefined;
      if (method !== 'delete') {
        if (!source && !original) source = (await axios.get('/api/product/' + productId)).data;
        const product = original?.product || source;
        const choice = selectedPricing || original?.selectedPricing;
        const pack = product?.pricing?.find(p => choice && packKey(p) === packKey(choice));
        if (!product || !pack || !/^[a-f0-9]{24}$/i.test(productId)) throw Error('Unavailable pack');
        const same = lines.find(row => row.product._id === productId && row.selectedPricing && packKey(row.selectedPricing) === packKey(pack));
        if (same) {
          if (same.quantity + quantity > 100) throw Error('Maximum quantity is 100');
          same.quantity += quantity;
        } else {
          lines.splice(index < 0 ? lines.length : index, 0, {
            lineId: original?.lineId || crypto.randomUUID(), quantity, selectedPricing: pack,
            product: { _id: productId, name: product.name, image: product.image, price: pack.price,
              pricing: product.pricing, gstPercentage: product.gstPercentage, size: formatPricingDisplayLabel(pack, product.name) },
          });
        }
      }
      saveGuest(lines);
      setCart(lines);
    } catch (err) {
      setError('Cart update failed. Check your pack and quantity, then try again.');
      throw err;
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return <CartContext.Provider value={{
    cart: owner === identity ? cart : [], loading, error,
    addToCart: (id, qty, pack, product) => modify('post', id, qty, undefined, pack, product),
    removeFromCart: (id, line) => modify('delete', id, 1, line),
    updateQuantity: (id, qty, line, pack) => modify('put', id, qty, line, pack),
  }}>{children}</CartContext.Provider>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw Error('Missing CartProvider');
  return value;
}
