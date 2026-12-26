import type { StoreSettings } from '../db/visibility.ts';
import { escapeAttr, escapeHtml, formatMoney } from '../utils/html.ts';

export interface BagDisplayItem {
  sku: string;
  skinSlug: string;
  skinName: string;
  skinFinish: string;
  deviceName: string;
  coverage: string;
  priceCents: number;
  qty: number;
  maxStock: number;
  thumbUrl: string;
}

export interface OrderRecord {
  order_code: string;
  customer_name: string;
  customer_email: string;
  shipping_address: string;
  city: string;
  postal_code: string;
  items_json: string;
  subtotal_cents: number;
  shipping_cents: number;
  total_cents: number;
  status: 'Pending' | 'Packed' | 'Shipped' | 'Delivered' | 'Cancelled';
  courier_name: string;
  tracking_id: string;
  tracking_url: string;
  created_at: string;
}

export interface ClaimRecord {
  claim_code: string;
  order_code: string;
  sku: string;
  customer_name: string;
  customer_email: string;
  claim_type: string;
  message: string;
  status: string;
  owner_reply: string;
  replacement_tracking_id: string;
  created_at: string;
}

const ORDER_STEPS = ['Pending', 'Packed', 'Shipped', 'Delivered'] as const;
const STEP_LABELS: Record<string, string> = {
  Pending: 'Order Placed',
  Packed: 'Packed',
  Shipped: 'Shipped',
  Delivered: 'Delivered',
};

export function renderOrderCard(order: OrderRecord, sym: string): string {
  let items: { skinName: string; deviceName: string; sku: string; qty: number; price_cents: number }[] = [];
  try {
    items = JSON.parse(order.items_json);
  } catch {
    items = [];
  }

  const activeIdx = ORDER_STEPS.indexOf(order.status as (typeof ORDER_STEPS)[number]);
  const trackerHtml =
    order.status === 'Cancelled'
      ? `<div class="order-cancelled">Order Status: Cancelled</div>`
      : `<ol class="progress-steps" aria-label="Order progress">
           ${ORDER_STEPS.map((st, idx) => {
             const cls = idx <= activeIdx ? 'is-done' : '';
             return `<li class="${cls}"><span>${idx + 1}</span><strong>${STEP_LABELS[st]}</strong></li>`;
           }).join('')}
         </ol>`;

  return `
    <article class="account-card">
      <div class="account-card-head">
        <div>
          <strong>${escapeHtml(order.order_code)}</strong>
          <span class="muted">Placed ${escapeHtml(order.created_at.slice(0, 10))}</span>
        </div>
        <span class="status-badge">${escapeHtml(order.status)}</span>
      </div>

      ${trackerHtml}

      <div class="order-tracking-box">
        <div><span>Courier:</span> <strong>${escapeHtml(order.courier_name || 'Pending dispatch')}</strong></div>
        <div>
          <span>Tracking ID:</span>
          <code id="trk-${escapeAttr(order.order_code)}">${escapeHtml(order.tracking_id || 'Assigned on shipment')}</code>
          ${
            order.tracking_id
              ? `<button type="button" class="btn-chip" data-copy-text="${escapeAttr(order.tracking_id)}">Copy</button>`
              : ''
          }
        </div>
        ${
          order.tracking_url
            ? `<div><a href="${escapeAttr(order.tracking_url)}" target="_blank" rel="noopener noreferrer" class="link-cyan">Open Carrier Tracking &rarr;</a></div>`
            : ''
        }
      </div>

      <ul class="order-items-list">
        ${items
          .map(
            (i) =>
              `<li><span>${escapeHtml(i.skinName)} — ${escapeHtml(i.deviceName)} (<code>${escapeHtml(i.sku)}</code>) &times; ${i.qty}</span><strong>${escapeHtml(formatMoney(i.price_cents * i.qty, sym))}</strong></li>`,
          )
          .join('')}
      </ul>

      <div class="account-card-foot">
        <span>Ship to: ${escapeHtml(order.shipping_address)}, ${escapeHtml(order.city)} ${escapeHtml(order.postal_code)}</span>
        <strong>Total: ${escapeHtml(formatMoney(order.total_cents, sym))}</strong>
      </div>
    </article>
  `;
}

