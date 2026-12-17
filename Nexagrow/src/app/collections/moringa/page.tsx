import Navbar from '@/components/Navbar';
import { ProductGrid } from '@/components/Store';
import { catalogue } from '@/lib/catalogue';
import { pageMeta } from '@/lib/seo';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta('Shop Moringa Powder & Capsules', 'Compare pack sizes and prices for moringa from Kanewra, Uttar Pradesh. Order directly from Nexa Grow Farms.', '/collections/moringa');

export default async function Collection() {
  const items = await catalogue();
  return <><Navbar/><main className="ng"><section className="ng-wrap ng-section">
    <div className="ng-kicker">From Kanewra, Prayagraj</div>
    <h1 className="ng-title">Shop moringa</h1>
    <ProductGrid items={items}/>
  </section></main></>;
}
