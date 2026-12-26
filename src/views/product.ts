import { CATEGORY_DEFINITIONS, SHEET_CATEGORIES, type SkinSummary, type VariantDetail } from '../db/catalog.ts';
import type { StoreSettings } from '../db/visibility.ts';
import { escapeAttr, escapeHtml, formatMoney } from '../utils/html.ts';

function groupVariantsByCategory(variants: VariantDetail[]) {
  const map = new Map<string, VariantDetail[]>();
  for (const cat of CATEGORY_DEFINITIONS) {
    map.set(cat.id, []);
  }
  for (const v of variants) {
    const arr = map.get(v.category_id);
    if (arr) arr.push(v);
  }
  return map;
}

export function renderMockupStageHtml(params: {
  skin: SkinSummary;
  selectedVariant: VariantDetail;
}): string {
  const { skin, selectedVariant } = params;
  const wrapUrl = skin.design_image_url || skin.sample_image_url;

  return `
    <div class="product-viewer-card">
      <div class="viewer-tabs" role="tablist" aria-label="Mockup view modes">
        <button type="button" class="btn-chip is-active" data-viewer-tab="3d" role="tab" aria-selected="true">3D Interactive</button>
        <button type="button" class="btn-chip" data-viewer-tab="sample" role="tab" aria-selected="false">Sample Photo &amp; 2× Zoom</button>
        <button type="button" class="btn-chip" id="peelCornerBtn" aria-pressed="false">Peel Test Reveal</button>
        <button type="button" class="btn-chip" id="fullscreenStageBtn">Fullscreen</button>
      </div>

      <div class="viewer-panel" data-viewer-panel="3d">
        <div
          class="stage-3d"
          id="stage3d"
          tabindex="0"
          role="application"
          aria-label="Interactive 3D device skin preview. Drag or use arrow keys to rotate."
          data-mockup-type="${escapeAttr(selectedVariant.mockup_type)}"
          data-wrap-url="${escapeAttr(wrapUrl)}"
          data-swatch-hex="${escapeAttr(skin.swatch_hex)}"
          data-accent-hex="${escapeAttr(skin.accent_hex)}"
          data-product-kind="${escapeAttr(skin.product_kind)}"
          data-sheet-category="${escapeAttr(skin.sheet_category)}"
        >
          <div class="stage-orbit-rings" aria-hidden="true">
            <span class="orbit-ring r1"></span>
            <span class="orbit-ring r2"></span>
            <span class="orbit-pedestal"></span>
          </div>
          <div class="device-3d-shell is-${escapeAttr(selectedVariant.mockup_type)} finish-${escapeAttr(skin.sheet_category || 'roll')}" id="device3dShell">
            <div class="device-face face-front" style="--wrap-img:url('${escapeAttr(wrapUrl)}'); --swatch:${escapeAttr(skin.swatch_hex)}; --accent:${escapeAttr(skin.accent_hex)}">
              <div class="peel-underlay" aria-hidden="true"><span>SPOTLESS OEM METAL · ZERO RESIDUE</span></div>
              <div class="hw-camera-island" aria-hidden="true"><span></span><span></span><span></span></div>
              <div class="hw-magsafe-ring" aria-hidden="true"></div>
              <div class="hw-apple-emblem" aria-hidden="true"></div>
              <div class="hw-ps-spine" aria-hidden="true"><span>PS5</span></div>
              <div class="device-hardware-detail" id="deviceHardwareDetail">
                <span class="device-label-overlay">${escapeHtml(selectedVariant.device_short_name)}</span>
              </div>
              <div class="peel-flap-corner" aria-hidden="true"></div>
            </div>
            <div class="device-face face-back" style="--wrap-img:url('${escapeAttr(wrapUrl)}'); --swatch:${escapeAttr(skin.swatch_hex)}; --accent:${escapeAttr(skin.accent_hex)}">
              <div class="front-screen-glass" aria-hidden="true"><span class="dynamic-island"></span></div>
            </div>
            <div class="device-face face-left"></div>
            <div class="device-face face-right"></div>
            <div class="device-face face-top"></div>
            <div class="device-face face-bottom"></div>
          </div>
        </div>

        <div class="stage-controls-row">
          <div class="preset-btns" role="group" aria-label="3D Angle Presets">
            <button type="button" class="btn-chip" data-angle="back">Back</button>
            <button type="button" class="btn-chip" data-angle="three-quarter">3/4 Angle</button>
            <button type="button" class="btn-chip" data-angle="side">Side Edge</button>
            <button type="button" class="btn-chip" data-angle="front">Front</button>
          </div>
          <div class="zoom-btns" role="group" aria-label="3D Zoom Controls">
            <button type="button" class="btn-chip" id="zoomOutBtn" aria-label="Zoom out">&minus;</button>
            <button type="button" class="btn-chip" id="zoomResetBtn">Reset</button>
            <button type="button" class="btn-chip" id="zoomInBtn" aria-label="Zoom in">+</button>
          </div>
        </div>
        <div class="stage-hint">Drag inside stage or press arrow keys to rotate 360° &middot; <span id="stageReadout">Back 0°</span></div>
      </div>

      <div class="viewer-panel" data-viewer-panel="sample" hidden>
        <div class="sample-zoom-frame" id="sampleZoomFrame">
          <img src="${escapeAttr(wrapUrl)}" alt="${escapeAttr(skin.name)} closeup texture" id="sampleZoomImg" />
        </div>
        <div class="stage-controls-row">
          <button type="button" class="btn-chip" id="toggle2xZoomBtn" aria-pressed="false">Toggle 2× Close-Up Pan</button>
          <span class="stage-hint">Move cursor across sample when zoomed</span>
        </div>
      </div>
    </div>
  `;
}