export function renderAccountPage(params: {
  settings: StoreSettings;
  user: { id: number; email: string; name: string; role: string } | null;
  orders: OrderRecord[];
  claims: ClaimRecord[];
  guestLookupOrder?: OrderRecord | null;
  guestLookupError?: string;
  flashMessage?: string;
  errorMessage?: string;
}): string {
  const { settings, user, orders, claims, guestLookupOrder, guestLookupError, flashMessage, errorMessage } = params;
  const sym = settings.currency_symbol;

  if (!user || user.role !== 'customer') {
    return `
      <section class="account-section">
        <div class="container">
          <div class="section-header">
            <div>
              <span class="section-eyebrow">CUSTOMER PORTAL &amp; ORDER TRACKING</span>
              <h1 class="page-title">Sign In or Check Order Status</h1>
            </div>
            <p class="section-sub">View order progress, courier tracking numbers, and replacement claims.</p>
          </div>

          ${flashMessage ? `<div class="alert-banner">${escapeHtml(flashMessage)}</div>` : ''}
          ${errorMessage ? `<div class="alert-banner is-error">${escapeHtml(errorMessage)}</div>` : ''}

          <div class="account-auth-grid">
            <form method="POST" action="/account/login" class="panel-card">
              <h2>Customer Sign In</h2>
              <label><span>Email</span><input type="email" name="email" required placeholder="alex@example.com" /></label>
              <label><span>Password</span><input type="password" name="password" required /></label>
              <button type="submit" class="btn btn-primary btn-full">Sign In</button>
              <p class="form-hint">Preview demo customer: <code>alex@example.com</code> / <code>customer-demo-local</code></p>
            </form>

            <form method="POST" action="/account/register" class="panel-card">
              <h2>Create Customer Account</h2>
              <label><span>Full Name</span><input type="text" name="name" required placeholder="Jordan Lee" /></label>
              <label><span>Email</span><input type="email" name="email" required placeholder="jordan@example.com" /></label>
              <label><span>Password (min 8 chars)</span><input type="password" name="password" minlength="8" required /></label>
              <button type="submit" class="btn btn-outline btn-full">Create Account</button>
            </form>

            <form method="POST" action="/account/lookup" class="panel-card">
              <h2>Guest Order Lookup</h2>
              <p class="muted">Requires both Order ID and the checkout email address.</p>
              <label><span>Order ID</span><input type="text" name="orderCode" required placeholder="ORD-SF-1001" /></label>
              <label><span>Checkout Email</span><input type="email" name="email" required placeholder="alex@example.com" /></label>
              <button type="submit" class="btn btn-outline btn-full">Find Order</button>
              ${guestLookupError ? `<p class="error-text">${escapeHtml(guestLookupError)}</p>` : ''}
            </form>
          </div>

          ${guestLookupOrder ? `<div class="lookup-result">${renderOrderCard(guestLookupOrder, sym)}</div>` : ''}
        </div>
      </section>
    `;
  }

  return `
    <section class="account-section">
      <div class="container">
        <div class="section-header">
          <div>
            <span class="section-eyebrow">SIGNED IN AS ${escapeHtml(user.email)}</span>
            <h1 class="page-title">My Orders &amp; Claims</h1>
          </div>
          <form method="POST" action="/account/logout">
            <button type="submit" class="btn btn-outline btn-sm">Sign Out</button>
          </form>
        </div>

        ${flashMessage ? `<div class="alert-banner">${escapeHtml(flashMessage)}</div>` : ''}
        ${errorMessage ? `<div class="alert-banner is-error">${escapeHtml(errorMessage)}</div>` : ''}

        <div class="account-layout">
          <div>
            <h2>Order History &amp; Tracking</h2>
            ${
              orders.length > 0
                ? orders.map((o) => renderOrderCard(o, sym)).join('')
                : `<div class="panel-card"><p class="muted">No orders yet. <a href="/shop" class="link-cyan">Browse skins &rarr;</a></p></div>`
            }
          </div>

          <div>
            <h2>Claims &amp; Support Tickets</h2>
            ${
              claims.length > 0
                ? claims
                    .map(
                      (c) => `
                        <article class="account-card">
                          <div class="account-card-head">
                            <strong>${escapeHtml(c.claim_code)} · ${escapeHtml(c.claim_type)}</strong>
                            <span class="status-badge">${escapeHtml(c.status)}</span>
                          </div>
                          ${c.sku ? `<div class="muted">SKU: <code>${escapeHtml(c.sku)}</code></div>` : ''}
                          <p>${escapeHtml(c.message)}</p>
                          ${
                            c.owner_reply
                              ? `<div class="reply-box"><strong>Owner Reply:</strong> ${escapeHtml(c.owner_reply)}</div>`
                              : `<div class="muted">Awaiting owner review.</div>`
                          }
                          ${
                            c.replacement_tracking_id
                              ? `<div class="muted">Replacement Tracking: <code>${escapeHtml(c.replacement_tracking_id)}</code></div>`
                              : ''
                          }
                        </article>
                      `,
                    )
                    .join('')
                : `<div class="panel-card"><p class="muted">No open support claims.</p></div>`
            }

            <form method="POST" action="/support/submit" class="panel-card">
              <h3>Submit Claim or Fit Question</h3>
              <label><span>Order ID (optional)</span><input type="text" name="orderCode" placeholder="ORD-SF-1001" /></label>
              <label><span>SKU (optional)</span><input type="text" name="sku" placeholder="SF-CF01-IPHONE16" /></label>
              <label>
                <span>Topic</span>
                <select name="claimType">
                  <option value="Miscut / Defect">Miscut / Transit Defect</option>
                  <option value="Missing Item">Missing Item</option>
                  <option value="Replacement Claim">Replacement Claim</option>
                  <option value="Fit Question">Fit Question</option>
                </select>
              </label>
              <label><span>Details</span><textarea name="message" rows="3" required placeholder="Describe what happened..."></textarea></label>
              <button type="submit" class="btn btn-primary btn-full">Submit Claim</button>
            </form>
          </div>
        </div>
      </div>
    </section>
  `;
}

