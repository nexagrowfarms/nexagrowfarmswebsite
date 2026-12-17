import Navbar from '@/components/Navbar';
import { ProductGrid } from '@/components/Store';
import { catalogue } from '@/lib/catalogue';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Wishlist', robots: { index: false } };
export default async function Wishlist() {
  return <><Navbar/><main className="ng"><section className="ng-wrap ng-section">
    <h1 className="ng-title">Your wishlist</h1>
    <ProductGrid items={await catalogue()} savedOnly/>
  </section></main></>;
}
