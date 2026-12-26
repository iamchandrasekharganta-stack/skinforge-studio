import {
  CATEGORY_DEFINITIONS,
  SHEET_CATEGORIES,
  type ActiveDeviceOption,
  type SceneItem,
  type SkinSummary,
  type WorkbenchSkinItem,
} from '../db/catalog.ts';
import { getMottoLines, type StoreSettings } from '../db/visibility.ts';
import { escapeAttr, escapeHtml, formatMoney } from '../utils/html.ts';

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function renderScenesBlock(scenes: SceneItem[]): string {
  if (scenes.length === 0) return '';
  const slidesHtml = scenes
    .map((sc, idx) => {
      const hiddenAttr = idx === 0 ? '' : 'hidden';
      const media =
        sc.media_type === 'video'
          ? `<video src="${escapeAttr(sc.media_url)}" autoplay loop muted playsinline preload="metadata" aria-label="${escapeAttr(sc.title)}"></video>`
          : `<img src="${escapeAttr(sc.media_url)}" alt="${escapeAttr(sc.caption)}" ${idx === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" width="880" height="660" />`;
      return `
        <figure class="hero-slide ${idx === 0 ? 'is-active' : ''}" data-slide-index="${idx}" ${hiddenAttr}>
          ${media}
          <figcaption class="slide-caption">
            <div>
              <strong>${escapeHtml(sc.title)}</strong>
              <span>${escapeHtml(sc.caption)}</span>
            </div>
            <a href="/shop?category=${encodeURIComponent(sc.category_id)}" class="btn btn-primary btn-sm">Shop &rarr;</a>
          </figcaption>
        </figure>
      `;
    })
    .join('');

  const controlsHtml =
    scenes.length > 1
      ? `<div class="slide-controls">
           <button type="button" class="btn-chip" id="prevSlideBtn" aria-label="Previous slide">&lsaquo; Prev</button>
           <span class="slide-counter" id="slideCounter">1 / ${scenes.length}</span>
           <button type="button" class="btn-chip" id="nextSlideBtn" aria-label="Next slide">Next &rsaquo;</button>
         </div>`
      : '';

  return `
    <div class="hero-media-slot" id="heroMediaSlot">
      ${slidesHtml}
      ${controlsHtml}
    </div>
  `;
}

function renderSkinCard(skin: SkinSummary, currencySymbol: string): string {
  const thumb = skin.design_image_url || skin.sample_image_url;
  const kindLabel =
    skin.product_kind === 'printed_sheet'
      ? SHEET_CATEGORIES.find((c) => c.id === skin.sheet_category)?.name || 'Printed Sheet'
      : 'Vinyl Roll';
  return `
    <article class="skin-card" data-skin-id="${skin.id}">
      <a href="/skins/${escapeAttr(skin.slug)}" class="skin-card-media">
        <img src="${escapeAttr(thumb)}" alt="${escapeAttr(skin.name)} ${escapeAttr(skin.finish)} skin pattern" loading="lazy" decoding="async" width="320" height="320" />
        <span class="card-badge">${escapeHtml(kindLabel)}</span>
      </a>
      <div class="skin-card-body">
        <div class="skin-card-head">
          <h3><a href="/skins/${escapeAttr(skin.slug)}">${escapeHtml(skin.name)}</a></h3>
          <span class="price-pill">From ${escapeHtml(formatMoney(skin.min_price_cents, currencySymbol))}</span>
        </div>
        <div class="skin-card-finish">${escapeHtml(skin.finish)}</div>
        <div class="skin-card-actions">
          <button
            type="button"
            class="btn btn-outline btn-sm"
            data-save-skin="${skin.id}"
            data-skin-slug="${escapeAttr(skin.slug)}"
            aria-pressed="false"
          >Save</button>
          <a href="/skins/${escapeAttr(skin.slug)}" class="btn btn-primary btn-sm">Choose Device &rarr;</a>
        </div>
      </div>
    </article>
  `;
}

