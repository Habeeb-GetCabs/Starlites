import React from 'react';
import { ArrowLeft, Instagram, Mail, MapPin, Phone } from 'lucide-react';
import { formatINR, FREE_SHIPPING_THRESHOLD_INR, STANDARD_SHIPPING_FEE_INR } from '../services/pricingLogic';
import type { AppRoute, StoreSettings } from '../types/store';
import { ResolvedImage } from './ResolvedImage';
import { StarlitesLogo } from './StarlitesLogo';

interface InfoPagesProps {
  page:
    | 'story'
    | 'size-guide'
    | 'care'
    | 'shipping'
    | 'returns'
    | 'privacy'
    | 'terms'
    | 'faq'
    | 'contact';
  settings?: StoreSettings;
  onNavigate: (route: AppRoute) => void;
}

const SIZE_CHART_ROWS = [
  { size: 'XS', bust: '32"', waist: '26"', hip: '35"' },
  { size: 'S', bust: '34"', waist: '28"', hip: '37"' },
  { size: 'M', bust: '36"', waist: '30"', hip: '39"' },
  { size: 'L', bust: '38"', waist: '32"', hip: '41"' },
  { size: 'XL', bust: '40"', waist: '34"', hip: '43"' },
  { size: 'XXL', bust: '42"', waist: '36"', hip: '45"' },
];

