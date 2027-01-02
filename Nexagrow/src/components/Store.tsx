'use client';

import Link from 'next/link';
import ProductLink from '@/components/ProductLink';
import Image from 'next/image';
import { Heart, ShoppingBag, Minus, Plus, Truck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useCart } from '@/app/context/CartContext';
import { useWishlist } from '@/app/context/WishlistContext';
import { formatPricingDisplayLabel as packLabel } from '@/lib/pricingDisplay';
import { displayName, overview, packKey, type ShopItem } from '@/lib/productDetails';
import { FREE_SHIPPING, DELIVERY_FEE, priceLine } from '@/lib/checkoutTotals';
import { productPhotos } from '@/lib/productGallery';
import { track } from '@/lib/analytics';

export function ProductGrid({ items, savedOnly = false }: { items: ShopItem[]; savedOnly?: boolean }) {
  const { wishlistIds } = useWishlist();
  const products = items.filter(item => !savedOnly || wishlistIds.includes(item._id));
  if (!products.length) return <div className="py-10">
    {savedOnly ? 'Your wishlist is empty. ' : 'No products are available right now. '}
    <Link className="ng-link" href={savedOnly ? '/collections/moringa' : '/contact'}>{savedOnly ? 'Browse products' : 'Contact us'}</Link>
  </div>;
  return <div className="ng-products">{products.map(item => <Purchase key={item._id} item={item}/>)}</div>;
}

export function Purchase({ item, detail = false }: { item: ShopItem; detail?: boolean }) {
  const { isInWishlist, toggleWishlist } = useWishlist();
  const { addToCart, loading } = useCart();
  const { data: session } = useSession();
  const [quantity, setQuantity] = useState(1);
  const [choice, setChoice] = useState(0);
  const [photo, setPhoto] = useState(0);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const name = displayName(item.name);
  const href = '/products/' + item._id;
  const pack = item.pricing[choice] || item.pricing[0];
  const images = detail ? productPhotos(item) : [{ src: item.image, alt: name }];
  const selected = images[photo] ?? images[0];
  const saved = isInWishlist(item._id);

  useEffect(() => {
    try {
      const key = sessionStorage.getItem('pack-' + item._id);
      const index = item.pricing.findIndex(p => packKey(p) === key);
      setChoice(Math.max(index, 0));
    } catch { /* Pack selection still works without storage. */ }
  }, [item]);
  useEffect(() => {
    if (detail && !item.isUnavailable) track('view_item', { items: [{ item_id: item._id, item_name: name }] });
  }, [item, name, detail]);

  const change = (index: number) => {
    setChoice(index);
    try { sessionStorage.setItem('pack-' + item._id, packKey(item.pricing[index])); } catch {}
  };
  const buy = async (checkout: boolean) => {
    if (!pack || item.isUnavailable || busy) return;
    setBusy(true);
    try {
      await addToCart(item._id, quantity, pack, item);
      track('add_to_cart', { currency: 'INR', value: pack.price * quantity, items: [
        { item_id: item._id, item_name: name, item_variant: packLabel(pack, name), quantity, price: pack.price },
      ] });
      if (checkout) router.push(session ? '/checkout' : '/login?callbackUrl=%2Fcheckout');
      else toast.success(name + ' added to cart', { action: { label: 'View cart', onClick: () => router.push('/cart') } });
    } catch { toast.error('Could not add this pack. Check your connection or cart quantity.'); }
    finally { setBusy(false); }
  };

  const productImage = <Image src={selected.src || '/nexa-grow-logo.png'} alt={selected.alt}
    width={640} height={760} priority={detail} sizes="(max-width: 760px) 82vw, 38vw" />;
  return <article className={detail ? 'ng-detail' : 'ng-card'}>
    <div className="ng-visual">
      {detail ? <a href={selected.src} target="_blank" rel="noopener noreferrer" aria-label="Open full-size product image">{productImage}</a> :
        <ProductLink href={href}>{productImage}</ProductLink>}
      {!item.isUnavailable && <button className="ng-save" aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'} aria-pressed={saved}
        onClick={() => toggleWishlist(item._id)}><Heart size={20} fill={saved ? 'currentColor' : 'none'}/></button>}
      {detail && images.length > 1 && <div className="ng-photos" role="group" aria-label="Product photos">
        {images.map(({ src, alt }, i) => (
          <button key={src} type="button" aria-label={alt} aria-pressed={selected === images[i]} onClick={() => setPhoto(i)}>
            <Image src={src || '/nexa-grow-logo.png'} alt="" width={52} height={52}/>
          </button>
        ))}
      </div>}
    </div>
    <div className="ng-buy">
      {detail ? <><div className="ng-kicker">Nexa Grow Farms</div><h1>{name}</h1><p>{overview(item)}</p></> :
        <h3><ProductLink href={href}>{name}</ProductLink></h3>}
      {item.isUnavailable || !pack ? <p>Currently unavailable. <Link className="underline" href="/contact">Enquire with us</Link></p> : <>
        <div className="ng-price">₹{pack.price.toLocaleString('en-IN')} <small>+ ₹{priceLine(pack.price, 1, item.gstPercentage).gst} GST per pack</small></div>
        {detail ? <fieldset><legend className="font-bold mb-2">Choose a pack</legend>
          <div className="flex flex-wrap gap-2">{item.pricing.map((p,i) =>
            <button key={i} aria-pressed={choice === i} className="ng-pack" onClick={() => change(i)}>{packLabel(p, name)} · ₹{p.price}</button>)}</div>
        </fieldset> :
          <select aria-label={'Pack for ' + name} value={choice} onChange={e => change(Number(e.target.value))}>
            {item.pricing.map((p,i) => <option key={i} value={i}>{packLabel(p, name)}</option>)}</select>}
        <div className="ng-buttons">
          <div className="ng-counter">
            <button aria-label="Decrease quantity" disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}><Minus size={15}/></button>
            {quantity}
            <button aria-label="Increase quantity" disabled={quantity >= 100} onClick={() => setQuantity(quantity + 1)}><Plus size={15}/></button>
          </div>
          <button className="ng-button" disabled={busy || loading} onClick={() => buy(false)}><ShoppingBag size={17}/> Add to cart</button>
        </div>
        {detail && <>
          <button className="ng-button ng-outline w-full" disabled={busy || loading} onClick={() => buy(true)}>Buy now</button>
          <p className="text-sm">Buy now takes your entire cart to checkout. {!session && 'Sign in at checkout.'}</p>
          <div className="flex gap-3 text-sm"><Truck className="shrink-0" size={20}/><div>Free shipping from ₹{FREE_SHIPPING.toLocaleString('en-IN')}. Otherwise ₹{DELIVERY_FEE} + GST.<br/>
            <Link className="underline" href="/shipping-policy">Shipping details</Link> · <Link className="underline" href="/refund-policy">Returns & refunds</Link></div></div>
        </>}
      </>}
    </div>
  </article>;
}
