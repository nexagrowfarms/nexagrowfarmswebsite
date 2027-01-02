import Link from 'next/link';
import Image from 'next/image';
import { BRAND } from '@/lib/brand';

export default function Footer() {
  return <footer className="ng-footer">
    <div className="ng-wrap">
      <div className="ng-footer-grid">
        <div>
          <Link href="/" className="ng-brand"><Image src={BRAND.logo} alt="" width={48} height={48}/><span>NEXA GROW<small>FARMS</small></span></Link>
          <p className="mt-5 max-w-72">{BRAND.address}</p>
        </div>
        <div><h2>Explore</h2><Link href="/collections/moringa">Shop moringa</Link><Link href="/AboutUs">Our farm</Link><Link href="/gallery">Gallery</Link><Link href="/blog">Journal</Link><Link href="/contact">Contact us</Link></div>
        <div><h2>Customer care</h2><Link href="/shipping-policy">Shipping</Link><Link href="/refund-policy">Returns & refunds</Link><Link href="/privacy-policy">Privacy policy</Link><Link href="/terms">Terms & conditions</Link></div>
        <div><h2>Get in touch</h2><a href={'mailto:' + BRAND.email}>{BRAND.email}</a><a href={'tel:+91' + BRAND.phone}>+91 {BRAND.phone}</a><a href={BRAND.whatsapp}>Chat on WhatsApp ↗</a><a href={BRAND.instagram} target="_blank" rel="noopener noreferrer">Instagram ↗</a></div>
      </div>
      <div className="ng-legal"><span>© {new Date().getFullYear()} {BRAND.legalName}</span><span>CIN {BRAND.cin}</span></div>
    </div>
  </footer>;
}