export function renderSupportPage(params: {
  user: { name: string; email: string } | null;
  flashMessage?: string;
  errorMessage?: string;
  prefillSku?: string;
}): string {
  const { user, flashMessage, errorMessage, prefillSku } = params;
  return `
    <section class="account-section">
      <div class="container narrow-container">
        <span class="section-eyebrow">CLAIMS, MISCUTS &amp; FIT SUPPORT</span>
        <h1 class="page-title">Customer Support &amp; Claims</h1>
        <p class="section-sub">Report a miscut, transit defect, missing item, or ask a compatibility question—even for held or discontinued SKUs.</p>

        ${flashMessage ? `<div class="alert-banner">${escapeHtml(flashMessage)}</div>` : ''}
        ${errorMessage ? `<div class="alert-banner is-error">${escapeHtml(errorMessage)}</div>` : ''}

        <form method="POST" action="/support/submit" class="panel-card">
          <label><span>Your Name</span><input type="text" name="customerName" required value="${escapeAttr(user?.name || '')}" /></label>
          <label><span>Email Address</span><input type="email" name="customerEmail" required value="${escapeAttr(user?.email || '')}" /></label>
          <label><span>Order ID (optional)</span><input type="text" name="orderCode" placeholder="ORD-SF-..." /></label>
          <label><span>SKU (optional)</span><input type="text" name="sku" value="${escapeAttr(prefillSku || '')}" placeholder="SF-CF01-IPHONE16" /></label>
          <label>
            <span>Request Type</span>
            <select name="claimType">
              <option value="Miscut / Defect">Miscut / Transit Defect</option>
              <option value="Missing Item">Missing Item</option>
              <option value="Replacement Claim">Replacement Claim</option>
              <option value="Fit Question">Fit Question</option>
            </select>
          </label>
          <label><span>Message</span><textarea name="message" rows="4" required placeholder="Tell us your device model, order number, or issue..."></textarea></label>
          <button type="submit" class="btn btn-primary btn-full">Submit Request</button>
          <p class="form-hint">Local preview mode records your ticket directly in the store inbox without sending external emails.</p>
        </form>
      </div>
    </section>
  `;
}