export const InfoPages: React.FC<InfoPagesProps> = ({ page, settings, onNavigate }) => {
  const supportPhone = settings?.supportPhone || '8807732182';
  const supportEmail = settings?.supportEmail || 'starlitesclothing@gmail.com';
  const address = settings?.businessAddress || 'E-Pudur, Tiruchirappalli, Tamil Nadu, India';
  const freeThreshold = settings?.freeShippingThreshold ?? FREE_SHIPPING_THRESHOLD_INR;
  const flatShipping = settings?.flatShippingFee ?? STANDARD_SHIPPING_FEE_INR;

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-10 sm:py-12">
      <button
        type="button"
        onClick={() => onNavigate({ view: 'home' })}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A0D3F] hover:underline mb-6"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Home</span>
      </button>

      {page === 'story' && (
        <div className="rounded-3xl bg-white p-7 sm:p-10 border border-[#EFE3E9] space-y-6">
          <StarlitesLogo variant="light" />
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#5A0D3F]">
            Our Story — Together We Shine
          </h1>
          <div className="aspect-[16/9] overflow-hidden rounded-2xl">
            <ResolvedImage
              assetKey="prod_story_rack"
              alt="STARLITES CLOTHING studio rack"
              className="h-full w-full object-cover"
            />
          </div>
          <p className="text-sm sm:text-base leading-relaxed text-[#3D162D]">
            Guided by Managing Director <strong>Nandhini Devi</strong> in {address},
            STARLITES CLOTHING was born from a simple promise: <em>Fashion for every version of
            you.</em> Whether you are stepping into college, working through a busy weekday, resting
            at home, or celebrating motherhood, you deserve clothing that breathes with Indian
            weather and flatters naturally.
          </p>
          <p className="text-sm sm:text-base leading-relaxed text-[#3D162D]">
            Our curated catalog spans nine essentials—from soft everyday innerwear and teen-friendly
            tops (14+) to coordinated two-piece and three-piece sets, pure-cotton nighties, cozy
            pajamas, nursing-friendly maternity wear, flared umbrella long tops, and tiered maxi
            dresses.
          </p>
        </div>
      )}

      {page === 'size-guide' && (
        <div className="rounded-3xl bg-white p-7 sm:p-10 border border-[#EFE3E9] space-y-6">
          <h1 className="font-serif text-3xl font-semibold text-[#5A0D3F]">
            STARLITES Size Guide
          </h1>
          <p className="text-sm text-[#4E2A3E]">
            All measurements are body measurements in inches. If you are between sizes, we recommend
            sizing up for relaxed everyday cotton fits.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[#EFE3E9] bg-[#FAF3F6] text-[#5A0D3F]">
                  <th className="py-3 px-4 font-semibold">Size</th>
                  <th className="py-3 px-4 font-semibold">Bust</th>
                  <th className="py-3 px-4 font-semibold">Waist</th>
                  <th className="py-3 px-4 font-semibold">Hip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4EAEF]">
                {SIZE_CHART_ROWS.map((row) => (
                  <tr key={row.size}>
                    <td className="py-3 px-4 font-semibold text-[#5A0D3F]">{row.size}</td>
                    <td className="py-3 px-4">{row.bust}</td>
                    <td className="py-3 px-4">{row.waist}</td>
                    <td className="py-3 px-4">{row.hip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {page === 'care' && (
        <div className="rounded-3xl bg-white p-7 sm:p-10 border border-[#EFE3E9] space-y-4">
          <h1 className="font-serif text-3xl font-semibold text-[#5A0D3F]">
            Fabric &amp; Care Instructions
          </h1>
          <ul className="list-disc pl-5 space-y-2.5 text-sm text-[#3D162D]">
            <li>Wash 100% cotton and hand-block printed garments separately in cold water with mild detergent.</li>
            <li>Dry dark plum, maroon, and indigo shades inside out in gentle shade to preserve rich tones.</li>
            <li>Use low-heat steam ironing for embroidered three-piece sets and organza dupattas.</li>
            <li>For seamless innerwear and maternity ribs, use a delicate laundry bag and avoid harsh bleach.</li>
          </ul>
        </div>
      )}

      {(page === 'shipping' || page === 'returns' || page === 'faq' || page === 'privacy' || page === 'terms') && (
        <div className="rounded-3xl bg-white p-7 sm:p-10 border border-[#EFE3E9] space-y-4">
          <h1 className="font-serif text-3xl font-semibold text-[#5A0D3F]">
            {page === 'shipping' && 'Shipping Policy'}
            {page === 'returns' && 'Cancellation & Returns Policy'}
            {page === 'faq' && 'Frequently Asked Questions'}
            {page === 'privacy' && 'Privacy Policy'}
            {page === 'terms' && 'Terms & Conditions'}
          </h1>
          <div className="space-y-3 text-sm leading-relaxed text-[#3D162D]">
            {page === 'shipping' && (
              <>
                <p>
                  {freeThreshold === 0
                    ? 'All orders qualify for complimentary standard shipping across India.'
                    : `Orders above ${formatINR(freeThreshold)} qualify for complimentary standard shipping across India. Orders below ${formatINR(freeThreshold)} carry a flat ${formatINR(flatShipping)} shipping charge.`}
                </p>
                <p>
                  Orders are inspected and dispatched from our studio in {address} within 24–48 business hours. Courier tracking numbers are updated in your Orders page and can be shared on WhatsApp.
                </p>
              </>
            )}
            {page === 'returns' && (
              <>
                <p>
                  <strong>Order Cancellation:</strong> Pending orders that have not yet been confirmed or packed can be cancelled directly from your Orders page or by contacting us on WhatsApp at +91 {supportPhone}.
                </p>
                <p>
                  <strong>7-Day Exchanges &amp; Returns:</strong> We offer a 7-day size exchange or return on unworn, unwashed garments with original tags intact (excluding innerwear for hygiene reasons).
                </p>
                <p>
                  For online Razorpay payments on cancelled or approved return orders, refunds are processed back to the original payment source within 5–7 business days. Reach us at {supportEmail} or +91 {supportPhone} to raise a request.
                </p>
              </>
            )}
            {page === 'faq' && (
              <>
                <p>
                  <strong>What sizes do you carry?</strong> Most tops, sets, nightwear, and dresses range from XS / S up to XXL (with select 3XL &amp; Free Size options). Live stock per size and colour is shown on every product page.
                </p>
                <p>
                  <strong>What payment methods are accepted?</strong> You can pay online via Razorpay (UPI, Cards, NetBanking), choose Cash on Delivery (COD), or pay via Manual UPI with WhatsApp confirmation.
                </p>
                <p>
                  <strong>How do I inquire about bulk or boutique orders?</strong> Call or WhatsApp our studio directly at +91 {supportPhone}.
                </p>
              </>
            )}
            {page === 'privacy' && (
              <>
                <p>
                  STARLITES CLOTHING collects only the contact, shipping address, and order details necessary to fulfill your purchases, provide customer support, and send courier tracking updates.
                </p>
                <p>
                  Customer accounts sign in securely via Firebase Authentication. Online payments are processed over encrypted Razorpay Checkout sessions; we never store your card numbers, CVV, or UPI PINs on our servers.
                </p>
                <p>
                  To request removal or correction of your order contact records, email {supportEmail}.
                </p>
              </>
            )}
            {page === 'terms' && (
              <>
                <p>
                  All garment listings, variant stock quantities, coupon promotions, and prices in Indian Rupees (INR ₹) are subject to real-time inventory availability.
                </p>
                <p>
                  During online checkout, variant inventory is temporarily reserved for 15 minutes while payment is completed. Orders are confirmed upon COD placement or trusted server-side Razorpay signature verification.
                </p>
                <h2 className="pt-2 text-base font-semibold text-[#5A0D3F]">
                  Governing Law and Jurisdiction
                </h2>
                <p>
                  These Terms and Conditions shall be governed by and construed in accordance with the laws of India. Any disputes, claims, or legal proceedings arising out of or in connection with the use of this website, its products, services, or online payment transactions shall be subject to the jurisdiction of the competent courts in Tiruchirappalli (Trichy), Tamil Nadu, India, subject to applicable laws and regulations.
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {page === 'contact' && (
        <div className="rounded-3xl bg-white p-7 sm:p-10 border border-[#EFE3E9] space-y-6">
          <h1 className="font-serif text-3xl font-semibold text-[#5A0D3F]">
            Contact STARLITES CLOTHING
          </h1>
          <p className="text-sm text-[#4E2A3E]">
            Managing Director: <strong>Nandhini Devi</strong> · Together We Shine
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="rounded-2xl bg-[#FAF3F6] p-5 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-[#5A0D3F]">
                <Phone className="h-4 w-4" />
                <span>Phone &amp; WhatsApp</span>
              </div>
              <p className="tabular-nums text-[#2A1121]">+91 {supportPhone}</p>
            </div>
            <div className="rounded-2xl bg-[#FAF3F6] p-5 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-[#5A0D3F]">
                <Mail className="h-4 w-4" />
                <span>Email</span>
              </div>
              <p className="text-[#2A1121]">{supportEmail}</p>
            </div>
            <div className="rounded-2xl bg-[#FAF3F6] p-5 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-[#5A0D3F]">
                <MapPin className="h-4 w-4" />
                <span>Studio Address</span>
              </div>
              <p className="text-[#2A1121]">{address}</p>
            </div>
            <div className="rounded-2xl bg-[#FAF3F6] p-5 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-[#5A0D3F]">
                <Instagram className="h-4 w-4" />
                <span>Instagram</span>
              </div>
              <p className="text-[#2A1121]">@Starlites_offical</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
