import type { AppConfig } from '../config.ts';
import type { StoreSettings } from '../db/visibility.ts';
import { renderSeoHeadTags, type SeoPageMeta } from '../seo/structured-data.ts';
import { escapeAttr, escapeHtml } from '../utils/html.ts';

export interface LayoutContext {
  config: AppConfig;
  settings: StoreSettings;
  meta: SeoPageMeta;
  signedInUser?: { id: number; email: string; name: string; role: 'customer' | 'owner' } | null;
  cartCount: number;
  activeNav?: 'shop' | 'categories' | 'guides' | 'account' | 'saved' | 'bag';
  isAdminPage?: boolean;
  includeAdminJs?: boolean;
}

export function renderLayout(ctx: LayoutContext, bodyHtml: string): string {
  const { config, settings, meta, signedInUser, cartCount, activeNav, isAdminPage, includeAdminJs } = ctx;
  const seoTags = renderSeoHeadTags(config, meta);
  const tickerOn = !isAdminPage && settings.ticker_enabled === '1' && settings.ticker_text.trim().length > 0;
  const accountLabel = signedInUser && signedInUser.role === 'customer' ? 'My Orders' : 'Sign In';

  // Strictly NO Admin/Owner link anywhere on public storefront header or footer
  const headerHtml = isAdminPage
    ? `
      <header class="site-header">
        <div class="container header-inner">
          <a href="/admin" class="brand">
            <span class="brand-mark" aria-hidden="true"></span>
            <span class="brand-name">${escapeHtml(settings.brand_name)}</span>
            <span class="brand-tag">OWNER CMS</span>
          </a>
          <nav class="main-nav" aria-label="Admin Navigation">
            <a href="/" class="nav-link">View Storefront</a>
            <a href="/admin?tab=orders" class="nav-link">Orders</a>
            <a href="/admin?tab=claims" class="nav-link">Claims</a>
            <a href="/admin?tab=skins" class="nav-link">Skins &amp; 3D</a>
            <a href="/admin?tab=media" class="nav-link">Media</a>
            <a href="/admin?tab=copy" class="nav-link">Copy &amp; Ticker</a>
            <a href="/admin?tab=settings" class="nav-link">Settings</a>
          </nav>
          <div class="header-actions">
            ${
              signedInUser?.role === 'owner'
                ? `<form method="POST" action="/admin/logout" class="inline-form">
                     <button type="submit" class="btn btn-outline btn-sm">Sign Out</button>
                   </form>`
                : ''
            }
          </div>
        </div>
      </header>
    `
    : `
      ${
        tickerOn
          ? `<div class="ticker-bar" aria-label="Store announcement">
               <div class="ticker-track">
                 <span>${escapeHtml(settings.ticker_text)}</span>
                 <span aria-hidden="true">${escapeHtml(settings.ticker_text)}</span>
               </div>
             </div>`
          : ''
      }
      <header class="site-header" id="top">
        <div class="container header-inner">
          <a href="/" class="brand" aria-label="${escapeAttr(settings.brand_name)} Home">
            <svg viewBox="0 0 28 28" width="22" height="22" fill="none" aria-hidden="true">
              <path d="M14 2L24.5 8V20L14 26L3.5 20V8L14 2Z" stroke="#F4F4F6" stroke-width="2" />
              <path d="M14 7L20 10.5V17.5L14 21L8 17.5V10.5L14 7Z" fill="#FF5A1F" />
            </svg>
            <span class="brand-name">${escapeHtml(settings.brand_name)}</span>
          </a>

          <nav class="main-nav" aria-label="Primary Navigation">
            <a href="/#workbench" class="nav-link ${activeNav === 'categories' ? 'is-active' : ''}">Workbench</a>
            <a href="/#sheet-board" class="nav-link">Sheet Wall</a>
            <a href="/shop" class="nav-link ${activeNav === 'shop' ? 'is-active' : ''}">All Styles</a>
            <a href="/guides" class="nav-link ${activeNav === 'guides' ? 'is-active' : ''}">Guides</a>
            <a href="/account" class="nav-link ${activeNav === 'account' ? 'is-active' : ''}">${accountLabel}</a>
          </nav>

          <div class="header-actions">
            <a href="/saved" class="btn-icon-pill ${activeNav === 'saved' ? 'is-active' : ''}">
              <span>Saved</span>
              <span class="pill-count" id="savedNavCount">0</span>
            </a>
            <a href="/bag" class="btn-icon-pill ${activeNav === 'bag' ? 'is-active' : ''}">
              <span>Cart</span>
              <span class="pill-count is-orange" id="cartNavCount">${cartCount}</span>
            </a>
          </div>
        </div>
      </header>
    `;

  const footerHtml = isAdminPage
    ? `
      <footer class="site-footer">
        <div class="container footer-inner">
          <span class="footer-note">${escapeHtml(settings.brand_name)} Owner Console · ${escapeHtml(config.appMode)} mode</span>
        </div>
      </footer>
    `
    : `
      <footer class="site-footer">
        <div class="container">
          <div class="footer-top">
            <div>
              <div class="brand-footer">${escapeHtml(settings.brand_name)} · ${escapeHtml(settings.brand_tagline)}</div>
              <p class="footer-disclaimer">${escapeHtml(settings.footer_disclaimer)}</p>
            </div>
            <div class="footer-cols">
              <div>
                <h4>Store</h4>
                <a href="/#workbench">Workbench</a>
                <a href="/#sheet-board">Printed Sheets Wall</a>
                <a href="/shop">All Styles</a>
                <a href="/guides">Guides</a>
                <a href="/support">Claims &amp; Support</a>
                <a href="/account">${accountLabel}</a>
              </div>
              <div>
                <h4>Legal (Draft)</h4>
                <a href="/legal/terms">Terms of Sale</a>
                <a href="/legal/privacy">Privacy Policy</a>
                <a href="/legal/shipping">Shipping &amp; Returns</a>
                <a href="/legal/warranty">Material Warranty</a>
                <a href="/legal/trademark">Trademark &amp; IP</a>
                <a href="/legal/accessibility">Accessibility</a>
              </div>
            </div>
          </div>
          <div class="footer-bottom">
            <span>${escapeHtml(settings.legal_entity)} · ${escapeHtml(settings.operating_country)}</span>
            <span>Support: ${escapeHtml(settings.support_email)}</span>
          </div>
        </div>
      </footer>
    `;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(meta.title)}</title>
  <meta name="description" content="${escapeAttr(meta.description)}" />
  ${seoTags}
  <link rel="stylesheet" href="/css/styles.css?v=7" />
</head>
<body data-font-preset="${escapeAttr(settings.font_preset || 'obsidian-sans')}">
  <a href="#mainContent" class="skip-link">Skip to content</a>
  ${headerHtml}
  <main id="mainContent">
    ${bodyHtml}
  </main>
  ${footerHtml}
  <script src="/js/store.js?v=7" defer></script>
  ${includeAdminJs ? '<script src="/js/admin.js?v=7" defer></script>' : ''}
</body>
</html>`;
}
