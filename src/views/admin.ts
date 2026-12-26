import type { AppConfig } from '../config.ts';
import { SHEET_CATEGORIES } from '../db/catalog.ts';
import { getMottoLines, type StoreSettings } from '../db/visibility.ts';
import { escapeAttr, escapeHtml, formatMoney } from '../utils/html.ts';
import type { ClaimRecord, OrderRecord } from './account.ts';

export interface AdminSkinRow {
  id: number;
  slug: string;
  code: string;
  pattern_family: string;
  pattern_label: string;
  name: string;
  finish: string;
  base_price_cents: number;
  swatch_hex: string;
  accent_hex: string;
  product_kind?: 'vinyl_roll' | 'printed_sheet';
  sheet_category?: string;
  sample_image_url: string;
  design_image_url: string | null;
  active: number;
  held: number;
  hold_reason: string | null;
  referenced_orders?: number;
}

export interface AdminVariantRow {
  id: number;
  sku: string;
  skin_id: number;
  skin_name: string;
  device_name: string;
  category_label: string;
  price_cents: number;
  stock: number;
  active: number;
  hold_reason: string | null;
}

export interface AdminSceneRow {
  id: number;
  title: string;
  caption: string;
  category_id: string;
  media_url: string;
  media_type: 'image' | 'video';
  active: number;
  sort_order: number;
}

export interface AdminKpis {
  ordersToShip: number;
  openClaims: number;
  liveSkins: number;
  lowStockSkus: number;
  orderCount: number;
  orderVolumeCents: number;
}

function renderSafeDeleteForm(action: string, fieldName: string, fieldVal: string | number, label: string, hint?: string): string {
  return `
    <details class="delete-confirm">
      <summary class="btn-chip">${escapeHtml(label)}</summary>
      <div class="confirm-box">
        <span>${escapeHtml(hint || 'Confirm permanent deletion?')}</span>
        <form method="POST" action="${escapeAttr(action)}" class="inline-form">
          <input type="hidden" name="${escapeAttr(fieldName)}" value="${escapeAttr(fieldVal)}" />
          <button type="submit" class="btn-chip is-danger">Confirm Delete</button>
        </form>
      </div>
    </details>
  `;
}

export function renderAdminLoginPage(params: {
  config: AppConfig;
  ownerMustChangePassword: boolean;
  errorMessage?: string;
}): string {
  const { config, ownerMustChangePassword, errorMessage } = params;
  return `
    <section class="account-section">
      <div class="container narrow-container">
        <span class="section-eyebrow">RESTRICTED OWNER CONSOLE</span>
        <h1 class="page-title">Owner CMS Sign In</h1>
        ${
          ownerMustChangePassword && config.appMode !== 'production'
            ? `<div class="alert-banner">
                 <strong>Local Preview Warning:</strong> Default owner credentials are active (<code>${escapeHtml(config.defaultOwnerEmail)}</code> / <code>${escapeHtml(config.defaultOwnerPassword)}</code>). Change the owner password in Tab 6 before launching publicly.
               </div>`
            : ''
        }
        ${errorMessage ? `<div class="alert-banner is-error">${escapeHtml(errorMessage)}</div>` : ''}

        <form method="POST" action="/admin/login" class="panel-card">
          <label><span>Owner Email</span><input type="email" name="email" required value="${escapeAttr(config.defaultOwnerEmail)}" /></label>
          <label><span>Password</span><input type="password" name="password" required /></label>
          <button type="submit" class="btn btn-primary btn-full">Unlock Owner Dashboard</button>
        </form>
      </div>
    </section>
  `;
}

