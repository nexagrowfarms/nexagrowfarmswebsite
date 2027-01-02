import { published } from '@/lib/published';
import Campaigns from '@/components/Campaigns';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpRight, Leaf, HandHeart, PackageCheck, Tractor } from 'lucide-react';
import Navbar from '@/components/Navbar';
import ChatBot from '@/components/organisms/ChatBot';
import { ProductGrid } from '@/components/Store';
import { catalogue } from '@/lib/catalogue';
import { blogPosts } from '@/lib/blogPosts';
import { BRAND } from '@/lib/brand';
import { structured } from '@/lib/seo';

export const dynamic = 'force-dynamic';
export const metadata = { alternates: { canonical: '/' } };

const features = [
  { icon: Tractor, title: 'Farmer-owned', sub: 'Five founding growers' },
  { icon: Leaf, title: 'Shade-dried', sub: 'Leaves dried in the village' },
  { icon: PackageCheck, title: 'Packed at source', sub: 'In Prayagraj, UP' },
  { icon: HandHeart, title: 'Direct to you', sub: 'Buy from the producer' },
];

export default async function Home() {
  const [items, slides] = await Promise.all([catalogue(), published('banner')]);
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={structured({
      '@context': 'https://schema.org', '@type': 'Organization', name: BRAND.name, legalName: BRAND.legalName,
      sameAs: [BRAND.instagram],
      url: BRAND.url, logo: BRAND.url + BRAND.logo, email: BRAND.email, telephone: '+91' + BRAND.phone, address: BRAND.address,
    })}/>
    <Navbar/>
    <main className="ng">
      <Campaigns slides={slides}/>
      <section className="ng-features" aria-label="Our process"><div className="ng-wrap">
        {features.map(({ icon: Icon, title, sub }) => <div key={title}><Icon size={33} strokeWidth={1.35}/><div><strong>{title}</strong><span>{sub}</span></div></div>)}
      </div></section>
      <section className="ng-wrap ng-section">
        <div className="ng-heading"><div><div className="ng-kicker">The collection</div><h2>Shop our moringa</h2></div>
          <Link className="ng-link" href="/collections/moringa">View all <ArrowUpRight size={17}/></Link></div>
        <ProductGrid items={items.slice(0,4)}/>
      </section>
      <section className="ng-farm">
        <Image src="/photos/sunlit-moringa.webp" alt="Sunlight on a mature moringa branch" width={900} height={840}/>
        <div><div className="ng-kicker">Our farm story</div><h2>Five farmers.<br/>One village.</h2>
          <p>We started Nexa Grow so the people tending the trees would also decide how the harvest is processed, packed and sold. Our farm and packing facility are in the same village.</p>
          <Link className="ng-link" href="/AboutUs">See how we grow <ArrowUpRight size={18}/></Link>
        </div>
      </section>
      <section className="ng-wrap ng-section">
        <div className="ng-heading"><div><div className="ng-kicker">Field notes</div><h2>From the journal</h2></div><Link className="ng-link" href="/blog">All stories <ArrowUpRight size={17}/></Link></div>
        <div className="ng-posts">{blogPosts.slice(0,3).map((post,i) => <Link key={post.slug} href={'/blog/' + post.slug}>
          <Image src={['/farm22.webp','/photos/powder-and-leaves.webp','/photos/moringa-flowers.webp'][i]} width={600} height={400} alt=""/>
          <span className="ng-kicker">{post.category} · {post.readTime} read</span><h3>{post.title}</h3>
        </Link>)}</div>
      </section>
    </main>
    <ChatBot/>
  </>;
}