export function renderProductDetailPage(params: {
  settings: StoreSettings;
  skin: SkinSummary;
  variants: VariantDetail[];
  selectedVariant: VariantDetail;
  flashMessage?: string;
}): string {
  const { settings, skin, variants, selectedVariant, flashMessage } = params;
  const grouped = groupVariantsByCategory(variants);
  const sym = settings.currency_symbol;

  const optgroupsHtml = CATEGORY_DEFINITIONS.map((cat) => {
    const list = grouped.get(cat.id) || [];
    if (list.length === 0) return '';
    const options = list
      .map((v) => {
        const stockLabel = v.stock > 0 ? `${v.stock} in stock` : 'Out of stock';
        const priceText = formatMoney(v.price_cents, sym);
        return `<option value="${escapeAttr(v.sku)}" ${v.sku === selectedVariant.sku ? 'selected' : ''} data-device-name="${escapeAttr(v.device_name)}" data-category="${escapeAttr(v.category_label)}" data-mockup="${escapeAttr(v.mockup_type)}" data-price="${escapeAttr(priceText)}" data-stock="${v.stock}" data-dimensions="${escapeAttr(v.dimensions)}" data-coverage="${escapeAttr(v.coverage)}">${escapeHtml(v.device_name)} — ${escapeHtml(priceText)} (${escapeHtml(stockLabel)})</option>`;
      })
      .join('');
    return `<optgroup label="${escapeAttr(cat.name)}">${options}</optgroup>`;
  }).join('');

  const sheetCatMeta = SHEET_CATEGORIES.find((c) => c.id === skin.sheet_category);
  const kindBadge = skin.product_kind === 'printed_sheet'
    ? `Printed Sheet${sheetCatMeta ? ` · ${sheetCatMeta.name}` : ''}`
    : 'Vinyl Roll · Architectural';

  return `
    <section class="product-section">
      <div class="container">
        <div class="breadcrumb-bar">
          <a href="/shop" id="backToCatalogLink" class="link-muted">&larr; Back to All Styles</a>
          <span>/</span>
          <span>${escapeHtml(kindBadge)}</span>
          <span>/</span>
          <strong>${escapeHtml(skin.name)}</strong>
        </div>

        ${flashMessage ? `<div class="alert-banner">${escapeHtml(flashMessage)}</div>` : ''}

        <div class="product-detail-grid">
          ${renderMockupStageHtml({ skin, selectedVariant })}

          <div class="product-info-col">
            <span class="section-eyebrow">${escapeHtml(skin.code)} · ${escapeHtml(kindBadge)} · ${escapeHtml(skin.finish)}</span>
            <h1 class="page-title">${escapeHtml(skin.name)}</h1>
            <p class="product-tagline">${escapeHtml(skin.tagline)}</p>
            <p class="product-desc">${escapeHtml(skin.description)}</p>

            <form method="GET" action="/skins/${escapeAttr(skin.slug)}" class="device-select-form" id="deviceSelectForm">
              <label for="variantSelect" class="config-label">SELECT YOUR DEVICE (PHONES · LAPTOPS · PS5)</label>
              <div class="select-row">
                <select id="variantSelect" name="variant" class="device-select">
                  ${optgroupsHtml}
                </select>
                <noscript>
                  <button type="submit" class="btn btn-outline btn-sm">Update Device</button>
                </noscript>
              </div>
            </form>

            <div class="variant-meta-box">
              <div class="meta-row">
                <span>Price</span>
                <strong id="livePrice">${escapeHtml(formatMoney(selectedVariant.price_cents, sym))}</strong>
              </div>
              <div class="meta-row">
                <span>SKU</span>
                <code id="liveSku">${escapeHtml(selectedVariant.sku)}</code>
              </div>
              <div class="meta-row">
                <span>Availability</span>
                <span id="liveStock">${selectedVariant.stock > 0 ? `In stock (${selectedVariant.stock} ready)` : 'Out of stock'}</span>
              </div>
              <div class="meta-row">
                <span>Dimensions</span>
                <span id="liveDimensions">${escapeHtml(selectedVariant.dimensions)}</span>
              </div>
              <div class="meta-row">
                <span>Coverage</span>
                <span id="liveCoverage">${escapeHtml(selectedVariant.coverage)}</span>
              </div>
            </div>

            <form method="POST" action="/bag/add" class="add-bag-form" id="addToBagForm">
              <input type="hidden" name="sku" id="bagSkuInput" value="${escapeAttr(selectedVariant.sku)}" />
              <div class="qty-cta-row">
                <label class="qty-box">
                  <span>Qty</span>
                  <input type="number" name="qty" min="1" max="10" value="1" />
                </label>
                <button type="submit" class="btn btn-primary" id="addBagBtn" ${selectedVariant.stock <= 0 ? 'disabled' : ''}>
                  ${selectedVariant.stock > 0 ? 'Add to Cart' : 'Out of Stock'}
                </button>
                <button
                  type="button"
                  class="btn btn-outline"
                  data-save-skin="${skin.id}"
                  data-skin-slug="${escapeAttr(skin.slug)}"
                  aria-pressed="false"
                >Save</button>
              </div>
            </form>

            <div class="protection-note">
              <strong>Surface Armor &amp; Clean Peel:</strong> Protects against daily micro-scratches, scuffs, and dust—then peels off residue-free to preserve resale value. Not a drop-proof impact case.
            </div>
            <p class="compat-note">
              Compatibility notice: Referenced device names are trademarks of their respective owners and are used solely to indicate precision fit.
            </p>
          </div>
        </div>
      </div>
    </section>
  `;
}
