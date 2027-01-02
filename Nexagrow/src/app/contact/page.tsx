import Navbar from '@/components/Navbar';
import { EnquiryForm } from '@/components/EnquiryForm';
import InteractiveMap from '@/components/organisms/InteractiveMap';
import { BRAND } from '@/lib/brand';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Contact Our Farm', 'Call or message the Nexa Grow team in Prayagraj, UP, about orders, products, bulk enquiries and batch information.', '/contact');

export default function ContactPage() {
  return <><Navbar/><main className="ng"><section className="ng-wrap ng-section">
    <div className="ng-kicker">Prayagraj, UP</div><h1 className="ng-title">Contact the farm</h1>
    <div className="grid lg:grid-cols-2 gap-12">
      <div className="space-y-6">
        <p>For help with a product, your delivery or a batch report, reach our team directly.</p>
        <a href={BRAND.whatsapp} className="ng-button">Chat on WhatsApp ↗</a>
        <div className="grid justify-items-start gap-3">
          <a className="ng-link" href={'tel:+91' + BRAND.phone}>+91 {BRAND.phone}</a>
          <a className="ng-link" href={'mailto:' + BRAND.email}>{BRAND.email}</a>
        </div>
        <div className="leading-7"><strong>{BRAND.legalName}</strong><p>{BRAND.address}</p><p>CIN {BRAND.cin}</p>
          {process.env.VERIFIED_GSTIN && <p>GSTIN {process.env.VERIFIED_GSTIN}</p>}
          {process.env.VERIFIED_FSSAI_NUMBER && <p>FSSAI registration / licence {process.env.VERIFIED_FSSAI_NUMBER}</p>}
        </div>
        <InteractiveMap/>
      </div>
      <EnquiryForm/>
    </div>
  </section></main></>;
}