export function renderBagPage(params: {
  settings: StoreSettings;
  items: BagDisplayItem[];
  notices: string[];
}): string {
  const { settings, items, notices } = params;
  const sym = settings.currency_symbol;
  const subtotal = items.reduce((s, i) => s + i.priceCents * i.qty, 0);

  return `
    <section class="account-section">
      <div class="container">
        <div class="section-header">
          <div>
            <span class="section-eyebrow">SHOPPING CART</span>
            <h1 class="page-title">Your Cart</h1>
          </div>
          <a href="/shop" class="btn btn-outline btn-sm">Continue Shopping</a>
        </div>

        ${notices.map((n) => `<div class="alert-banner">${escapeHtml(n)}</div>`).join('')}

        ${
          items.length === 0
            ? `<div class="empty-state">
                 <h3>Your cart is empty</h3>
                 <p>Pick a skin style and choose your exact device model across 5 hardware categories.</p>
                 <a href="/shop" class="btn btn-primary btn-sm">Browse All Styles</a>
               </div>`
            : `<div class="bag-layout">
                 <div class="bag-list">
                   ${items
                     .map(
                       (item) => `
                         <article class="bag-row">
                           <img src="${escapeAttr(item.thumbUrl)}" alt="${escapeAttr(item.skinName)}" class="bag-thumb" />
                           <div class="bag-info">
                             <h3><a href="/skins/${escapeAttr(item.skinSlug)}">${escapeHtml(item.skinName)}</a></h3>
                             <p>${escapeHtml(item.deviceName)} · ${escapeHtml(item.skinFinish)} · <code>${escapeHtml(item.sku)}</code></p>
                             <small>${escapeHtml(item.coverage)}</small>
                           </div>
                           <form method="POST" action="/bag/update" class="bag-qty-form">
                             <input type="hidden" name="sku" value="${escapeAttr(item.sku)}" />
                             <input type="number" name="qty" min="0" max="${item.maxStock}" value="${item.qty}" aria-label="Quantity for ${escapeAttr(item.sku)}" />
                             <button type="submit" class="btn btn-outline btn-sm">Update</button>
                           </form>
                           <div class="bag-line-price">${escapeHtml(formatMoney(item.priceCents * item.qty, sym))}</div>
                         </article>
                       `,
                     )
                     .join('')}
                 </div>

                 <aside class="panel-card bag-summary">
                   <h2>Order Summary</h2>
                   <div class="summary-row"><span>Subtotal</span><strong>${escapeHtml(formatMoney(subtotal, sym))}</strong></div>
                   <div class="summary-row"><span>Standard Shipping</span><span>Free (Preview)</span></div>
                   <div class="summary-row is-total"><span>Total</span><strong>${escapeHtml(formatMoney(subtotal, sym))}</strong></div>
                   <a href="/checkout" class="btn btn-primary btn-full">Proceed to Checkout &rarr;</a>
                 </aside>
               </div>`
        }
      </div>
    </section>
  `;
}