function renderDevice3dUnit(
  dev: ActiveDeviceOption,
  skin: WorkbenchSkinItem,
  sym: string,
  mode: 'orbit' | 'mat',
): string {
  const wrapUrl = skin.design_image_url || skin.sample_image_url;
  const variant = skin.variants_by_device[dev.slug];
  const priceText = variant ? formatMoney(variant.price_cents, sym) : formatMoney(skin.base_price_cents, sym);
  const sku = variant?.sku || `${skin.code}-${dev.slug.toUpperCase()}`;
  const finishCls = `finish-${escapeAttr(skin.sheet_category || 'roll')}`;

  const hardwareCutouts =
    dev.category_id === 'phones'
      ? `<div class="hw-camera-island" aria-hidden="true"><span></span><span></span><span></span></div>
         <div class="hw-magsafe-ring" aria-hidden="true"></div>`
      : dev.category_id === 'laptops'
      ? `<div class="hw-apple-emblem" aria-hidden="true"></div><div class="hw-hinge-line" aria-hidden="true"></div>`
      : `<div class="hw-ps-spine" aria-hidden="true"><span>PS5</span></div>`;

  return `
    <div class="bench-device is-${escapeAttr(dev.category_id)} mode-${mode}" data-bench-cat="${escapeAttr(dev.category_id)}" data-device-slug="${escapeAttr(dev.slug)}" data-sku="${escapeAttr(sku)}">
      <div class="bench-device-meta">
        <span class="bench-device-title">${escapeHtml(dev.short_name)} // ${escapeHtml(dev.dimensions)}</span>
        <span class="bench-device-tags">
          <span class="tag-fit">[+] ${escapeHtml(dev.category_id === 'laptops' ? 'TOP LID' : dev.category_id === 'ps5' ? 'SHELL PLATE' : 'BACKPLATE')}</span>
          <span class="tag-price">${escapeHtml(priceText)}</span>
        </span>
      </div>
      <div class="device-3d-shell is-${escapeAttr(dev.mockup_type)} ${finishCls} is-hero-unit">
        <div class="device-face face-front" style="--wrap-img:url('${escapeAttr(wrapUrl)}'); --swatch:${escapeAttr(skin.swatch_hex)}; --accent:${escapeAttr(skin.accent_hex)}">
          <div class="peel-underlay" aria-hidden="true"><span>MINT OEM · $0 RESIDUE</span></div>
          ${hardwareCutouts}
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
      ${
        mode === 'orbit'
          ? `<div class="hud-callouts" aria-hidden="true">
               <div class="hud-pin pin-tl"><span>[ZONE 01 // BACKPLATE]</span><em>${escapeHtml(skin.name)}</em></div>
               <div class="hud-pin pin-tr"><span>[ZONE 02 // CAMERA RING]</span><em>0.15mm Precision</em></div>
               <div class="hud-pin pin-bl"><span>[ZONE 03 // SIDE RAILS]</span><em>Micro-Grip</em></div>
             </div>`
          : ''
      }
    </div>
  `;
}

export function renderHomepage(params: {
  settings: StoreSettings;
  scenes: SceneItem[];
  workbench: {
    devices: ActiveDeviceOption[];
    rolls: WorkbenchSkinItem[];
    sheets: WorkbenchSkinItem[];
  };
}): string {
  const { settings, scenes, workbench } = params;
  const mottos = getMottoLines(settings);
  const sym = settings.currency_symbol;
  const rolls = workbench.rolls;
  const sheets = workbench.sheets;
  const allSkins = [...rolls, ...sheets];
  const initialSkin = rolls[0] || sheets[0];

  const defaultPhone = workbench.devices.find((d) => d.category_id === 'phones');
  // Start with flagship 360° rotatable Phone centerpiece between moving HUD rings;
  // user can toggle Laptops / PS5 / Show All 3 Together onto the cutting mat!
  const initialDevices = [defaultPhone || workbench.devices[0]].filter(Boolean) as ActiveDeviceOption[];

  const rollRackHtml = rolls
    .map((roll, idx) => {
      const thumb = roll.design_image_url || roll.sample_image_url;
      return `
        <button
          type="button"
          class="vinyl-roll-item ${idx === 0 ? 'is-active' : ''}"
          data-roll-slug="${escapeAttr(roll.slug)}"
          data-roll-family="${escapeAttr(roll.pattern_family)}"
          aria-pressed="${idx === 0 ? 'true' : 'false'}"
        >
          <span class="roll-axle left" aria-hidden="true"></span>
          <span class="roll-cylinder" style="--roll-img:url('${escapeAttr(thumb)}'); --swatch:${escapeAttr(roll.swatch_hex)}; --accent:${escapeAttr(roll.accent_hex)}">
            <span class="roll-cylinder-sheen" aria-hidden="true"></span>
            <span class="roll-title">${escapeHtml(roll.name)}</span>
            <span class="roll-sub">${escapeHtml(roll.finish)} · ${escapeHtml(formatMoney(roll.min_price_cents, sym))}</span>
          </span>
          <span class="roll-axle right" aria-hidden="true"></span>
        </button>
      `;
    })
    .join('');

  // Dynamic Open Space Board zones grouped strictly by Physical Sheet Category
  const activeSheetGroups = SHEET_CATEGORIES.map((cat) => {
    const items = sheets.filter((s) => s.sheet_category === cat.id);
    return { cat, items };
  }).filter((g) => g.items.length > 0);

  const totalSheets = sheets.length;
  const boardDensityMode = totalSheets <= 6 ? 'compact' : totalSheets >= 14 ? 'expanded' : 'balanced';

  const dieCutShapes = ['shape-phone', 'shape-laptop', 'shape-ps5'];
  const sheetZonesHtml = activeSheetGroups
    .map(({ cat, items }, zIdx) => {
      const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(items.length * 1.4))));
      const tilesHtml = items
        .map((sheet, idx) => {
          const thumb = sheet.design_image_url || sheet.sample_image_url;
          const shapeCls = dieCutShapes[(idx + zIdx) % dieCutShapes.length];
          return `
            <button
              type="button"
              class="sheet-tile ${shapeCls} finish-${escapeAttr(cat.id)} ${sheet.slug === sheets[0]?.slug ? 'is-selected' : ''}"
              data-sheet-slug="${escapeAttr(sheet.slug)}"
              data-sheet-cat="${escapeAttr(cat.id)}"
              data-sheet-name="${escapeAttr(sheet.name)}"
              style="--accent:${escapeAttr(sheet.accent_hex)}; --swatch:${escapeAttr(sheet.swatch_hex)}"
              aria-pressed="${sheet.slug === sheets[0]?.slug ? 'true' : 'false'}"
            >
              <span class="sheet-tile-art">
                <img src="${escapeAttr(thumb)}" alt="${escapeAttr(sheet.name)} ${escapeAttr(cat.name)} sheet" loading="lazy" decoding="async" width="240" height="240" />
                <span class="diecut-camera" aria-hidden="true"></span>
                <span class="sheet-fx-overlay" aria-hidden="true"></span>
              </span>
              <span class="sheet-tile-caption">
                <strong>${escapeHtml(sheet.name)}</strong>
                <span>${escapeHtml(formatMoney(sheet.min_price_cents, sym))} · ${escapeHtml(sheet.finish)}</span>
              </span>
            </button>
          `;
        })
        .join('');

      return `
        <section
          class="sheet-zone zone-${escapeAttr(cat.id)}"
          data-zone-id="${escapeAttr(cat.id)}"
          data-zone-count="${items.length}"
          style="--zone-accent:${escapeAttr(cat.accent)}; --zone-cols:${cols}"
        >
          <header class="zone-header">
            <span class="zone-tag">${escapeHtml(cat.zone)} // ${escapeHtml(cat.name)} (${items.length})</span>
            <p class="zone-desc">${escapeHtml(cat.description)}</p>
          </header>
          <div class="sheet-zone-grid">
            ${tilesHtml}
          </div>
        </section>
      `;
    })
    .join('');

  const initialSheet = sheets[0] || initialSkin;
  const initialSheetUrl = initialSheet ? initialSheet.design_image_url || initialSheet.sample_image_url : '';

  const categoryCardsHtml = CATEGORY_DEFINITIONS.map((cat) => {
    const firstDev = workbench.devices.find((d) => d.category_id === cat.id);
    const modelOptions = workbench.devices
      .filter((d) => d.category_id === cat.id)
      .map(
        (d) =>
          `<option value="${escapeAttr(d.slug)}" ${d.slug === firstDev?.slug ? 'selected' : ''}>${escapeHtml(d.short_name)}</option>`,
      )
      .join('');
    const checked = cat.id === 'phones';
    return `
      <div class="cat-multi-row ${checked ? 'is-checked' : ''}" data-cat-group="${escapeAttr(cat.id)}">
        <label class="cat-toggle-pill">
          <input type="checkbox" class="bench-cat-checkbox" value="${escapeAttr(cat.id)}" ${checked ? 'checked' : ''} />
          <span>${escapeHtml(cat.name)}</span>
        </label>
        <select class="bench-device-select" data-select-cat="${escapeAttr(cat.id)}" aria-label="Select ${escapeAttr(cat.name)} model">
          ${modelOptions}
        </select>
      </div>
    `;
  }).join('');

  const initialSkus = initialDevices
    .map((d) => initialSkin?.variants_by_device[d.slug]?.sku || '')
    .filter(Boolean)
    .join(',');
  const initialTotalCents = initialDevices.reduce(
    (sum, d) => sum + (initialSkin?.variants_by_device[d.slug]?.price_cents ?? initialSkin?.base_price_cents ?? 2800),
    0,
  );

  return `
    <!-- TOP TACTICAL STUDIO WORKBENCH: 360° ROTATABLE DEVICE BETWEEN MOVING HUD RINGS + LEFT VINYL ROLL RACK + CUTTING MAT -->
    <section class="workbench-section is-above-fold" id="workbench">
      <div class="container">
        <div class="studio-headline-bar">
          <div>
            <span class="hero-tagline">${escapeHtml(settings.brand_tagline)} · 3 CATEGORIES: PHONES · LAPTOPS · PS5</span>
            <h1 class="studio-title">${escapeHtml(settings.hero_headline)}</h1>
          </div>
          <div class="bench-stage-pills" role="group" aria-label="Quick hardware category toggles">
            <button type="button" class="btn-chip is-active" data-quick-cat="phones">Phones</button>
            <button type="button" class="btn-chip" data-quick-cat="laptops">+ Laptops</button>
            <button type="button" class="btn-chip" data-quick-cat="ps5">+ PS5</button>
            <button type="button" class="btn-chip" id="selectAllCatsBtn">Show All 3 Together</button>
            <a href="#sheet-board" class="btn btn-outline btn-sm">Open Printed Sheet Wall (${totalSheets}) &darr;</a>
          </div>
        </div>

        <div class="workbench-shell">
          <!-- LEFT COLUMN: VINYL ROLL RACK -->
          <aside class="roll-rack-panel" aria-label="Vinyl Roll Rack">
            <div class="panel-header-bar">
              <span>VINYL ROLL RACK (${rolls.length})</span>
              <span class="panel-sub-tag">CLICK TO WRAP</span>
            </div>
            <div class="roll-filter-pills" role="group" aria-label="Filter rolls">
              <button type="button" class="mini-pill is-active" data-roll-filter="all">All</button>
              <button type="button" class="mini-pill" data-roll-filter="carbon-alloy">Carbon</button>
              <button type="button" class="mini-pill" data-roll-filter="topographic">Topo</button>
              <button type="button" class="mini-pill" data-roll-filter="anodized-metal">Metal</button>
            </div>
            <div class="roll-rack-list" id="vinylRollRack">
              ${rollRackHtml}
            </div>
          </aside>

          <!-- CENTER COLUMN: 360° ORBITAL RING STUDIO + COLLECTIVE CUTTING MAT -->
          <div class="cutting-mat-stage is-orbit-mode" id="cuttingMatStage" tabindex="0" role="application" aria-label="Interactive 360° rotatable hardware stage. Drag to rotate devices in 360° or switch to cutting mat.">
            <div class="mat-ruler-top" aria-hidden="true">
              <span>01</span><span>02</span><span>03</span><span>04</span><span>05</span><span>06</span><span>07</span><span>08</span><span>09</span><span>10</span><span>11</span><span>12</span><span>13</span><span>14</span><span>15</span><span>16</span>
            </div>

            <div class="mat-hud-bar">
              <span id="matActiveLabel">${escapeHtml(initialSkin?.name || 'Damascus Topo')} · 1 Device · Drag 360°</span>
              <div class="mat-hud-actions">
                <button type="button" class="btn-chip is-active" id="modeOrbitBtn" aria-pressed="true">[ Orbit 360° ]</button>
                <button type="button" class="btn-chip" id="modeMatBtn" aria-pressed="false">[ Cutting Mat ]</button>
                <button type="button" class="btn-chip" id="benchExplodeBtn" aria-pressed="false">Explode Layers</button>
                <button type="button" class="btn-chip" id="benchPeelBtn" aria-pressed="false">Corner Peel</button>
                <button type="button" class="btn-chip" id="benchAutoSpinBtn" aria-pressed="true">Moving Rings</button>
              </div>
            </div>

            <div class="orbit-holo-stage" id="orbitHoloStage">
              <!-- Animated moving cyber-optic orbital rings surrounding the 360° rotatable hardware -->
              <div class="stage-orbit-rings is-animating" id="stageOrbitRings" aria-hidden="true">
                <span class="orbit-ring r1"></span>
                <span class="orbit-ring r2"></span>
                <span class="orbit-ring r3"></span>
                <span class="orbit-reticle-cross"></span>
                <span class="orbit-pedestal"></span>
              </div>

              <div class="mat-devices-cluster" id="workbenchMatDevices">
                ${
                  initialSkin
                    ? initialDevices.map((d) => renderDevice3dUnit(d, initialSkin, sym, 'orbit')).join('')
                    : '<p class="muted">Select a hardware category to begin.</p>'
                }
              </div>
            </div>

            <div class="mat-tools-deco">
              <div class="preset-btns">
                <button type="button" class="mini-pill" data-bench-angle="3q">3/4 Hero</button>
                <button type="button" class="mini-pill" data-bench-angle="back">Back</button>
                <button type="button" class="mini-pill" data-bench-angle="side">Side Rails</button>
                <button type="button" class="mini-pill" data-bench-angle="front">Front Screen</button>
                <button type="button" class="mini-pill" id="benchZoomOut">&minus;</button>
                <button type="button" class="mini-pill" id="benchZoomIn">+</button>
              </div>
              <span class="mat-prompt" id="orbitAngleReadout">ORBIT Y:22° X:6° · DRAG TO SPIN 360°</span>
            </div>
          </div>

          <!-- RIGHT COLUMN: WORKBENCH CONFIGURATOR -->
          <aside class="bench-config-panel" aria-label="Workbench Configurator">
            <div class="panel-header-bar">
              <span>CONFIGURATOR // BAY 01</span>
              <span class="panel-sub-tag" id="benchMaterialCode">${escapeHtml(initialSkin?.code || '')}</span>
            </div>

            <div class="config-block">
              <span class="config-label">MULTI-PRODUCT COLLECTIVE (PHONES · LAPTOPS · PS5)</span>
              <div class="cat-multi-list" id="catMultiList">
                ${categoryCardsHtml}
              </div>
            </div>

            <div class="config-block">
              <span class="config-label">ACTIVE FINISH &amp; TACTILE TELEMETRY</span>
              <strong id="benchSkinTitle" class="bench-skin-name">${escapeHtml(initialSkin?.name || '')}</strong>
              <div class="muted" id="benchSkinFinish">${escapeHtml(initialSkin?.finish || '')}</div>
              <div class="telemetry-bars">
                <div class="t-row">
                  <span>Grip Level</span>
                  <div class="t-bar"><i id="barGrip" style="width:${initialSkin?.grip_score ?? 86}%"></i></div>
                  <strong id="valGrip">${initialSkin?.grip_score ?? 86}%</strong>
                </div>
                <div class="t-row">
                  <span>Finish Sheen</span>
                  <div class="t-bar"><i id="barSheen" style="width:${initialSkin?.sheen_score ?? 40}%"></i></div>
                  <strong id="valSheen">${initialSkin?.sheen_score ?? 40}%</strong>
                </div>
                <div class="t-row">
                  <span>Scratch Shield</span>
                  <div class="t-bar"><i id="barShield" style="width:${initialSkin?.shield_score ?? 100}%"></i></div>
                  <strong id="valShield">${initialSkin?.shield_score ?? 100}%</strong>
                </div>
              </div>
            </div>

            <form method="POST" action="/bag/add" id="workbenchOrderForm" class="config-cta-form">
              <input type="hidden" name="skus" id="benchSkusInput" value="${escapeAttr(initialSkus)}" />
              <input type="hidden" name="redirectTo" value="bag" />
              <div class="collective-summary">
                <span>Collective Work Order (<strong id="benchItemCount">${initialDevices.length}</strong> device${initialDevices.length === 1 ? '' : 's'})</span>
                <strong id="benchTotalPrice">${escapeHtml(formatMoney(initialTotalCents, sym))}</strong>
              </div>
              <button type="submit" class="btn btn-primary btn-full" id="benchAddCartBtn">
                Add Selected Devices &rarr; ${escapeHtml(formatMoney(initialTotalCents, sym))}
              </button>
              <div class="bench-secondary-btns">
                <button
                  type="button"
                  class="btn btn-outline btn-sm"
                  id="benchSaveBtn"
                  data-save-skin="${initialSkin?.id || 0}"
                  aria-pressed="false"
                >Save</button>
                <a href="/skins/${escapeAttr(initialSkin?.slug || '')}" id="benchFullDetailLink" class="btn btn-outline btn-sm">Full Specs &rarr;</a>
              </div>
            </form>
          </aside>
        </div>
      </div>
    </section>

    <!-- OPEN SPACE PRINTED SHEETS ARTWALL -->
    <section class="sheet-board-section" id="sheet-board">
      <div class="container">
        <div class="section-header">
          <div>
            <span class="section-eyebrow">ARTWALL // OPEN SPACE PRINTED SHEETS · CATEGORIZED BY SHEET TYPE</span>
            <h2 class="section-title">Pan, Zoom &amp; Explore All Printed Sheet Categories</h2>
          </div>
          <p class="section-sub">Organized physically by sheet type (Embossed, 3D Deep Embossed, Shine &amp; Glitter, Prism Holographic, Soft-Touch Velvet, Satin UV). Wall automatically grows or shrinks with active design count.</p>
        </div>

        <div class="board-toolbar">
          <div class="board-cat-pills" role="group" aria-label="Sheet categories filter">
            <button type="button" class="btn-chip is-active" data-board-cat="all">All Categories (${totalSheets})</button>
            ${activeSheetGroups
              .map(
                ({ cat, items }) =>
                  `<button type="button" class="btn-chip" data-board-cat="${escapeAttr(cat.id)}">${escapeHtml(cat.name)} (${items.length})</button>`,
              )
              .join('')}
          </div>

          <div class="board-controls-right">
            <input type="search" id="sheetSearchInput" class="board-search" placeholder="Filter sheet designs..." aria-label="Filter printed sheets" />
            <div class="zoom-btns" role="group" aria-label="Board zoom and size">
              <button type="button" class="btn-chip" id="boardZoomOut" aria-label="Zoom out board">&minus;</button>
              <span class="board-zoom-pill" id="boardZoomReadout">100%</span>
              <button type="button" class="btn-chip" id="boardZoomIn" aria-label="Zoom in board">+</button>
              <button type="button" class="btn-chip" id="boardRecenterBtn">Center</button>
            </div>
            <label class="board-density-label">
              <span>Board</span>
              <select id="boardDensitySelect" aria-label="Board size mode">
                <option value="auto" selected>Auto-Size (${totalSheets})</option>
                <option value="expanded">Expanded Wall</option>
                <option value="compact">Compact Wall</option>
              </select>
            </label>
          </div>
        </div>

        <div class="board-hud-status">
          <span id="boardResizeStatus">OPEN BOARD AUTO-SIZED FOR ${totalSheets} DESIGNS (${boardDensityMode.toUpperCase()} MODE)</span>
          <span class="muted">Drag background to pan Up / Down / Left / Right · Click any die-cut sheet for live 3D mockup</span>
        </div>

        <div class="sheet-board-stage-wrap" id="sheetBoardStageWrap">
          <div
            class="open-sheet-viewport is-${boardDensityMode}"
            id="openSheetViewport"
            data-board-mode="${boardDensityMode}"
            data-visible-count="${totalSheets}"
          >
            <div class="open-sheet-canvas is-${boardDensityMode}" id="openSheetCanvas">
              ${sheetZonesHtml}
            </div>

            <!-- Radar Minimap inside Open Board -->
            <div class="board-radar-minimap" id="boardRadarMinimap" aria-label="Open space category radar">
              <div class="radar-head">WALL RADAR // MINIMAP</div>
              <div class="radar-grid">
                ${activeSheetGroups
                  .map(
                    ({ cat, items }) =>
                      `<button type="button" class="radar-beacon" data-radar-zone="${escapeAttr(cat.id)}" style="--z-accent:${escapeAttr(cat.accent)}">${escapeHtml(cat.name.split(' ')[0])} (${items.length})</button>`,
                  )
                  .join('')}
              </div>
              <div class="radar-coords" id="radarCoords">PAN: 0, 0 · DESIGNS: ${totalSheets}</div>
            </div>
          </div>

          <!-- Floating Live 3D Pedestal Mockup Preview Dock -->
          <aside class="sheet-mockup-dock" id="sheetMockupDock" aria-label="Live sheet device mockup preview">
            <div class="panel-header-bar">
              <span>LIVE 3D PREVIEW // ACTIVE WRAP</span>
              <span class="panel-sub-tag" id="dockSheetCategoryBadge">${escapeHtml(SHEET_CATEGORIES.find((c) => c.id === initialSheet?.sheet_category)?.name || 'Embossed Texture')}</span>
            </div>

            <div class="dock-sheet-identity">
              <strong id="dockSheetTitle">${escapeHtml(initialSheet?.name || '')}</strong>
              <span id="dockSheetFinish" class="muted">${escapeHtml(initialSheet?.finish || '')}</span>
            </div>

            <div class="dock-device-tabs" role="group" aria-label="Switch mockup device">
              <button type="button" class="btn-chip is-active" data-dock-device="all">All 3</button>
              <button type="button" class="btn-chip" data-dock-device="phones">Phone</button>
              <button type="button" class="btn-chip" data-dock-device="laptops">Laptop</button>
              <button type="button" class="btn-chip" data-dock-device="ps5">PS5</button>
            </div>

            <div class="dock-mockup-stage is-pedestal" id="dockMockupStage">
              <div class="dock-pedestal-plinth" aria-hidden="true"></div>
              <div class="dock-mini-device is-phone finish-${escapeAttr(initialSheet?.sheet_category || 'embossed')}" data-dock-item="phones" style="--wrap-img:url('${escapeAttr(initialSheetUrl)}'); --swatch:${escapeAttr(initialSheet?.swatch_hex || '#161820')}; --accent:${escapeAttr(initialSheet?.accent_hex || '#ff5a1f')}">
                <div class="hw-camera-island" aria-hidden="true"><span></span><span></span><span></span></div>
                <span class="dock-dev-lbl">Phone</span>
              </div>
              <div class="dock-mini-device is-laptop finish-${escapeAttr(initialSheet?.sheet_category || 'embossed')}" data-dock-item="laptops" style="--wrap-img:url('${escapeAttr(initialSheetUrl)}'); --swatch:${escapeAttr(initialSheet?.swatch_hex || '#161820')}; --accent:${escapeAttr(initialSheet?.accent_hex || '#ff5a1f')}">
                <div class="hw-apple-emblem" aria-hidden="true"></div>
                <span class="dock-dev-lbl">Laptop</span>
              </div>
              <div class="dock-mini-device is-ps5 finish-${escapeAttr(initialSheet?.sheet_category || 'embossed')}" data-dock-item="ps5" style="--wrap-img:url('${escapeAttr(initialSheetUrl)}'); --swatch:${escapeAttr(initialSheet?.swatch_hex || '#161820')}; --accent:${escapeAttr(initialSheet?.accent_hex || '#ff5a1f')}">
                <div class="hw-ps-spine" aria-hidden="true"></div>
                <span class="dock-dev-lbl">PS5</span>
              </div>
            </div>

            <label class="dock-model-label">
              <span>Choose Exact Device Model</span>
              <select id="dockDeviceModelSelect">
                ${workbench.devices
                  .map((d) => `<option value="${escapeAttr(d.slug)}">${escapeHtml(d.category_label)}: ${escapeHtml(d.name)}</option>`)
                  .join('')}
              </select>
            </label>

            <div class="dock-cta-col">
              <button type="button" class="btn btn-outline btn-full btn-sm" id="dockApplyBenchBtn">Send to 360° Orbital Bench &uarr;</button>
              <form method="POST" action="/bag/add" id="dockAddCartForm">
                <input type="hidden" name="sku" id="dockSkuInput" value="${escapeAttr(initialSheet?.variants_by_device[workbench.devices[0]?.slug || '']?.sku || '')}" />
                <input type="hidden" name="redirectTo" value="bag" />
                <button type="submit" class="btn btn-primary btn-full" id="dockAddCartBtn">
                  Add Sheet to Cart &mdash; <span id="dockPriceReadout">${escapeHtml(formatMoney(initialSheet?.min_price_cents ?? 2700, sym))}</span>
                </button>
              </form>
              <div class="bench-secondary-btns">
                <button type="button" class="btn btn-outline btn-sm" id="dockSaveBtn" data-save-skin="${initialSheet?.id || 0}" aria-pressed="false">Save</button>
                <a href="/skins/${escapeAttr(initialSheet?.slug || '')}" id="dockDetailLink" class="btn btn-outline btn-sm">Inspect 360° &rarr;</a>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </section>

    <!-- EDITORIAL PHILOSOPHY, SCENES GALLERY & ZERO-RESIDUE PROTECTION PROOF -->
    <section class="protection-section" id="protection">
      <div class="container">
        <div class="hero-compact-grid ${scenes.length === 0 ? 'is-single' : ''} mb-24">
          <div>
            <span class="section-eyebrow">SCRATCH SHIELD &amp; RESALE INSURANCE</span>
            <h2 class="section-title">${escapeHtml(settings.protection_headline)}</h2>
            <p class="section-sub">${escapeHtml(settings.protection_subcopy)}</p>
            <div class="motto-grid mt-14" aria-label="Skin philosophy">
              ${mottos.map((m) => `<div class="motto-pill">${escapeHtml(m)}</div>`).join('')}
            </div>
          </div>
          ${renderScenesBlock(scenes)}
        </div>

        <div class="protection-grid">
          <article class="protection-card">
            <div class="protection-media">
              <img src="/images/protection-scratch-dust.jpg" alt="Close-up of carbon vinyl skin shielding iPhone from keys and dust" loading="lazy" decoding="async" width="600" height="450" />
              <span class="card-badge">SCRATCH &amp; DUST DEFENSE</span>
            </div>
            <div class="protection-body">
              <h3>Keys, Desk Grit &amp; Dust? Blocked.</h3>
              <ul class="protection-points">
                <li><strong>Stops Daily Micro-Swirls:</strong> Absorbs pocket keys, coins, and rough cafe tables before bare metal or glass gets marked.</li>
                <li><strong>Dust-Tight Edge Precision:</strong> Hugs camera rings and ports cleanly—no grit trapped inside bulky snap-on cases.</li>
                <li><strong>Note on Protection:</strong> Skins shield against scratches, scuffs, and smudges; they are not drop-proof impact cases.</li>
              </ul>
            </div>
          </article>

          <article class="protection-card">
            <div class="protection-media">
              <img src="/images/protection-clean-peeloff.jpg" alt="Fingers cleanly peeling back vinyl skin leaving zero sticky residue on titanium phone" loading="lazy" decoding="async" width="600" height="450" />
              <span class="card-badge is-cyan">ZERO-RESIDUE CLEAN PEEL</span>
            </div>
            <div class="protection-body">
              <h3>Peel Clean. Keep Top Resale Value.</h3>
              <ul class="protection-points">
                <li><strong>Zero Sticky Residue:</strong> Pressure-activated 3M air-release film lifts cleanly in one smooth peel—no glue, no alcohol scrubbing.</li>
                <li><strong>Factory-Mint Underneath:</strong> Blocks palm-wear discoloration and hairline scuffs so your gear stays Day-One fresh.</li>
                <li><strong>Resale-Ready in Seconds:</strong> Pull the wrap before selling or trading in and command top-tier mint payout.</li>
              </ul>
            </div>
          </article>
        </div>
      </div>
    </section>

    <script id="workbenchData" type="application/json">${safeInlineJson({ currencySymbol: sym, devices: workbench.devices, skins: allSkins })}</script>
  `;
}

