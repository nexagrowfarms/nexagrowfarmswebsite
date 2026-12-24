import Navbar from '@/components/Navbar';
import { ProductStatus } from '@/components/ProductLink';

export default function Loading() {
  return <><Navbar/><main className="ng min-h-screen">
    <ProductStatus/>
    <div className="ng-wrap ng-section" aria-hidden="true">
      <div className="ng-detail mt-16 motion-safe:animate-pulse">
        <div className="ng-visual"><div className="h-[280px] md:h-[clamp(390px,38vw,620px)]"/></div>
        <div className="grid gap-5 pt-3">
          <div className="h-12 w-3/4 rounded-lg bg-[#e2e5d6]"/>
          <div className="h-24 rounded-lg bg-[#efeee2]"/>
          <div className="h-8 w-1/3 rounded-lg bg-[#e2e5d6]"/>
        </div>
      </div>
    </div>
  </main></>;
}
