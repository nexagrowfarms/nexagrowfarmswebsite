import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import { Purchase } from '@/components/Store';
import Reviews from '@/components/Reviews';
import { catalogue } from '@/lib/catalogue';
import { detailLabels, displayName, overview, type ProductDetails } from '@/lib/productDetails';
import { BRAND } from '@/lib/brand';
import { pageMeta, structured } from '@/lib/seo';
import { formatPricingDisplayLabel } from '@/lib/pricingDisplay';
import { priceLine } from '@/lib/checkoutTotals';

type Props = { params: Promise<{ id: string }> };
export const dynamic = 'force-dynamic';

async function findProduct({ params }: Props) {
  const { id } = await params;
  const products = await catalogue();
  const product = products.find(p => p._id === id);
  if (!product) {
    if (id.startsWith('seed-product-') || products.some(p => p.isUnavailable)) redirect('/collections/moringa');
    notFound();
  }
  return product;
}

export async function generateMetadata(props: Props) {
  const item = await findProduct(props);
  return { ...pageMeta(displayName(item.name), overview(item).slice(0,160), '/products/' + item._id, item.image),
    ...(item.isUnavailable ? { robots: { index: false } } : {}) };
}

export default async function ProductPage(props: Props) {
  const item = await findProduct(props);
  const name = displayName(item.name);
  const info = item.details || {};
  const url = BRAND.url + '/products/' + item._id;
  return <><Navbar/><main className="ng">
    {!item.isUnavailable && <script type="application/ld+json" dangerouslySetInnerHTML={structured({
      '@context': 'https://schema.org', '@type': 'Product', name, url,
      image: new URL(item.image, BRAND.url).toString(), description: overview(item),
      brand: { '@type': 'Brand', name: BRAND.name },
      offers: item.pricing.map(p => ({ '@type': 'Offer', url, priceCurrency: 'INR',
        name: formatPricingDisplayLabel(p, name), price: p.price + priceLine(p.price, 1, item.gstPercentage).gst })),
    })}/>}
    <div className="ng-wrap ng-section">
      <Link className="ng-link mb-8" href="/collections/moringa">← All moringa</Link>
      <Purchase item={item} detail/>
      <div className="ng-info">
        <div><h2>Product details</h2>
          {(Object.keys(detailLabels) as (keyof ProductDetails)[]).map(key =>
            key !== 'overview' && key !== 'labelImage' && key !== 'report' && info[key] ?
              <details key={key}><summary>{detailLabels[key]}</summary><p className="whitespace-pre-line">{info[key]}</p></details> : null)}
          <details open><summary>Label and batch information</summary>
            <p>Refer to your pack for ingredients, directions, precautions and batch dates. For a label or available test records, <Link href="/contact" className="underline">contact the farm</Link> with the product name and pack size. Include the batch number if you have one.</p>
            {info.report && <a className="ng-link" href={info.report} rel="noopener noreferrer" target="_blank">View test report ↗</a>}
          </details>
          <details><summary>Where is it grown?</summary><p>Our moringa grows in Kanewra, Prayagraj, Uttar Pradesh. <Link className="underline" href="/AboutUs">Visit our farm story.</Link></p></details>
        </div>
        {!item.isUnavailable && <Reviews productId={item._id}/>}
      </div>
    </div>
  </main></>;
}
