'use client';

import { useSession, signOut } from 'next-auth/react';
import { useEffect, useRef, useState } from 'react';
import { Heart, Menu, Search, ShoppingBag, Truck, UserRound, X } from 'lucide-react';
import { useCart } from '@/app/context/CartContext';
import { useWishlist } from '@/app/context/WishlistContext';
import Link from 'next/link';
import ProductLink from '@/components/ProductLink';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { isStaff } from '@/lib/roles';
import { BRAND } from '@/lib/brand';
import { displayName, type ShopItem } from '@/lib/productDetails';
import { FREE_SHIPPING } from '@/lib/checkoutTotals';

const CartDrawer = dynamic(() => import('./CartDrawer'));
const CheckoutDrawer = dynamic(() => import('./CheckoutDrawer'));
const links = [['/', 'Home'], ['/collections/moringa', 'Shop'], ['/AboutUs', 'Our farm'], ['/blog', 'Journal'], ['/contact', 'Contact']];
type Panel = 'menu' | 'account' | 'search' | 'cart' | 'checkout' | null;

export default function Navbar() {
  const [panel, setPanel] = useState<Panel>(null);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<ShopItem[] | null>(null);
  const { cart, loading, error } = useCart();
  const { wishlistCount } = useWishlist();
  const { data: session } = useSession();
  const path = usePathname();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const count = cart.reduce((n, item) => n + item.quantity, 0);
  const close = () => setPanel(null);

  useEffect(() => {
    if (panel === 'search' || panel === 'menu' || panel === 'account') dialog.current?.showModal();
    else dialog.current?.close();
    if (panel === 'search' && !items) {
      const ctrl = new AbortController();
      fetch('/api/product', { signal: ctrl.signal }).then(res => res.json())
        .then(data => setItems(Array.isArray(data) ? data : []))
        .catch(() => { if (!ctrl.signal.aborted) setItems([]); });
      return () => ctrl.abort();
    }
  }, [panel, items]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && panel !== 'checkout') close(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [panel]);

  const results = items?.filter(p => displayName(p.name).toLowerCase().includes(query.trim().toLowerCase()));
  const navigation = links.map(([href, title]) =>
    <Link key={href} onClick={close} href={href} aria-current={path === href ? 'page' : undefined}>{title}</Link>);
  return <>
    <Link href="/shipping-policy" className="ng-strip"><Truck size={16} strokeWidth={1.6}/>Free shipping on orders of ₹{FREE_SHIPPING.toLocaleString('en-IN')} or more</Link>
    <header className="ng-nav">
      <div className="ng-wrap">
        <div className="ng-mobile">
          <button aria-label="Open menu" onClick={() => setPanel('menu')}><Menu/></button>
          <button aria-label="Search products" onClick={() => setPanel('search')}><Search/></button>
        </div>
        <Link href="/" className="ng-brand"><Image src={BRAND.navbarLogo} alt="" width={48} height={48} priority/>
          <span>NEXA GROW<small>FARMS</small></span></Link>
        <nav aria-label="Main">{navigation}</nav>
        <div className="ng-actions">
          <button className="ng-desktop" aria-label="Search products" onClick={() => setPanel('search')}><Search/></button>
          <button className="ng-desktop" aria-label="Account" onClick={() => session ? setPanel('account') : router.push('/login')}><UserRound/></button>
          <Link href="/wishlist" aria-label="Wishlist"><Heart/>{wishlistCount > 0 && <sup>{wishlistCount}</sup>}</Link>
          <button aria-label={`Shopping cart, ${count} items`} onClick={() => setPanel('cart')}><ShoppingBag/>{count > 0 && <sup>{count}</sup>}</button>
        </div>
      </div>
    </header>
    <dialog ref={dialog} className="ng-dialog" aria-label={panel || 'Navigation'} onCancel={close}
      onClick={event => { if (event.target === dialog.current) close(); }}>
      <div className="p-7">
        <button className="float-right" aria-label="Close panel" onClick={close}><X/></button>
        {panel === 'search' ? <>
          <h2 className="text-2xl mb-6">Find your moringa</h2>
          <input autoFocus type="search" placeholder="Search products" aria-label="Search products" className="w-full border p-3 rounded-lg mb-3"
            value={query} onChange={event => setQuery(event.target.value)}/>
          {results?.map(p => <ProductLink key={p._id} href={'/products/' + p._id} onClick={close} className="flex items-center gap-4 py-3 border-b border-black/10">
            <Image src={p.image} alt="" width={48} height={52} className="object-contain h-14"/>{displayName(p.name)}</ProductLink>)}
          {!items ? 'Loading products…' : !results?.length && 'No matching products.'}
        </> : <nav className="grid gap-5 text-lg">
          {panel === 'menu' && navigation}
          {session ? <>
            {(session.user.needsMfa || isStaff(session.user.role)) && <Link href="/admin/staff" onClick={close}>Staff dashboard</Link>}
            <Link href="/account" onClick={close}>My account</Link><Link href="/my-orders" onClick={close}>My orders</Link>
            <button className="text-left" onClick={() => signOut({ callbackUrl: '/' })}>Sign out</button>
          </> : <Link href="/login" onClick={close}>Sign in</Link>}
        </nav>}
      </div>
    </dialog>
    {panel === 'cart' && <CartDrawer isOpen onClose={close} onCheckoutRequested={() => {
      if (loading || error) return router.push('/cart');
      if (!session) return router.push('/login?callbackUrl=%2Fcheckout');
      setPanel('checkout');
    }}/>}
    {panel === 'checkout' && session && <CheckoutDrawer isOpen onClose={close}/>}
  </>;
}
