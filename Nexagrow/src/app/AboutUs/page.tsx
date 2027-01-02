import Image from 'next/image';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Our Farm in Prayagraj, UP', 'Meet the five farmers behind Nexa Grow Farms and follow moringa from our trees to the finished pack in Prayagraj.', '/AboutUs', '/tree5.webp');

export default function Farm() {
  return <><Navbar/><main className="ng">
    <section className="ng-farm">
      <Image src="/farm22.webp" alt="Moringa trees growing in rows" priority width={960} height={950}/>
      <div><div className="ng-kicker">Prayagraj, UP</div>
        <h1 className="ng-title">The farmers behind Nexa Grow</h1>
        <p>Five of us grew moringa in Kanewra long before we put our name on a pack. We started Nexa Grow in 2026 so we could decide what happened to the leaves after harvest, too.</p>
        <p>We formed a Farmer Producer Company. As farmer-directors, we own the business and manage the crop, processing and sales together.</p>
        <Link href="/blog/our-story" className="ng-link">Read our founding story ↗</Link>
      </div>
    </section>
    <section className="ng-wrap ng-section">
      <div className="ng-kicker">From field to pack</div><h2 className="ng-title">A short journey</h2>
      <div className="ng-posts">
        {[
          ['/photos/sunlit-moringa.webp','Growing','We tend our moringa trees on Khasra No. 355 in Kanewra, in the Prayagraj district.'],
          ['/tree5.webp','Harvesting','We pick the leaves by hand, then spread them on raised platforms to dry in the shade.'],
          ['/photos/leaf-to-powder.webp','Processing','We mill the dried leaves and pack our products in the village. Our team handles questions about the harvest and your order directly.'],
        ].map(([src,title,text]) => <article key={src}>
          <Image src={src} width={560} height={450} alt=""/><h3 className="mt-5 mb-3">{title}</h3><p>{text}</p></article>)}
      </div>
      <Link className="ng-link mt-8" href="/gallery">Explore the farm gallery ↗</Link>
      <div className="ng-info" id="quality">
        <div><div className="ng-kicker mb-3">Quality and sourcing</div><h2>What’s in your pack?</h2>
          <p>Each product page lists available pack sizes and label information. Check the batch code and printed dates on your own pack.</p></div>
        <div><p>For a current label or an available batch report, send us the product name, size and batch code. Our team can help you match the document to your pack.</p>
          <Link href="/contact" className="ng-link mt-4">Ask the farm team ↗</Link></div>
      </div>
    </section>
  </main></>;
}
