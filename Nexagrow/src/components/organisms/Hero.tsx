import Link from 'next/link';
import { ArrowRight, Sprout } from 'lucide-react';

export default function Hero() {
  return <section className="ng-hero">
    <picture>
      <source media="(min-width: 760px)" srcSet="/new_herosection.webp"/>
      <img src="/new_mobile.webp" alt="Nexa Grow moringa powder pouch and a bowl of ground leaves" fetchPriority="high"/>
    </picture>
    <div className="ng-wrap">
      <div className="ng-kicker"><Sprout size={19}/> Farmer-owned in Uttar Pradesh</div>
      <h1>Moringa, straight<br/><em>from our farm.</em></h1>
      <p>Shop moringa powder and capsules directly from our five farmer-owners in Kanewra, Prayagraj.</p>
      <div className="flex items-center gap-6 sm:gap-9">
        <Link className="ng-button" href="/collections/moringa">Shop moringa <ArrowRight size={18}/></Link>
        <Link className="ng-link" href="/AboutUs">Our farm story</Link>
      </div>
    </div>
  </section>;
}