export function renderAdminDashboard(params: {
  config: AppConfig;
  settings: StoreSettings;
  tab: string;
  searchQuery: string;
  filter: string;
  page: number;
  pageSize: number;
  totalItems: number;
  kpis: AdminKpis;
  ownerMustChangePassword: boolean;
  orders: OrderRecord[];
  claims: ClaimRecord[];
  skins: AdminSkinRow[];
  variants: AdminVariantRow[];
  scenes: AdminSceneRow[];
  flashMessage?: string;
  errorMessage?: string;
}): string {
  const {
    settings,
    tab,
    searchQuery,
    filter,
    page,
    pageSize,
    totalItems,
    kpis,
    ownerMustChangePassword,
    orders,
    claims,
    skins,
    variants,
    scenes,
    flashMessage,
    errorMessage,
  } = params;
  const sym = settings.currency_symbol;
  const activeTab = ['orders', 'claims', 'skins', 'media', 'copy', 'settings'].includes(tab) ? tab : 'orders';
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  const buildUrl = (t: string, f = filter, p = 1, q = searchQuery) => {
    const sp = new URLSearchParams();
    sp.set('tab', t);
    if (f && f !== 'all') sp.set('filter', f);
    if (q) sp.set('q', q);
    if (p > 1) sp.set('page', String(p));
    return `/admin?${sp.toString()}`;
  };

  const kpiBarHtml = `
    <div class="kpi-grid" aria-label="Store metrics">
      <div class="kpi-card">
        <span>Orders To Ship</span>
        <strong>${kpis.ordersToShip}</strong>
      </div>
      <div class="kpi-card">
        <span>Open Claims / Complaints</span>
        <strong>${kpis.openClaims}</strong>
      </div>
      <div class="kpi-card">
        <span>Live Skin Styles</span>
        <strong>${kpis.liveSkins}</strong>
      </div>
      <div class="kpi-card">
        <span>Low-Stock SKUs (&le; 5)</span>
        <strong>${kpis.lowStockSkus}</strong>
      </div>
      <div class="kpi-card">
        <span>Order Volume (${kpis.orderCount})</span>
        <strong>${escapeHtml(formatMoney(kpis.orderVolumeCents, sym))}</strong>
      </div>
    </div>
  `;

  const topActionsHtml = `
    <div class="admin-top-actions">
      <a href="/admin/orders.csv" class="btn btn-outline btn-sm">Export Orders (.csv)</a>
      <a href="/admin/backup" class="btn btn-outline btn-sm">Download Backup (.sqlite)</a>
      <a href="/" class="btn btn-outline btn-sm">View Live Site</a>
      <form method="POST" action="/admin/logout" class="inline-form">
        <button type="submit" class="btn btn-primary btn-sm">Log Out</button>
      </form>
    </div>
  `;

  const quickFiltersHtml = `
    <div class="admin-filter-pills" role="group" aria-label="Quick filters">
      <a href="${escapeAttr(buildUrl(activeTab, 'all', 1))}" class="btn-chip ${filter === 'all' ? 'is-active' : ''}">All</a>
      <a href="${escapeAttr(buildUrl('orders', 'to-ship', 1))}" class="btn-chip ${filter === 'to-ship' ? 'is-active' : ''}">To Ship</a>
      <a href="${escapeAttr(buildUrl('orders', 'shipped', 1))}" class="btn-chip ${filter === 'shipped' ? 'is-active' : ''}">Shipped</a>
      <a href="${escapeAttr(buildUrl('claims', 'open', 1))}" class="btn-chip ${filter === 'open' ? 'is-active' : ''}">Open Claims</a>
      <a href="${escapeAttr(buildUrl('skins', 'low-stock', 1))}" class="btn-chip ${filter === 'low-stock' ? 'is-active' : ''}">Low Stock</a>
    </div>
  `;

  const tabNav = [
    { id: 'orders', label: '1. Orders & Tracking' },
    { id: 'claims', label: '2. Claims Inbox' },
    { id: 'skins', label: '3. Skins & 3D Mockups' },
    { id: 'media', label: '4. Slides & Videos' },
    { id: 'copy', label: '5. Copy, Ticker & Fonts' },
    { id: 'settings', label: '6. Brand, Password & Backup' },
  ]
    .map(
      (t) =>
        `<a href="/admin?tab=${t.id}" class="btn-chip ${activeTab === t.id ? 'is-active' : ''}">${escapeHtml(t.label)}</a>`,
    )
    .join('');

  const paginationHtml =
    totalPages > 1 && ['orders', 'claims', 'skins', 'media'].includes(activeTab)
      ? `<nav class="pagination" aria-label="Admin pages">
           ${page > 1 ? `<a href="${escapeAttr(buildUrl(activeTab, filter, page - 1))}" class="btn btn-outline btn-sm">&lsaquo; Prev</a>` : ''}
           <span class="page-status">Page ${page} of ${totalPages} (${totalItems} records)</span>
           ${page < totalPages ? `<a href="${escapeAttr(buildUrl(activeTab, filter, page + 1))}" class="btn btn-outline btn-sm">Next &rsaquo;</a>` : ''}
         </nav>`
      : '';

  let tabBody = '';

  if (activeTab === 'orders') {
    tabBody = `
      <div class="admin-toolbar">
        <form method="GET" action="/admin" class="search-form-inline">
          <input type="hidden" name="tab" value="orders" />
          <input type="hidden" name="filter" value="${escapeAttr(filter)}" />
          <input type="search" name="q" value="${escapeAttr(searchQuery)}" placeholder="Search order ID, email, or tracking..." />
          <button type="submit" class="btn btn-outline btn-sm">Search</button>
        </form>
        ${quickFiltersHtml}
      </div>

      <div class="admin-list">
        ${
          orders.length === 0
            ? `<div class="panel-card"><p class="muted">No orders match your filter.</p></div>`
            : orders
                .map((o) => {
                  let items: { sku: string; skinName: string; deviceName: string; qty: number }[] = [];
                  try {
                    items = JSON.parse(o.items_json);
                  } catch {
                    items = [];
                  }
                  return `
                    <div class="panel-card admin-order-card">
                      <div class="account-card-head">
                        <div>
                          <strong>${escapeHtml(o.order_code)}</strong> · ${escapeHtml(o.customer_name)} (<code>${escapeHtml(o.customer_email)}</code>)
                          <div class="muted">${escapeHtml(o.shipping_address)}, ${escapeHtml(o.city)} ${escapeHtml(o.postal_code)} · Total ${escapeHtml(formatMoney(o.total_cents, sym))} · ${escapeHtml(o.created_at.slice(0, 10))}</div>
                        </div>
                        <span class="status-badge">${escapeHtml(o.status)}</span>
                      </div>

                      <div class="muted small-skus">Items: ${items.map((i) => `${escapeHtml(i.skinName)} / ${escapeHtml(i.deviceName)} (${escapeHtml(i.sku)}) × ${i.qty}`).join(', ')}</div>

                      <form method="POST" action="/admin/orders/update" class="admin-inline-grid">
                        <input type="hidden" name="orderCode" value="${escapeAttr(o.order_code)}" />
                        <label>
                          <span>Status</span>
                          <select name="status">
                            ${['Pending', 'Packed', 'Shipped', 'Delivered', 'Cancelled']
                              .map((st) => `<option value="${st}" ${o.status === st ? 'selected' : ''}>${st}</option>`)
                              .join('')}
                          </select>
                        </label>
                        <label><span>Courier</span><input type="text" name="courierName" value="${escapeAttr(o.courier_name)}" placeholder="BlueDart / UPS / DHL" /></label>
                        <label><span>Tracking ID</span><input type="text" name="trackingId" value="${escapeAttr(o.tracking_id)}" /></label>
                        <label><span>Tracking URL (https://)</span><input type="url" name="trackingUrl" value="${escapeAttr(o.tracking_url)}" placeholder="https://..." /></label>
                        <div class="admin-btn-col">
                          <button type="submit" class="btn btn-primary btn-sm">Save &amp; Post</button>
                        </div>
                      </form>
                      <div class="mt-8">
                        ${renderSafeDeleteForm('/admin/orders/delete', 'orderCode', o.order_code, 'Delete Order', `Permanently delete order ${o.order_code}?`)}
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
      ${paginationHtml}
    `;
  } else if (activeTab === 'claims') {
    tabBody = `
      <div class="admin-toolbar">
        <form method="GET" action="/admin" class="search-form-inline">
          <input type="hidden" name="tab" value="claims" />
          <input type="hidden" name="filter" value="${escapeAttr(filter)}" />
          <input type="search" name="q" value="${escapeAttr(searchQuery)}" placeholder="Search claim ID, email, or SKU..." />
          <button type="submit" class="btn btn-outline btn-sm">Search</button>
        </form>
        ${quickFiltersHtml}
      </div>

      <div class="admin-list">
        ${
          claims.length === 0
            ? `<div class="panel-card"><p class="muted">No claims or complaints match your filter.</p></div>`
            : claims
                .map(
                  (c) => `
                    <div class="panel-card">
                      <div class="account-card-head">
                        <div>
                          <strong>${escapeHtml(c.claim_code)} · ${escapeHtml(c.claim_type)}</strong>
                          <span class="muted"> — ${escapeHtml(c.customer_name)} (${escapeHtml(c.customer_email)})</span>
                        </div>
                        <span class="status-badge">${escapeHtml(c.status)}</span>
                      </div>
                      <div class="muted">Order: <code>${escapeHtml(c.order_code || 'N/A')}</code> · SKU: <code>${escapeHtml(c.sku || 'N/A')}</code></div>
                      <p>${escapeHtml(c.message)}</p>

                      <form method="POST" action="/admin/claims/update" class="admin-inline-grid">
                        <input type="hidden" name="claimCode" value="${escapeAttr(c.claim_code)}" />
                        <label>
                          <span>Status</span>
                          <select name="status">
                            ${['New', 'In Review', 'Replacement Sent', 'Resolved', 'Closed']
                              .map((st) => `<option value="${st}" ${c.status === st ? 'selected' : ''}>${st}</option>`)
                              .join('')}
                          </select>
                        </label>
                        <label><span>Replacement Tracking ID</span><input type="text" name="replacementTrackingId" value="${escapeAttr(c.replacement_tracking_id)}" /></label>
                        <label class="span-2"><span>Owner Reply (Visible in Customer Account)</span><textarea name="ownerReply" rows="2">${escapeHtml(c.owner_reply)}</textarea></label>
                        <div class="admin-btn-col">
                          <button type="submit" class="btn btn-primary btn-sm">Save Reply</button>
                        </div>
                      </form>
                      <div class="mt-8">
                        ${renderSafeDeleteForm('/admin/claims/delete', 'claimCode', c.claim_code, 'Delete Claim', `Permanently delete claim ${c.claim_code}?`)}
                      </div>
                    </div>
                  `,
                )
                .join('')
        }
      </div>
      ${paginationHtml}
    `;
  } else if (activeTab === 'skins') {
    tabBody = `
      <div class="admin-skins-top">
        <form method="POST" action="/admin/skins/create" enctype="multipart/form-data" class="panel-card" id="adminNewSkinForm">
          <h2>Add Skin (Vinyl Roll or Printed Sheet) &amp; Generate 3-Category SKUs</h2>
          <div class="two-col">
            <label><span>Skin Name</span><input type="text" name="name" id="adminSkinName" required placeholder="Stealth Hex Carbon" /></label>
            <label><span>SKU Prefix</span><input type="text" name="code" required placeholder="SF-HX01" /></label>
          </div>
          <div class="two-col">
            <label>
              <span>Placement Zone</span>
              <select name="productKind" id="adminProductKind">
                <option value="printed_sheet">Printed Sheet (Open Sheet Wall)</option>
                <option value="vinyl_roll">Vinyl Roll (Left Roll Rack)</option>
              </select>
            </label>
            <label>
              <span>Sheet / Finish Category</span>
              <select name="sheetCategory" id="adminSheetCategory">
                ${SHEET_CATEGORIES.map((sc) => `<option value="${escapeAttr(sc.id)}">${escapeHtml(sc.name)}</option>`).join('')}
                <option value="roll">Vinyl Roll Material</option>
              </select>
            </label>
          </div>
          <div class="two-col">
            <label><span>Pattern Family</span><input type="text" name="patternLabel" required value="Embossed Texture" /></label>
            <label><span>Finish</span><input type="text" name="finish" required value="Embossed Matte" /></label>
          </div>
          <div class="three-col">
            <label><span>Base Price ($)</span><input type="number" name="basePrice" step="1" min="10" required value="29" /></label>
            <label><span>Base Color</span><input type="color" name="swatchHex" id="adminSwatchHex" value="#161820" /></label>
            <label><span>Accent Color</span><input type="color" name="accentHex" id="adminAccentHex" value="#ff5a1f" /></label>
          </div>
          <label><span>Tagline</span><input type="text" name="tagline" required placeholder="Crisp woven aramid armor with matte grip." /></label>
          <label><span>Description</span><textarea name="description" rows="2" required>Precision 0.15mm cast vinyl cut cleanly for Phones, Laptops & PS5.</textarea></label>
          <label>
            <span>Upload Flat Pattern Design (.jpg / .png / .webp — auto-wraps 3D mockups)</span>
            <input type="file" name="designImage" id="adminDesignFileInput" accept=".jpg,.jpeg,.png,.webp" />
          </label>
          <button type="submit" class="btn btn-primary btn-full">+ Publish Skin Style &amp; 3-Category SKUs</button>
        </form>

        <div class="panel-card admin-3d-box">
          <div class="account-card-head">
            <h2>Live 3D Admin Preview</h2>
            <div class="preset-btns" id="adminMockupSwitcher">
              <button type="button" class="btn-chip is-active" data-admin-mockup="phone">Phone</button>
              <button type="button" class="btn-chip" data-admin-mockup="laptop">Laptop</button>
              <button type="button" class="btn-chip" data-admin-mockup="playstation">PS5</button>
            </div>
          </div>
          <div class="stage-3d" id="adminStage3d" tabindex="0">
            <div class="device-3d-shell is-phone" id="adminDevice3dShell">
              <div class="device-face face-front" id="adminPreviewFace" style="--swatch:#161820; --accent:#ff5a1f">
                <div class="device-hardware-detail">
                  <span class="device-label-overlay" id="adminPreviewLabel">3D LIVE PREVIEW</span>
                </div>
              </div>
              <div class="device-face face-back" id="adminPreviewBack" style="--swatch:#161820; --accent:#ff5a1f"></div>
              <div class="device-face face-left"></div>
              <div class="device-face face-right"></div>
            </div>
          </div>
          <div class="stage-controls-row">
            <div class="preset-btns">
              <button type="button" class="btn-chip" data-admin-angle="back">Back</button>
              <button type="button" class="btn-chip" data-admin-angle="three-quarter">3/4 Angle</button>
              <button type="button" class="btn-chip" data-admin-angle="side">Side Edge</button>
              <button type="button" class="btn-chip" data-admin-angle="front">Front</button>
            </div>
            <div class="zoom-btns">
              <button type="button" class="btn-chip" id="adminZoomOut" aria-label="Zoom out">&minus;</button>
              <button type="button" class="btn-chip" id="adminZoomReset">Reset</button>
              <button type="button" class="btn-chip" id="adminZoomIn" aria-label="Zoom in">+</button>
            </div>
          </div>
          <p class="form-hint">Upload a flat texture on the left to watch it wrap live across Phone, Laptop, and PS5 before publishing.</p>
        </div>
      </div>

      <div class="admin-toolbar mt-20">
        <form method="GET" action="/admin" class="search-form-inline">
          <input type="hidden" name="tab" value="skins" />
          <input type="hidden" name="filter" value="${escapeAttr(filter)}" />
          <input type="search" name="q" value="${escapeAttr(searchQuery)}" placeholder="Search styles or SKU..." />
          <button type="submit" class="btn btn-outline btn-sm">Search</button>
        </form>
        ${quickFiltersHtml}
      </div>

      <div class="admin-list">
        ${skins
          .map(
            (s) => `
              <div class="panel-card admin-skin-row">
                <img src="${escapeAttr(s.design_image_url || s.sample_image_url)}" alt="${escapeAttr(s.name)}" class="bag-thumb" />
                <div>
                  <strong>${escapeHtml(s.name)}</strong> (<code>${escapeHtml(s.code)}</code>) · ${escapeHtml(s.product_kind === 'printed_sheet' ? `Printed Sheet (${SHEET_CATEGORIES.find((c) => c.id === s.sheet_category)?.name || s.sheet_category || 'Satin UV'})` : 'Vinyl Roll (Left Rack)')} · ${escapeHtml(formatMoney(s.base_price_cents, sym))}
                  <div class="muted">
                    Status: ${s.active && !s.held ? 'Live' : s.held ? 'Held' : 'Hidden'} ·
                    ${s.design_image_url ? 'Custom Uploaded Wrap Active' : 'Default Vector Sample'}
                    ${s.referenced_orders ? ` · Referenced by ${s.referenced_orders} order(s) (prefer Hide/Hold)` : ''}
                  </div>
                </div>
                <form method="POST" action="/admin/skins/upload" enctype="multipart/form-data" class="inline-upload">
                  <input type="hidden" name="skinId" value="${s.id}" />
                  <select name="targetField" aria-label="Artwork target">
                    <option value="design">3D Wrap Design</option>
                    <option value="sample">Sample Photo</option>
                  </select>
                  <input type="file" name="designImage" accept=".jpg,.jpeg,.png,.webp" required />
                  <button type="submit" class="btn btn-outline btn-sm">Replace File</button>
                </form>
                <div class="inline-actions">
                  <form method="POST" action="/admin/skins/toggle">
                    <input type="hidden" name="skinId" value="${s.id}" />
                    <button type="submit" class="btn-chip">${s.active && !s.held ? 'Hide / Hold' : 'Show Live'}</button>
                  </form>
                  ${renderSafeDeleteForm('/admin/skins/delete', 'skinId', s.id, 'Delete', s.referenced_orders ? 'Referenced in past orders! Prefer Hide/Hold, or confirm permanent delete:' : `Permanently delete ${s.name}?`)}
                </div>
              </div>
            `,
          )
          .join('')}
      </div>

      <div class="panel-card mt-20">
        <h2>Per-Device Prices, Stock &amp; Holds Table</h2>
        <div class="table-scroll">
          <table class="admin-table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>Skin &amp; Device</th>
                <th>Category</th>
                <th>Price ($)</th>
                <th>Stock</th>
                <th>Active / Hold</th>
                <th>Save</th>
              </tr>
            </thead>
            <tbody>
              ${variants
                .map(
                  (v) => `
                    <tr>
                      <td><code>${escapeHtml(v.sku)}</code></td>
                      <td>${escapeHtml(v.skin_name)} — ${escapeHtml(v.device_name)}</td>
                      <td>${escapeHtml(v.category_label)}</td>
                      <td>
                        <form method="POST" action="/admin/variants/update" class="table-inline-form">
                          <input type="hidden" name="sku" value="${escapeAttr(v.sku)}" />
                          <input type="number" name="priceDollars" step="0.01" min="1" value="${(v.price_cents / 100).toFixed(2)}" />
                      </td>
                      <td><input type="number" name="stock" min="0" value="${v.stock}" /></td>
                      <td>
                          <select name="active">
                            <option value="1" ${v.active && !v.hold_reason ? 'selected' : ''}>Active</option>
                            <option value="0" ${!v.active || v.hold_reason ? 'selected' : ''}>Hidden / Hold</option>
                          </select>
                      </td>
                      <td>
                          <button type="submit" class="btn-chip">Save</button>
                        </form>
                      </td>
                    </tr>
                  `,
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
      ${paginationHtml}
    `;
  } else if (activeTab === 'media') {
    tabBody = `
      <form method="POST" action="/admin/scenes/create" enctype="multipart/form-data" class="panel-card">
        <h2>Upload Homepage Slide Photo or Small Looping Video (.mp4 / .webm, max 16MB)</h2>
        <div class="two-col">
          <label><span>Slide Title</span><input type="text" name="title" required placeholder="Phone Skins · Carbon Fit" /></label>
          <label><span>Category Link</span>
            <select name="categoryId">
              <option value="phones">Phones</option>
              <option value="laptops">Laptops</option>
              <option value="ps5">PS5</option>
            </select>
          </label>
        </div>
        <div class="two-col">
          <label><span>Caption</span><input type="text" name="caption" required placeholder="Precision-cut 3M vinyl wraps" /></label>
          <label><span>Sort Order</span><input type="number" name="sortOrder" value="1" /></label>
        </div>
        <label><span>Image (.jpg/.png/.webp) or Looping Video (.mp4/.webm, max 16MB)</span><input type="file" name="mediaFile" accept=".jpg,.jpeg,.png,.webp,.mp4,.webm" required /></label>
        <button type="submit" class="btn btn-primary">+ Add Homepage Slide</button>
      </form>

      <div class="admin-toolbar mt-20">
        <form method="GET" action="/admin" class="search-form-inline">
          <input type="hidden" name="tab" value="media" />
          <input type="search" name="q" value="${escapeAttr(searchQuery)}" placeholder="Search slide title or caption..." />
          <button type="submit" class="btn btn-outline btn-sm">Search</button>
        </form>
      </div>

      <div class="admin-list">
        ${scenes
          .map(
            (sc) => `
              <div class="panel-card admin-slide-card">
                <div class="admin-skin-row">
                  ${
                    sc.media_type === 'video'
                      ? `<video src="${escapeAttr(sc.media_url)}" class="bag-thumb" muted loop playsinline></video>`
                      : `<img src="${escapeAttr(sc.media_url)}" alt="${escapeAttr(sc.title)}" class="bag-thumb" />`
                  }
                  <form method="POST" action="/admin/scenes/update" class="admin-inline-grid">
                    <input type="hidden" name="sceneId" value="${sc.id}" />
                    <label><span>Title</span><input type="text" name="title" value="${escapeAttr(sc.title)}" /></label>
                    <label><span>Caption</span><input type="text" name="caption" value="${escapeAttr(sc.caption)}" /></label>
                    <label><span>Order</span><input type="number" name="sortOrder" value="${sc.sort_order}" /></label>
                    <div class="admin-btn-col"><button type="submit" class="btn btn-primary btn-sm">Save Slide</button></div>
                  </form>
                  <form method="POST" action="/admin/scenes/replace" enctype="multipart/form-data" class="inline-upload">
                    <input type="hidden" name="sceneId" value="${sc.id}" />
                    <input type="file" name="mediaFile" accept=".jpg,.jpeg,.png,.webp,.mp4,.webm" required />
                    <button type="submit" class="btn btn-outline btn-sm">Replace Media</button>
                  </form>
                  <div class="inline-actions">
                    <form method="POST" action="/admin/scenes/toggle">
                      <input type="hidden" name="sceneId" value="${sc.id}" />
                      <button type="submit" class="btn-chip">${sc.active ? 'Hide Slide' : 'Show Slide'}</button>
                    </form>
                    ${renderSafeDeleteForm('/admin/scenes/delete', 'sceneId', sc.id, 'Delete', `Permanently delete slide "${sc.title}"?`)}
                  </div>
                </div>
              </div>
            `,
          )
          .join('')}
      </div>
      ${paginationHtml}
    `;
  } else if (activeTab === 'copy') {
    const mottos = getMottoLines(settings);
    tabBody = `
      <form method="POST" action="/admin/copy/update" class="panel-card">
        <h2>Homepage Copy, Mottos, Scrolling Ticker &amp; Fonts</h2>
        <label><span>Hero Headline</span><input type="text" name="heroHeadline" value="${escapeAttr(settings.hero_headline)}" required /></label>
        <label><span>Hero Subcopy</span><textarea name="heroSubcopy" rows="2" required>${escapeHtml(settings.hero_subcopy)}</textarea></label>

        <div class="two-col">
          <label><span>Motto 1</span><input type="text" name="motto1" value="${escapeAttr(mottos[0] || '')}" /></label>
          <label><span>Motto 2</span><input type="text" name="motto2" value="${escapeAttr(mottos[1] || '')}" /></label>
        </div>
        <div class="two-col">
          <label><span>Motto 3</span><input type="text" name="motto3" value="${escapeAttr(mottos[2] || '')}" /></label>
          <label><span>Motto 4</span><input type="text" name="motto4" value="${escapeAttr(mottos[3] || '')}" /></label>
        </div>

        <label><span>Protection Section Headline</span><input type="text" name="protectionHeadline" value="${escapeAttr(settings.protection_headline)}" /></label>
        <label><span>Protection Section Subcopy</span><input type="text" name="protectionSubcopy" value="${escapeAttr(settings.protection_subcopy)}" /></label>

        <div class="panel-inset">
          <label class="filter-check">
            <input type="checkbox" name="tickerEnabled" value="1" ${settings.ticker_enabled === '1' ? 'checked' : ''} />
            <span>Show Scrolling Bar (only your exact statement scrolls)</span>
          </label>
          <label><span>Scrolling Statement</span><input type="text" name="tickerText" value="${escapeAttr(settings.ticker_text)}" /></label>
        </div>

        <label>
          <span>Font Preset</span>
          <select name="fontPreset">
            <option value="obsidian-sans" ${settings.font_preset === 'obsidian-sans' ? 'selected' : ''}>Obsidian Geometric Sans</option>
            <option value="editorial-serif" ${settings.font_preset === 'editorial-serif' ? 'selected' : ''}>Editorial Luxury Serif</option>
            <option value="technical-mono" ${settings.font_preset === 'technical-mono' ? 'selected' : ''}>Technical Hardware Mono</option>
            <option value="clean-system" ${settings.font_preset === 'clean-system' ? 'selected' : ''}>Clean System Minimal</option>
          </select>
        </label>

        <label><span>Footer Disclosure &amp; Non-Affiliation Text</span><textarea name="footerDisclaimer" rows="3">${escapeHtml(settings.footer_disclaimer)}</textarea></label>
        <button type="submit" class="btn btn-primary">Save Storefront Copy &amp; Typography</button>
      </form>
    `;
  } else {
    tabBody = `
      <div class="account-layout">
        <form method="POST" action="/admin/settings/update" class="panel-card">
          <h2>Commercial Identity &amp; Brand Settings</h2>
          <div class="two-col">
            <label><span>Brand Name</span><input type="text" name="brandName" value="${escapeAttr(settings.brand_name)}" required /></label>
            <label><span>Tagline</span><input type="text" name="brandTagline" value="${escapeAttr(settings.brand_tagline)}" required /></label>
          </div>
          <div class="two-col">
            <label><span>Domain Preference</span><input type="text" name="domainPreference" value="${escapeAttr(settings.domain_preference)}" /></label>
            <label><span>Operating Country</span><input type="text" name="operatingCountry" value="${escapeAttr(settings.operating_country)}" /></label>
          </div>
          <div class="two-col">
            <label><span>Currency Symbol</span><input type="text" name="currencySymbol" value="${escapeAttr(settings.currency_symbol)}" required /></label>
            <label><span>Currency Code</span><input type="text" name="currencyCode" value="${escapeAttr(settings.currency_code)}" required /></label>
          </div>
          <label><span>Legal Entity Name</span><input type="text" name="legalEntity" value="${escapeAttr(settings.legal_entity)}" /></label>
          <label><span>Designated Signer</span><input type="text" name="legalSigner" value="${escapeAttr(settings.legal_signer)}" /></label>
          <label><span>Tax Treatment Note</span><input type="text" name="taxNote" value="${escapeAttr(settings.tax_note)}" /></label>
          <label><span>Support Email</span><input type="email" name="supportEmail" value="${escapeAttr(settings.support_email)}" required /></label>
          <button type="submit" class="btn btn-primary">Save Brand Settings</button>
        </form>

        <div>
          <form method="POST" action="/admin/password" class="panel-card">
            <h2>Change Owner Password</h2>
            <label><span>Current Password</span><input type="password" name="currentPassword" required /></label>
            <label><span>New Password (min 10 chars)</span><input type="password" name="newPassword" minlength="10" required /></label>
            <button type="submit" class="btn btn-outline btn-full">Update Owner Password</button>
          </form>

          <div class="panel-card mt-20">
            <h2>One-Click SQLite Backup</h2>
            <p class="muted">Runs WAL checkpoint and downloads a clean snapshot of orders, skins, settings, and asset grants.</p>
            <a href="/admin/backup" class="btn btn-primary btn-full">Download Backup (.sqlite)</a>
          </div>
        </div>
      </div>
    `;
  }

  return `
    <section class="admin-section">
      <div class="container">
        <div class="section-header">
          <div>
            <span class="section-eyebrow">NO-CODE OWNER CMS</span>
            <h1 class="page-title">${escapeHtml(settings.brand_name)} Dashboard</h1>
          </div>
          ${topActionsHtml}
        </div>

        ${kpiBarHtml}

        <div class="admin-tab-bar mb-16">${tabNav}</div>

        ${
          ownerMustChangePassword
            ? `<div class="alert-banner"><strong>Action Required Before Launch:</strong> Default owner password is still active. Update it in Tab 6 before exposing publicly.</div>`
            : ''
        }
        ${flashMessage ? `<div class="alert-banner">${escapeHtml(flashMessage)}</div>` : ''}
        ${errorMessage ? `<div class="alert-banner is-error">${escapeHtml(errorMessage)}</div>` : ''}

        ${tabBody}
      </div>
    </section>
  `;
}