export function renderSavedPage(): string {
  return `
    <section class="account-section">
      <div class="container">
        <div class="section-header">
          <div>
            <span class="section-eyebrow">LOCAL WISHLIST</span>
            <h1 class="page-title">Saved Skin Looks</h1>
          </div>
          <a href="/shop" class="btn btn-outline btn-sm">Browse More Styles</a>
        </div>
        <div id="savedContainer" class="styles-grid">
          <div class="panel-card"><p class="muted">Loading your saved skins from browser storage...</p></div>
        </div>
        <noscript>
          <div class="panel-card"><p>Saved looks use browser localStorage. Browse or add skins directly on <a href="/shop" class="link-cyan">/shop</a>.</p></div>
        </noscript>
      </div>
    </section>
  `;
}

export function renderCheckoutPage(params: {
  settings: StoreSettings;
  items: BagDisplayItem[];
  user: { name: string; email: string } | null;
  errorMessage?: string;
  confirmedOrder?: OrderRecord | null;
}): string {
  const { settings, items, user, errorMessage, confirmedOrder } = params;
  const sym = settings.currency_symbol;

  if (confirmedOrder) {
    return `
      <section class="account-section">
        <div class="container narrow-container">
          <div class="alert-banner">LOCAL PREVIEW — NO REAL PAYMENT CHARGED</div>
          <h1 class="page-title">Order Confirmed</h1>
          <p class="section-sub">Your preview order is recorded locally in SQLite. Track shipment updates anytime inside <a href="/account" class="link-cyan">My Orders</a>.</p>
          ${renderOrderCard(confirmedOrder, sym)}
          <div class="mt-20">
            <a href="/shop" class="btn btn-primary">Continue Shopping</a>
            <a href="/account" class="btn btn-outline">View My Orders</a>
          </div>
        </div>
      </section>
    `;
  }

  const subtotal = items.reduce((s, i) => s + i.priceCents * i.qty, 0);

  return `
    <section class="account-section">
      <div class="container">
        <div class="alert-banner">LOCAL PREVIEW — NO REAL PAYMENT CHARGED</div>
        <h1 class="page-title">Preview Checkout</h1>
        ${errorMessage ? `<div class="alert-banner is-error">${escapeHtml(errorMessage)}</div>` : ''}

        ${
          items.length === 0
            ? `<div class="empty-state"><h3>Your cart is empty</h3><a href="/shop" class="btn btn-primary btn-sm">Browse All Styles</a></div>`
            : `<form method="POST" action="/checkout" class="checkout-grid">
                 <div class="panel-card">
                   <h2>Shipping Details</h2>
                   <label><span>Full Name</span><input type="text" name="customerName" required value="${escapeAttr(user?.name || '')}" /></label>
                   <label><span>Email Address</span><input type="email" name="customerEmail" required value="${escapeAttr(user?.email || '')}" /></label>
                   <label><span>Street Address</span><input type="text" name="shippingAddress" required /></label>
                   <div class="two-col">
                     <label><span>City</span><input type="text" name="city" required /></label>
                     <label><span>Postal Code</span><input type="text" name="postalCode" required /></label>
                   </div>
                   <p class="form-hint">No credit cards, CVVs, or identity documents are collected in preview mode.</p>
                 </div>

                 <div class="panel-card">
                   <h2>Order Summary</h2>
                   <ul class="order-items-list">
                     ${items
                       .map(
                         (i) =>
                           `<li><span>${escapeHtml(i.skinName)} (${escapeHtml(i.deviceName)}) &times; ${i.qty}</span><strong>${escapeHtml(formatMoney(i.priceCents * i.qty, sym))}</strong></li>`,
                       )
                       .join('')}
                   </ul>
                   <div class="summary-row is-total"><span>Total</span><strong>${escapeHtml(formatMoney(subtotal, sym))}</strong></div>
                   <button type="submit" class="btn btn-primary btn-full">Place Preview Order</button>
                 </div>
               </form>`
        }
      </div>
    </section>
  `;
}