export function renderShopPage(params: {
  settings: StoreSettings;
  catalog: {
    items: SkinSummary[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    patternOptions: { id: string; label: string }[];
    finishOptions: string[];
  };
  filters: {
    categories: string[];
    patterns: string[];
    finishes: string[];
    productKind?: string;
    sheetCategories?: string[];
    inStockOnly: boolean;
    query: string;
    sort: string;
  };
}): string {
  const { settings, catalog, filters } = params;

  const buildPageHref = (targetPage: number): string => {
    const sp = new URLSearchParams();
    filters.categories.forEach((c) => sp.append('category', c));
    filters.patterns.forEach((p) => sp.append('pattern', p));
    filters.finishes.forEach((f) => sp.append('finish', f));
    if (filters.productKind) sp.set('kind', filters.productKind);
    (filters.sheetCategories || []).forEach((s) => sp.append('sheet', s));
    if (filters.inStockOnly) sp.set('inStock', '1');
    if (filters.query) sp.set('q', filters.query);
    if (filters.sort && filters.sort !== 'featured') sp.set('sort', filters.sort);
    sp.set('page', String(targetPage));
    return `/shop?${sp.toString()}`;
  };

  const sheetChecks = SHEET_CATEGORIES.map(
    (sc) => `
      <label class="filter-check">
        <input type="checkbox" name="sheet" value="${escapeAttr(sc.id)}" ${(filters.sheetCategories || []).includes(sc.id) ? 'checked' : ''} />
        <span>${escapeHtml(sc.name)}</span>
      </label>
    `,
  ).join('');

  const categoryChecks = CATEGORY_DEFINITIONS.map(
    (c) => `
      <label class="filter-check">
        <input type="checkbox" name="category" value="${escapeAttr(c.id)}" ${filters.categories.includes(c.id) ? 'checked' : ''} />
        <span>${escapeHtml(c.name)}</span>
      </label>
    `,
  ).join('');

  const patternChecks = catalog.patternOptions
    .map(
      (p) => `
        <label class="filter-check">
          <input type="checkbox" name="pattern" value="${escapeAttr(p.id)}" ${filters.patterns.includes(p.id) ? 'checked' : ''} />
          <span>${escapeHtml(p.label)}</span>
        </label>
      `,
    )
    .join('');

  const finishChecks = catalog.finishOptions
    .map(
      (f) => `
        <label class="filter-check">
          <input type="checkbox" name="finish" value="${escapeAttr(f)}" ${filters.finishes.includes(f) ? 'checked' : ''} />
          <span>${escapeHtml(f)}</span>
        </label>
      `,
    )
    .join('');

  const cardsHtml =
    catalog.items.length > 0
      ? catalog.items.map((s) => renderSkinCard(s, settings.currency_symbol)).join('')
      : `<div class="empty-state">
           <h3>No matching skin styles found</h3>
           <p>Try clearing one or more category, pattern, or finish filters.</p>
           <a href="/shop" class="btn btn-primary btn-sm">Reset Filters</a>
         </div>`;

  const paginationHtml =
    catalog.totalPages > 1
      ? `<nav class="pagination" aria-label="Catalog pages">
           ${catalog.page > 1 ? `<a href="${escapeAttr(buildPageHref(catalog.page - 1))}" class="btn btn-outline btn-sm">&lsaquo; Previous</a>` : ''}
           <span class="page-status">Page ${catalog.page} of ${catalog.totalPages} (${catalog.total} styles)</span>
           ${catalog.page < catalog.totalPages ? `<a href="${escapeAttr(buildPageHref(catalog.page + 1))}" class="btn btn-outline btn-sm">Next &rsaquo;</a>` : ''}
         </nav>`
      : `<div class="pagination"><span class="page-status">Showing ${catalog.total} style(s)</span></div>`;

  return `
    <section class="shop-section">
      <div class="container">
        <div class="section-header">
          <div>
            <span class="section-eyebrow">MULTI-DEVICE SKIN CATALOG</span>
            <h1 class="page-title">All Skin Styles</h1>
          </div>
          <p class="section-sub">Filter by category, pattern family, or finish. Works cleanly with or without JavaScript.</p>
        </div>

        <div class="shop-layout">
          <aside class="filter-sidebar">
            <form method="GET" action="/shop" id="shopFilterForm" class="filter-form">
              <div class="filter-group">
                <label for="shopSearchInput" class="filter-heading">Search</label>
                <input id="shopSearchInput" type="search" name="q" value="${escapeAttr(filters.query)}" placeholder="Search finish or device..." />
              </div>

              <div class="filter-group">
                <span class="filter-heading">Device Category (OR)</span>
                ${categoryChecks}
              </div>

              <div class="filter-group">
                <span class="filter-heading">Sheet Finish Category (OR)</span>
                ${sheetChecks}
              </div>

              <div class="filter-group">
                <span class="filter-heading">Pattern Family (OR)</span>
                ${patternChecks}
              </div>

              <div class="filter-group">
                <span class="filter-heading">Finish (OR)</span>
                ${finishChecks}
              </div>

              <div class="filter-group">
                <label class="filter-check">
                  <input type="checkbox" name="inStock" value="1" ${filters.inStockOnly ? 'checked' : ''} />
                  <span>In Stock Only</span>
                </label>
              </div>

              <div class="filter-group">
                <label for="shopSortSelect" class="filter-heading">Sort By</label>
                <select id="shopSortSelect" name="sort">
                  <option value="featured" ${filters.sort === 'featured' ? 'selected' : ''}>Featured</option>
                  <option value="price-asc" ${filters.sort === 'price-asc' ? 'selected' : ''}>Price: Low to High</option>
                  <option value="price-desc" ${filters.sort === 'price-desc' ? 'selected' : ''}>Price: High to Low</option>
                  <option value="name" ${filters.sort === 'name' ? 'selected' : ''}>Alphabetical</option>
                </select>
              </div>

              <div class="filter-actions">
                <button type="submit" class="btn btn-primary btn-sm btn-full">Apply Filters</button>
                <a href="/shop" class="btn btn-outline btn-sm btn-full">Clear All</a>
              </div>
            </form>
          </aside>

          <div class="shop-results">
            <div class="styles-grid">
              ${cardsHtml}
            </div>
            ${paginationHtml}
          </div>
        </div>
      </div>
    </section>
  `;
}
