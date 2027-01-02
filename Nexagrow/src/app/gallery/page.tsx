import Image from 'next/image';
import Navbar from '@/components/Navbar';
import { galleryGroups } from '@/lib/farmPhotos';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Farm gallery', 'Explore our fields, greenhouse and moringa in Prayagraj, UP.', '/gallery', '/photos/moringa-flowers.webp');

export default function Gallery() {
  return <><Navbar/>
    <main className="ng">
      <div className="ng-wrap ng-section">
        <div className="ng-kicker">Prayagraj, UP</div>
        <h1 className="ng-title">Farm gallery</h1>
        {galleryGroups.map(group => (
          <section key={group.title} className="mt-12">
            <h2 className="mb-5 text-3xl">{group.title}</h2>
            <div className="grid gap-6 sm:grid-cols-2">
              {group.photos.map(({ src, alt, caption }) => (
                <figure key={src}>
                  <a href={src} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-2xl">
                    <Image src={src} alt={alt} width={960} height={640} sizes="(max-width: 640px) 92vw, 46vw"
                      className="aspect-[3/2] w-full object-cover transition-transform hover:scale-105"/>
                  </a>
                  <figcaption className="mt-3">{caption}</figcaption>
                </figure>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  </>;
}
