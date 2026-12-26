import type { StoreSettings } from '../db/visibility.ts';
import { escapeHtml } from '../utils/html.ts';

export interface LegalDoc {
  slug: string;
  title: string;
  body: (s: StoreSettings) => string;
}

export const LEGAL_DOCS: LegalDoc[] = [
  {
    slug: 'terms',
    title: 'Terms of Sale & Use',
    body: (s) => `
      <p>These Terms govern use of the ${escapeHtml(s.brand_name)} storefront operated by ${escapeHtml(s.legal_entity)} (${escapeHtml(s.operating_country)}).</p>
      <h2>Preview &amp; Commercial Readiness</h2>
      <p>While running in local preview mode, no live payments are captured and no physical dispatches occur. Upon live activation, ${escapeHtml(s.tax_note)}.</p>
      <h2>Product Scope</h2>
      <p>Precision cast vinyl wraps guard against scratches, scuffs, dust, and smudges. They are surface films and are not drop-proof impact cases.</p>
    `,
  },
  {
    slug: 'privacy',
    title: 'Privacy Policy',
    body: (s) => `
      <p>${escapeHtml(s.brand_name)} respects customer privacy. Local preview uses essential HttpOnly session cookies for authentication and shopping cart integrity—zero ad trackers or behavioral profiling cookies are loaded.</p>
      <p>Order lookup requires both Order ID and checkout email verification. Contact ${escapeHtml(s.support_email)} for data deletion requests.</p>
    `,
  },
  {
    slug: 'shipping',
    title: 'Shipping & Returns',
    body: (s) => `
      <p>Orders dispatch from ${escapeHtml(s.operating_country)} after precision cutting. Unused skins in original backing sheets may be returned within 30 days. Miscut or transit-damaged wraps qualify for replacement via <a href="/support" class="link-cyan">Claims &amp; Support</a>.</p>
    `,
  },
  {
    slug: 'warranty',
    title: 'Material & Defect Warranty',
    body: (s) => `
      <p>${escapeHtml(s.brand_name)} cast vinyl films are engineered for bubble-free application and residue-free removal without adhesive transfer on unblemished factory hardware. Manufacturing miscuts are replaced upon review.</p>
    `,
  },
  {
    slug: 'trademark',
    title: 'Trademark & IP Notice',
    body: (s) => `
      <p>Third-party product names including iPhone, MacBook, Chromebook, Microsoft Surface, Samsung, Sony, Canon, Fujifilm, and PlayStation are registered trademarks of their respective owners and are used strictly under nominative fair use to indicate device cut compatibility.</p>
      <p>${escapeHtml(s.brand_name)} is an independent hardware customization brand and is not affiliated with, sponsored by, or endorsed by any device manufacturer. Submit IP concerns to ${escapeHtml(s.support_email)}.</p>
    `,
  },
  {
    slug: 'accessibility',
    title: 'Accessibility Statement',
    body: (s) => `
      <p>${escapeHtml(s.brand_name)} targets WCAG 2.2 Level AA compliance: keyboard-operable 3D previews, reduced-motion support, visible focus outlines, >= 44px touch targets, and full browsing/checkout resilience without JavaScript. Report issues to ${escapeHtml(s.support_email)}.</p>
    `,
  },
];

export function renderLegalPage(slug: string, settings: StoreSettings): { title: string; html: string } | null {
  const doc = LEGAL_DOCS.find((d) => d.slug === slug);
  if (!doc) return null;

  return {
    title: `${doc.title} (Draft)`,
    html: `
      <section class="legal-section">
        <div class="container narrow-container">
          <div class="alert-banner">[DRAFT — PENDING LEGAL &amp; BUSINESS REVIEW]</div>
          <span class="section-eyebrow">LEGAL &amp; COMPLIANCE</span>
          <h1 class="page-title">${escapeHtml(doc.title)}</h1>
          <div class="panel-card legal-body">
            ${doc.body(settings)}
            <p class="muted mt-20">Designated Signer: ${escapeHtml(settings.legal_signer)} · Contact: ${escapeHtml(settings.support_email)}</p>
          </div>
        </div>
      </section>
    `,
  };
}

export function renderErrorPage(code: 404 | 410 | 503, title: string, message: string): string {
  return `
    <section class="account-section">
      <div class="container narrow-container">
        <div class="empty-state">
          <span class="section-eyebrow">HTTP ${code}</span>
          <h1 class="page-title">${escapeHtml(title)}</h1>
          <p>${escapeHtml(message)}</p>
          <a href="/shop" class="btn btn-primary btn-sm">Return to Catalog</a>
        </div>
      </div>
    </section>
  `;
}
