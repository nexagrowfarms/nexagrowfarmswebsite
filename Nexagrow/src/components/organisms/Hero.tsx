import Link from 'next/link';
import { ArrowRight, Sprout } from 'lucide-react';

export default function Hero({ alternate = false }: { alternate?: boolean }) {
  return <section className="ng-hero">
    <picture>
      <source media="(min-width: 760px)" srcSet="/new_herosection.webp"/>
      <img src="/new_mobile.webp" alt={alternate ? '' : 'Nexa Grow moringa powder pouch and a bowl of ground leaves'} fetchPriority="high"/>
    </picture>
    <picture className="ng-flat-lay" data-visible={alternate}>
      <source media="(min-width: 760px)" srcSet="/photos/flat-lay-wide.webp"/>
      <img src="/photos/flat-lay-mobile.webp" alt={alternate ? 'Moringa leaves and a wooden spoon beside a bowl of powder' : ''} fetchPriority="low"/>
    </picture>
    <div className="ng-wrap">
      <div className="ng-kicker"><Sprout size={19}/> Owned by farmers in Prayagraj</div>
      <h1>Moringa, straight<br/><em>from our farm.</em></h1>
      <p>Shop moringa powder and capsules directly from our five farmer-owners in Prayagraj, UP.</p>
      <div className="flex items-center gap-6 sm:gap-9">
        <Link className="ng-button" href="/collections/moringa">Shop moringa <ArrowRight size={18}/></Link>
        <Link className="ng-link" href="/AboutUs">Our farm story</Link>
      </div>
    </div>
  </section>;
}
