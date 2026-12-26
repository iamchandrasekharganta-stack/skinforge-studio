(function () {
  var SAVED_KEY = 'skinforge_saved_skins_v1';
  var SHOP_STATE_KEY = 'skinforge_last_shop_v1';

  function loadSaved() {
    try {
      var raw = localStorage.getItem(SAVED_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map(Number).filter(Number.isFinite) : [];
    } catch (e) {
      return [];
    }
  }

  function saveSaved(ids) {
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(ids));
    } catch (e) {
      // Storage unavailable
    }
  }

  function syncSavedButtons() {
    var saved = loadSaved();
    var countBadge = document.getElementById('savedNavCount');
    if (countBadge) countBadge.textContent = String(saved.length);

    document.querySelectorAll('[data-save-skin]').forEach(function (btn) {
      var id = Number(btn.getAttribute('data-save-skin'));
      var isSaved = saved.indexOf(id) >= 0;
      btn.setAttribute('aria-pressed', isSaved ? 'true' : 'false');
      btn.textContent = isSaved ? 'Saved' : 'Save';
    });
  }

  document.addEventListener('click', function (e) {
    var saveBtn = e.target.closest('[data-save-skin]');
    if (saveBtn) {
      var id = Number(saveBtn.getAttribute('data-save-skin'));
      var list = loadSaved();
      var idx = list.indexOf(id);
      if (idx >= 0) list.splice(idx, 1);
      else list.push(id);
      saveSaved(list);
      syncSavedButtons();
      return;
    }

    var copyBtn = e.target.closest('[data-copy-text]');
    if (copyBtn && navigator.clipboard) {
      var txt = copyBtn.getAttribute('data-copy-text') || '';
      navigator.clipboard.writeText(txt).then(function () {
        copyBtn.textContent = 'Copied';
      });
    }
  });

  // Optional Homepage Slides Prev/Next
  var slides = document.querySelectorAll('[data-slide-index]');
  var prevSlideBtn = document.getElementById('prevSlideBtn');
  var nextSlideBtn = document.getElementById('nextSlideBtn');
  var slideCounter = document.getElementById('slideCounter');
  if (slides.length > 1 && prevSlideBtn && nextSlideBtn) {
    var curSlide = 0;
    var showSlide = function (idx) {
      curSlide = (idx + slides.length) % slides.length;
      slides.forEach(function (el, i) {
        if (i === curSlide) el.removeAttribute('hidden');
        else el.setAttribute('hidden', '');
      });
      if (slideCounter) slideCounter.textContent = (curSlide + 1) + ' / ' + slides.length;
    };
    prevSlideBtn.addEventListener('click', function () { showSlide(curSlide - 1); });
    nextSlideBtn.addEventListener('click', function () { showSlide(curSlide + 1); });
  }

  // Persist /shop filters & scroll position for clean Back navigation
  if (window.location.pathname === '/shop') {
    try {
      var prev = sessionStorage.getItem(SHOP_STATE_KEY);
      if (prev) {
        var parsedPrev = JSON.parse(prev);
        if (parsedPrev.url === window.location.pathname + window.location.search && parsedPrev.y) {
          window.scrollTo(0, parsedPrev.y);
        }
      }
      window.addEventListener('pagehide', function () {
        sessionStorage.setItem(SHOP_STATE_KEY, JSON.stringify({
          url: window.location.pathname + window.location.search,
          y: window.scrollY,
        }));
      });
    } catch (e) {}
  }

  var backLink = document.getElementById('backToCatalogLink');
  if (backLink) {
    try {
      var savedShop = sessionStorage.getItem(SHOP_STATE_KEY);
      if (savedShop) {
        var info = JSON.parse(savedShop);
        if (info && info.url) backLink.setAttribute('href', info.url);
      }
    } catch (e) {}
  }

  // /saved page revalidation against live DB
  var savedContainer = document.getElementById('savedContainer');
  if (savedContainer) {
    var savedIds = loadSaved();
    if (savedIds.length === 0) {
      savedContainer.innerHTML = '<div class="empty-state"><h3>No saved styles yet</h3><a href="/shop" class="btn btn-primary btn-sm">Browse All Styles</a></div>';
    } else {
      fetch('/api/saved/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'ids=' + encodeURIComponent(JSON.stringify(savedIds)),
      })
        .then(function (r) { return r.json(); })
        .then(function (rows) {
          if (!Array.isArray(rows) || rows.length === 0) {
            savedContainer.innerHTML = '<div class="empty-state"><h3>Saved skins are currently unavailable</h3><a href="/shop" class="btn btn-primary btn-sm">Browse Catalog</a></div>';
            return;
          }
          savedContainer.innerHTML = rows.map(function (s) {
            var img = s.design_image_url || s.sample_image_url;
            return '<article class="skin-card">' +
              '<a href="/skins/' + encodeURIComponent(s.slug) + '" class="skin-card-media"><img src="' + img + '" alt="' + s.name + '" /></a>' +
              '<div class="skin-card-body"><div class="skin-card-head"><h3>' + s.name + '</h3><span class="price-pill">$' + Math.round(s.min_price_cents / 100) + '</span></div>' +
              '<div class="skin-card-finish">' + s.finish + '</div>' +
              '<div class="skin-card-actions"><a href="/skins/' + encodeURIComponent(s.slug) + '" class="btn btn-primary btn-sm">Choose Device &rarr;</a></div></div></article>';
          }).join('');
        });
    }
  }

  // Dedicated /skins/{slug} interactive 3D mockup + 3-category select
  var stage3d = document.getElementById('stage3d');
  var shell3d = document.getElementById('device3dShell');
  var variantSelect = document.getElementById('variantSelect');

  if (stage3d && shell3d) {
    var rotX = 4;
    var rotY = 18;
    var zoom = 1;
    var dragging = false;
    var startX = 0;
    var startY = 0;
    var originX = 4;
    var originY = 18;
    var readout = document.getElementById('stageReadout');

    var applyStageTransform = function () {
      shell3d.style.transform = 'rotateX(' + rotX.toFixed(1) + 'deg) rotateY(' + rotY.toFixed(1) + 'deg) scale(' + zoom.toFixed(2) + ')';
      if (readout) readout.textContent = 'Angle Y:' + Math.round(rotY) + '° X:' + Math.round(rotX) + '° · ' + Math.round(zoom * 100) + '%';
    };

    stage3d.addEventListener('pointerdown', function (e) {
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      originX = rotX;
      originY = rotY;
      stage3d.setPointerCapture(e.pointerId);
    });

    stage3d.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      rotY = originY + (e.clientX - startX) * 0.5;
      rotX = Math.max(-55, Math.min(55, originX - (e.clientY - startY) * 0.4));
      applyStageTransform();
    });

    var stopDrag = function () { dragging = false; };
    stage3d.addEventListener('pointerup', stopDrag);
    stage3d.addEventListener('pointercancel', stopDrag);

    stage3d.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { rotY -= 15; e.preventDefault(); applyStageTransform(); }
      else if (e.key === 'ArrowRight') { rotY += 15; e.preventDefault(); applyStageTransform(); }
      else if (e.key === 'ArrowUp') { rotX = Math.min(55, rotX + 12); e.preventDefault(); applyStageTransform(); }
      else if (e.key === 'ArrowDown') { rotX = Math.max(-55, rotX - 12); e.preventDefault(); applyStageTransform(); }
    });

    document.querySelectorAll('[data-angle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var preset = btn.getAttribute('data-angle');
        if (preset === 'back') { rotX = 0; rotY = 0; }
        else if (preset === 'three-quarter') { rotX = 8; rotY = 28; }
        else if (preset === 'side') { rotX = 0; rotY = 72; }
        else if (preset === 'front') { rotX = 0; rotY = 180; }
        applyStageTransform();
      });
    });

    var zoomInBtn = document.getElementById('zoomInBtn');
    var zoomOutBtn = document.getElementById('zoomOutBtn');
    var zoomResetBtn = document.getElementById('zoomResetBtn');
    var fsBtn = document.getElementById('fullscreenStageBtn');

    if (zoomInBtn) zoomInBtn.addEventListener('click', function () { zoom = Math.min(1.6, zoom + 0.15); applyStageTransform(); });
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', function () { zoom = Math.max(0.7, zoom - 0.15); applyStageTransform(); });
    if (zoomResetBtn) zoomResetBtn.addEventListener('click', function () { rotX = 4; rotY = 18; zoom = 1; applyStageTransform(); });
    if (fsBtn && stage3d.requestFullscreen) {
      fsBtn.addEventListener('click', function () { stage3d.requestFullscreen(); });
    }

    var peelBtn = document.getElementById('peelCornerBtn');
    if (peelBtn) {
      peelBtn.addEventListener('click', function () {
        var on = shell3d.classList.toggle('is-peeled');
        peelBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }

    // Tabs (3D vs Sample 2x pan/zoom)
    document.querySelectorAll('[data-viewer-tab]').forEach(function (tabBtn) {
      tabBtn.addEventListener('click', function () {
        var target = tabBtn.getAttribute('data-viewer-tab');
        document.querySelectorAll('[data-viewer-tab]').forEach(function (b) {
          var active = b.getAttribute('data-viewer-tab') === target;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        document.querySelectorAll('[data-viewer-panel]').forEach(function (p) {
          if (p.getAttribute('data-viewer-panel') === target) p.removeAttribute('hidden');
          else p.setAttribute('hidden', '');
        });
      });
    });

    var sampleFrame = document.getElementById('sampleZoomFrame');
    var sampleImg = document.getElementById('sampleZoomImg');
    var toggle2x = document.getElementById('toggle2xZoomBtn');
    if (sampleFrame && sampleImg && toggle2x) {
      toggle2x.addEventListener('click', function () {
        var on = sampleFrame.classList.toggle('is-zoomed');
        toggle2x.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (!on) sampleImg.style.transformOrigin = 'center center';
      });
      sampleFrame.addEventListener('pointermove', function (e) {
        if (!sampleFrame.classList.contains('is-zoomed')) return;
        var rect = sampleFrame.getBoundingClientRect();
        var px = ((e.clientX - rect.left) / rect.width) * 100;
        var py = ((e.clientY - rect.top) / rect.height) * 100;
        sampleImg.style.transformOrigin = px.toFixed(1) + '% ' + py.toFixed(1) + '%';
      });
    }

    // Live 3-Category Dropdown switch
    if (variantSelect) {
      variantSelect.addEventListener('change', function () {
        var opt = variantSelect.options[variantSelect.selectedIndex];
        if (!opt) return;
        var sku = opt.value;
        var mockup = opt.getAttribute('data-mockup') || 'phone';
        var devName = opt.getAttribute('data-device-name') || '';
        var price = opt.getAttribute('data-price') || '';
        var stock = Number(opt.getAttribute('data-stock') || 0);
        var dims = opt.getAttribute('data-dimensions') || '';
        var cov = opt.getAttribute('data-coverage') || '';

        document.getElementById('livePrice').textContent = price;
        document.getElementById('liveSku').textContent = sku;
        document.getElementById('liveStock').textContent = stock > 0 ? 'In stock (' + stock + ' ready)' : 'Out of stock';
        document.getElementById('liveDimensions').textContent = dims;
        document.getElementById('liveCoverage').textContent = cov;
        document.getElementById('bagSkuInput').value = sku;

        var addBtn = document.getElementById('addBagBtn');
        if (addBtn) {
          addBtn.disabled = stock <= 0;
          addBtn.textContent = stock > 0 ? 'Add to Cart' : 'Out of Stock';
        }

        shell3d.className = 'device-3d-shell is-' + mockup + ' finish-' + (stage3d.getAttribute('data-sheet-category') || 'roll');
        var lbl = shell3d.querySelector('.device-label-overlay');
        if (lbl) lbl.textContent = devName;
      });
    }
  }

  // Homepage Cutting Mat Workbench + Auto-Resizing Printed Sheet Board
  var wbDataEl = document.getElementById('workbenchData');
  var matDevicesEl = document.getElementById('workbenchMatDevices');
  var openViewport = document.getElementById('openSheetViewport');
  var openCanvas = document.getElementById('openSheetCanvas');

  if (wbDataEl && matDevicesEl) {
    var wbData = JSON.parse(wbDataEl.textContent || '{}');
    var sym = wbData.currencySymbol || '$';
    var skinsList = Array.isArray(wbData.skins) ? wbData.skins : [];
    var devicesList = Array.isArray(wbData.devices) ? wbData.devices : [];
    var activeSkin = skinsList[0] || null;
    var activeSheet = skinsList.find(function (s) { return s.product_kind === 'printed_sheet'; }) || activeSkin;
    var boardZoom = 1;
    var activeBoardCat = 'all';

    function escHtml(val) {
      return String(val == null ? '' : val)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function fmtMoney(cents) {
      var n = (Number(cents || 0) / 100);
      return sym + (Number.isInteger(n) ? String(n) : n.toFixed(2));
    }

    function selectedBenchDevices() {
      var chosen = [];
      document.querySelectorAll('.bench-cat-checkbox:checked').forEach(function (cb) {
        var catId = cb.value;
        var sel = document.querySelector('[data-select-cat="' + catId + '"]');
        var slug = sel ? sel.value : '';
        var dev = devicesList.find(function (d) { return d.slug === slug; }) || devicesList.find(function (d) { return d.category_id === catId; });
        if (dev) chosen.push(dev);
      });
      return chosen;
    }

    var benchMode = 'orbit';
    var benchRotX = 6;
    var benchRotY = 22;
    var benchZoom = 1;
    var benchDragging = false;
    var benchStartX = 0;
    var benchStartY = 0;
    var benchOx = 6;
    var benchOy = 22;
    var benchExploded = false;
    var benchPeeled = false;

    function applyBench3dTransform() {
      var shells = matDevicesEl.querySelectorAll('.device-3d-shell');
      shells.forEach(function (sh) {
        sh.style.transform = 'rotateX(' + benchRotX.toFixed(1) + 'deg) rotateY(' + benchRotY.toFixed(1) + 'deg) scale(' + benchZoom.toFixed(2) + ')';
        sh.classList.toggle('is-exploded', benchExploded);
        sh.classList.toggle('is-peeled', benchPeeled);
      });
      var rEl = document.getElementById('orbitAngleReadout');
      if (rEl) rEl.textContent = 'ORBIT Y:' + Math.round(benchRotY) + '° X:' + Math.round(benchRotX) + '° · ' + Math.round(benchZoom * 100) + '% · DRAG 360°';
    }

    function renderCuttingMat(triggerAnim) {
      if (!activeSkin) return;
      var chosen = selectedBenchDevices();
      var effectiveMode = chosen.length > 1 ? 'mat' : benchMode;
      var matStage = document.getElementById('cuttingMatStage');
      if (matStage) {
        matStage.classList.toggle('is-orbit-mode', effectiveMode === 'orbit');
      }
      var mOrbitBtn = document.getElementById('modeOrbitBtn');
      var mMatBtn = document.getElementById('modeMatBtn');
      if (mOrbitBtn) { mOrbitBtn.classList.toggle('is-active', effectiveMode === 'orbit'); mOrbitBtn.setAttribute('aria-pressed', effectiveMode === 'orbit' ? 'true' : 'false'); }
      if (mMatBtn) { mMatBtn.classList.toggle('is-active', effectiveMode === 'mat'); mMatBtn.setAttribute('aria-pressed', effectiveMode === 'mat' ? 'true' : 'false'); }

      var wrapUrl = activeSkin.design_image_url || activeSkin.sample_image_url;
      var finishCls = 'finish-' + (activeSkin.sheet_category || 'roll');

      matDevicesEl.innerHTML = chosen.length === 0
        ? '<p class="muted">Select Phones, Laptops, or PS5 in the right configurator.</p>'
        : chosen.map(function (dev) {
            var v = (activeSkin.variants_by_device && activeSkin.variants_by_device[dev.slug]) || null;
            var price = fmtMoney(v ? v.price_cents : activeSkin.base_price_cents);
            var cutouts = dev.category_id === 'phones'
              ? '<div class="hw-camera-island" aria-hidden="true"><span></span><span></span><span></span></div><div class="hw-magsafe-ring" aria-hidden="true"></div>'
              : dev.category_id === 'laptops'
              ? '<div class="hw-apple-emblem" aria-hidden="true"></div><div class="hw-hinge-line" aria-hidden="true"></div>'
              : '<div class="hw-ps-spine" aria-hidden="true"><span>PS5</span></div>';
            var calloutHtml = effectiveMode === 'orbit'
              ? '<div class="hud-callouts" aria-hidden="true">' +
                  '<div class="hud-pin pin-tl"><span>[ZONE 01 // BACKPLATE]</span><em>' + escHtml(activeSkin.name) + '</em></div>' +
                  '<div class="hud-pin pin-tr"><span>[ZONE 02 // CAMERA RING]</span><em>0.15mm Precision</em></div>' +
                  '<div class="hud-pin pin-bl"><span>[ZONE 03 // SIDE RAILS]</span><em>Micro-Grip</em></div>' +
                '</div>'
              : '';
            return '<div class="bench-device is-' + escHtml(dev.category_id) + ' mode-' + effectiveMode + '" data-bench-cat="' + escHtml(dev.category_id) + '">' +
              '<div class="bench-device-meta">' +
                '<span class="bench-device-title">' + escHtml(dev.short_name) + ' // ' + escHtml(dev.dimensions) + '</span>' +
                '<span class="bench-device-tags"><span class="tag-fit">[+] ' + (dev.category_id === 'laptops' ? 'TOP LID' : dev.category_id === 'ps5' ? 'SHELL PLATE' : 'BACKPLATE') + '</span><span class="tag-price">' + escHtml(price) + '</span></span>' +
              '</div>' +
              '<div class="device-3d-shell is-' + escHtml(dev.mockup_type) + ' ' + escHtml(finishCls) + ' is-hero-unit">' +
                '<div class="device-face face-front" style="--wrap-img:url(\'' + escHtml(wrapUrl) + '\'); --swatch:' + escHtml(activeSkin.swatch_hex) + '; --accent:' + escHtml(activeSkin.accent_hex) + '">' +
                  '<div class="peel-underlay" aria-hidden="true"><span>MINT OEM · $0 RESIDUE</span></div>' +
                  cutouts +
                  '<div class="peel-flap-corner" aria-hidden="true"></div>' +
                '</div>' +
                '<div class="device-face face-back" style="--wrap-img:url(\'' + escHtml(wrapUrl) + '\'); --swatch:' + escHtml(activeSkin.swatch_hex) + '; --accent:' + escHtml(activeSkin.accent_hex) + '"><div class="front-screen-glass" aria-hidden="true"><span class="dynamic-island"></span></div></div>' +
                '<div class="device-face face-left"></div><div class="device-face face-right"></div><div class="device-face face-top"></div><div class="device-face face-bottom"></div>' +
              '</div>' + calloutHtml + '</div>';
          }).join('');

      applyBench3dTransform();

      if (triggerAnim && matStage) {
        matStage.classList.remove('is-rewrapping');
        void matStage.offsetWidth;
        matStage.classList.add('is-rewrapping');
      }

      var totalCents = chosen.reduce(function (s, dev) {
        var v = activeSkin.variants_by_device && activeSkin.variants_by_device[dev.slug];
        return s + (v ? v.price_cents : activeSkin.base_price_cents);
      }, 0);
      var skus = chosen.map(function (dev) {
        var v = activeSkin.variants_by_device && activeSkin.variants_by_device[dev.slug];
        return v ? v.sku : '';
      }).filter(Boolean);

      var el;
      if ((el = document.getElementById('matActiveLabel'))) el.textContent = activeSkin.name + ' · ' + chosen.length + (chosen.length === 1 && effectiveMode === 'orbit' ? ' Device · Drag 360°' : ' Device(s) On Mat');
      if ((el = document.getElementById('benchMaterialCode'))) el.textContent = activeSkin.code;
      if ((el = document.getElementById('benchSkinTitle'))) el.textContent = activeSkin.name;
      if ((el = document.getElementById('benchSkinFinish'))) el.textContent = activeSkin.finish;
      if ((el = document.getElementById('barGrip'))) el.style.width = (activeSkin.grip_score || 80) + '%';
      if ((el = document.getElementById('valGrip'))) el.textContent = (activeSkin.grip_score || 80) + '%';
      if ((el = document.getElementById('barSheen'))) el.style.width = (activeSkin.sheen_score || 50) + '%';
      if ((el = document.getElementById('valSheen'))) el.textContent = (activeSkin.sheen_score || 50) + '%';
      if ((el = document.getElementById('barShield'))) el.style.width = (activeSkin.shield_score || 98) + '%';
      if ((el = document.getElementById('valShield'))) el.textContent = (activeSkin.shield_score || 98) + '%';
      if ((el = document.getElementById('benchItemCount'))) el.textContent = String(chosen.length);
      if ((el = document.getElementById('benchTotalPrice'))) el.textContent = fmtMoney(totalCents);
      if ((el = document.getElementById('benchSkusInput'))) el.value = skus.join(',');
      if ((el = document.getElementById('benchAddCartBtn'))) {
        el.disabled = skus.length === 0;
        el.innerHTML = 'Add Selected Devices &rarr; ' + escHtml(fmtMoney(totalCents));
      }
      if ((el = document.getElementById('benchSaveBtn'))) {
        el.setAttribute('data-save-skin', String(activeSkin.id));
        syncSavedButtons();
      }
      if ((el = document.getElementById('benchFullDetailLink'))) el.setAttribute('href', '/skins/' + encodeURIComponent(activeSkin.slug));

      document.querySelectorAll('.vinyl-roll-item').forEach(function (btn) {
        var on = btn.getAttribute('data-roll-slug') === activeSkin.slug;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      document.querySelectorAll('[data-quick-cat]').forEach(function (btn) {
        var cat = btn.getAttribute('data-quick-cat');
        var cb = document.querySelector('.bench-cat-checkbox[value="' + cat + '"]');
        btn.classList.toggle('is-active', Boolean(cb && cb.checked));
      });
    }

    document.querySelectorAll('.bench-cat-checkbox').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var row = cb.closest('.cat-multi-row');
        if (row) row.classList.toggle('is-checked', cb.checked);
        benchRotX = 8; benchRotY = -10;
        renderCuttingMat(true);
      });
    });

    document.querySelectorAll('.bench-device-select').forEach(function (sel) {
      sel.addEventListener('change', function () {
        var catId = sel.getAttribute('data-select-cat');
        var cb = document.querySelector('.bench-cat-checkbox[value="' + catId + '"]');
        if (cb && !cb.checked) {
          cb.checked = true;
          var row = cb.closest('.cat-multi-row');
          if (row) row.classList.add('is-checked');
        }
        renderCuttingMat(true);
      });
    });

    document.querySelectorAll('[data-quick-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var cat = btn.getAttribute('data-quick-cat');
        var cb = document.querySelector('.bench-cat-checkbox[value="' + cat + '"]');
        if (!cb) return;
        cb.checked = !cb.checked;
        var row = cb.closest('.cat-multi-row');
        if (row) row.classList.toggle('is-checked', cb.checked);
        benchRotX = 8; benchRotY = -10;
        renderCuttingMat(true);
      });
    });

    var selectAllBtn = document.getElementById('selectAllCatsBtn');
    if (selectAllBtn) {
      selectAllBtn.addEventListener('click', function () {
        document.querySelectorAll('.bench-cat-checkbox').forEach(function (cb) {
          cb.checked = true;
          var row = cb.closest('.cat-multi-row');
          if (row) row.classList.add('is-checked');
        });
        benchRotX = 8; benchRotY = -10; benchExploded = false;
        if (benchExplodeBtn) { benchExplodeBtn.setAttribute('aria-pressed', 'false'); benchExplodeBtn.classList.remove('is-active'); }
        renderCuttingMat(true);
      });
    }

    document.querySelectorAll('.vinyl-roll-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var slug = btn.getAttribute('data-roll-slug');
        var found = skinsList.find(function (s) { return s.slug === slug; });
        if (found) { activeSkin = found; renderCuttingMat(true); }
      });
    });

    document.querySelectorAll('[data-roll-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var fam = btn.getAttribute('data-roll-filter');
        document.querySelectorAll('[data-roll-filter]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        document.querySelectorAll('.vinyl-roll-item').forEach(function (item) {
          if (fam === 'all' || item.getAttribute('data-roll-family') === fam) item.removeAttribute('hidden');
          else item.setAttribute('hidden', '');
        });
      });
    });

    var benchPeelBtn = document.getElementById('benchPeelBtn');
    var benchExplodeBtn = document.getElementById('benchExplodeBtn');
    var benchAutoSpinBtn = document.getElementById('benchAutoSpinBtn');
    var modeOrbitBtn = document.getElementById('modeOrbitBtn');
    var modeMatBtn = document.getElementById('modeMatBtn');
    var matStageEl = document.getElementById('cuttingMatStage');
    var ringsEl = document.getElementById('stageOrbitRings');

    if (matStageEl) {
      matStageEl.addEventListener('pointerdown', function (e) {
        if (e.target.closest('button, a, input, select')) return;
        benchDragging = true;
        benchStartX = e.clientX;
        benchStartY = e.clientY;
        benchOx = benchRotX;
        benchOy = benchRotY;
        matStageEl.setPointerCapture(e.pointerId);
      });
      matStageEl.addEventListener('pointermove', function (e) {
        if (!benchDragging) return;
        benchRotY = benchOy + (e.clientX - benchStartX) * 0.55;
        benchRotX = Math.max(-55, Math.min(55, benchOx - (e.clientY - benchStartY) * 0.45));
        applyBench3dTransform();
      });
      var stopBenchDrag = function () { benchDragging = false; };
      matStageEl.addEventListener('pointerup', stopBenchDrag);
      matStageEl.addEventListener('pointercancel', stopBenchDrag);
      matStageEl.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') { benchRotY -= 15; e.preventDefault(); applyBench3dTransform(); }
        else if (e.key === 'ArrowRight') { benchRotY += 15; e.preventDefault(); applyBench3dTransform(); }
        else if (e.key === 'ArrowUp') { benchRotX = Math.min(55, benchRotX + 12); e.preventDefault(); applyBench3dTransform(); }
        else if (e.key === 'ArrowDown') { benchRotX = Math.max(-55, benchRotX - 12); e.preventDefault(); applyBench3dTransform(); }
      });
    }

    if (benchPeelBtn) {
      benchPeelBtn.addEventListener('click', function () {
        benchPeeled = !benchPeeled;
        benchPeelBtn.setAttribute('aria-pressed', benchPeeled ? 'true' : 'false');
        benchPeelBtn.classList.toggle('is-active', benchPeeled);
        applyBench3dTransform();
      });
    }
    if (benchExplodeBtn) {
      benchExplodeBtn.addEventListener('click', function () {
        benchExploded = !benchExploded;
        benchExplodeBtn.setAttribute('aria-pressed', benchExploded ? 'true' : 'false');
        benchExplodeBtn.classList.toggle('is-active', benchExploded);
        applyBench3dTransform();
      });
    }
    if (benchAutoSpinBtn && ringsEl) {
      benchAutoSpinBtn.addEventListener('click', function () {
        var on = ringsEl.classList.toggle('is-animating');
        benchAutoSpinBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        benchAutoSpinBtn.classList.toggle('is-active', on);
      });
    }
    if (modeOrbitBtn) {
      modeOrbitBtn.addEventListener('click', function () { benchMode = 'orbit'; benchRotX = 6; benchRotY = 22; renderCuttingMat(true); });
    }
    if (modeMatBtn) {
      modeMatBtn.addEventListener('click', function () { benchMode = 'mat'; benchRotX = 8; benchRotY = -10; renderCuttingMat(true); });
    }
    document.querySelectorAll('[data-bench-angle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var a = btn.getAttribute('data-bench-angle');
        if (a === '3q') { benchRotX = 6; benchRotY = 22; }
        else if (a === 'back') { benchRotX = 0; benchRotY = 0; }
        else if (a === 'side') { benchRotX = 0; benchRotY = 74; }
        else if (a === 'front') { benchRotX = 0; benchRotY = 180; }
        applyBench3dTransform();
      });
    });
    var bzIn = document.getElementById('benchZoomIn');
    var bzOut = document.getElementById('benchZoomOut');
    if (bzIn) bzIn.addEventListener('click', function () { benchZoom = Math.min(1.45, benchZoom + 0.12); applyBench3dTransform(); });
    if (bzOut) bzOut.addEventListener('click', function () { benchZoom = Math.max(0.7, benchZoom - 0.12); applyBench3dTransform(); });
    applyBench3dTransform();

    // Open Space Printed Sheet Board: Filter + Auto-Resize + Pan/Zoom + Radar + Live Mockup Dock
    var densitySelect = document.getElementById('boardDensitySelect');
    var sheetSearch = document.getElementById('sheetSearchInput');

    function updateDockPreview() {
      if (!activeSheet) return;
      var wrapUrl = activeSheet.design_image_url || activeSheet.sample_image_url;
      var finishCls = 'finish-' + (activeSheet.sheet_category || 'satin-uv');
      var selDevSlug = (document.getElementById('dockDeviceModelSelect') || {}).value || (devicesList[0] && devicesList[0].slug) || '';
      var variant = (activeSheet.variants_by_device && activeSheet.variants_by_device[selDevSlug]) || null;
      var el;
      if ((el = document.getElementById('dockSheetTitle'))) el.textContent = activeSheet.name;
      if ((el = document.getElementById('dockSheetFinish'))) el.textContent = activeSheet.finish + ' · ' + activeSheet.tagline;
      if ((el = document.getElementById('dockSheetCategoryBadge'))) el.textContent = activeSheet.pattern_label;
      if ((el = document.getElementById('dockSkuInput'))) el.value = variant ? variant.sku : '';
      if ((el = document.getElementById('dockPriceReadout'))) el.textContent = fmtMoney(variant ? variant.price_cents : activeSheet.min_price_cents);
      if ((el = document.getElementById('dockSaveBtn'))) { el.setAttribute('data-save-skin', String(activeSheet.id)); syncSavedButtons(); }
      if ((el = document.getElementById('dockDetailLink'))) el.setAttribute('href', '/skins/' + encodeURIComponent(activeSheet.slug));

      document.querySelectorAll('.dock-mini-device').forEach(function (md) {
        md.style.setProperty('--wrap-img', 'url("' + wrapUrl + '")');
        md.style.setProperty('--swatch', activeSheet.swatch_hex);
        md.style.setProperty('--accent', activeSheet.accent_hex);
        md.className = 'dock-mini-device is-' + (md.getAttribute('data-dock-item') === 'laptops' ? 'laptop' : md.getAttribute('data-dock-item') === 'ps5' ? 'ps5' : 'phone') + ' ' + finishCls;
      });
      document.querySelectorAll('.sheet-tile').forEach(function (t) {
        var on = t.getAttribute('data-sheet-slug') === activeSheet.slug;
        t.classList.toggle('is-selected', on);
        t.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }

    function recalcOpenBoardSize() {
      if (!openViewport || !openCanvas) return;
      var q = sheetSearch ? sheetSearch.value.trim().toLowerCase() : '';
      var visibleCount = 0;

      document.querySelectorAll('.sheet-zone').forEach(function (zone) {
        var zid = zone.getAttribute('data-zone-id');
        var zoneMatchesCat = activeBoardCat === 'all' || zid === activeBoardCat;
        var zoneVisible = 0;

        zone.querySelectorAll('.sheet-tile').forEach(function (tile) {
          var sname = (tile.getAttribute('data-sheet-name') || '').toLowerCase();
          var show = zoneMatchesCat && (!q || sname.indexOf(q) >= 0);
          if (show) { tile.removeAttribute('hidden'); zoneVisible++; visibleCount++; }
          else tile.setAttribute('hidden', '');
        });

        if (zoneVisible > 0) {
          zone.removeAttribute('hidden');
          var cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(zoneVisible * 1.4))));
          zone.style.setProperty('--zone-cols', String(cols));
        } else {
          zone.setAttribute('hidden', '');
        }
      });

      var userMode = densitySelect ? densitySelect.value : 'auto';
      var mode = userMode === 'auto'
        ? (visibleCount <= 5 ? 'compact' : visibleCount <= 11 ? 'balanced' : 'expanded')
        : userMode;

      openViewport.className = 'open-sheet-viewport is-' + mode;
      openCanvas.className = 'open-sheet-canvas is-' + mode;
      openViewport.setAttribute('data-board-mode', mode);
      openViewport.setAttribute('data-visible-count', String(visibleCount));
      openCanvas.style.transform = 'scale(' + boardZoom.toFixed(2) + ')';

      var statusEl = document.getElementById('boardResizeStatus');
      if (statusEl) {
        statusEl.textContent = 'OPEN BOARD AUTO-SIZED FOR ' + visibleCount + ' DESIGNS (' + mode.toUpperCase() + ' MODE · ZOOM ' + Math.round(boardZoom * 100) + '%)';
      }
      var coordsEl = document.getElementById('radarCoords');
      if (coordsEl) {
        coordsEl.textContent = 'PAN: ' + Math.round(openViewport.scrollLeft) + ', ' + Math.round(openViewport.scrollTop) + ' · DESIGNS: ' + visibleCount;
      }
    }

    document.querySelectorAll('[data-board-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeBoardCat = btn.getAttribute('data-board-cat') || 'all';
        document.querySelectorAll('[data-board-cat]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        recalcOpenBoardSize();
      });
    });

    if (sheetSearch) sheetSearch.addEventListener('input', recalcOpenBoardSize);
    if (densitySelect) densitySelect.addEventListener('change', recalcOpenBoardSize);

    document.querySelectorAll('.sheet-tile').forEach(function (tile) {
      tile.addEventListener('click', function () {
        var slug = tile.getAttribute('data-sheet-slug');
        var found = skinsList.find(function (s) { return s.slug === slug; });
        if (found) { activeSheet = found; updateDockPreview(); }
      });
    });

    document.querySelectorAll('[data-dock-device]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var mode = btn.getAttribute('data-dock-device');
        document.querySelectorAll('[data-dock-device]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        document.querySelectorAll('[data-dock-item]').forEach(function (el) {
          if (mode === 'all' || el.getAttribute('data-dock-item') === mode) el.removeAttribute('hidden');
          else el.setAttribute('hidden', '');
        });
      });
    });

    var dockSelect = document.getElementById('dockDeviceModelSelect');
    if (dockSelect) dockSelect.addEventListener('change', updateDockPreview);

    var dockApplyBtn = document.getElementById('dockApplyBenchBtn');
    if (dockApplyBtn) {
      dockApplyBtn.addEventListener('click', function () {
        if (!activeSheet) return;
        activeSkin = activeSheet;
        renderCuttingMat(true);
        var wbEl = document.getElementById('workbench');
        if (wbEl && wbEl.scrollIntoView) wbEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    if (openViewport && openCanvas) {
      var panning = false;
      var panStartX = 0;
      var panStartY = 0;
      var origSL = 0;
      var origST = 0;

      openViewport.addEventListener('pointerdown', function (e) {
        if (e.target.closest('button, a, input, select')) return;
        panning = true;
        panStartX = e.clientX;
        panStartY = e.clientY;
        origSL = openViewport.scrollLeft;
        origST = openViewport.scrollTop;
      });
      window.addEventListener('pointermove', function (e) {
        if (!panning) return;
        openViewport.scrollLeft = origSL - (e.clientX - panStartX);
        openViewport.scrollTop = origST - (e.clientY - panStartY);
      });
      window.addEventListener('pointerup', function () { panning = false; });
      openViewport.addEventListener('scroll', function () {
        var coordsEl = document.getElementById('radarCoords');
        if (coordsEl) {
          coordsEl.textContent = 'PAN: ' + Math.round(openViewport.scrollLeft) + ', ' + Math.round(openViewport.scrollTop) + ' · DESIGNS: ' + (openViewport.getAttribute('data-visible-count') || '0');
        }
      });

      document.querySelectorAll('[data-radar-zone]').forEach(function (beacon) {
        beacon.addEventListener('click', function () {
          var zid = beacon.getAttribute('data-radar-zone');
          activeBoardCat = 'all';
          document.querySelectorAll('[data-board-cat]').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-board-cat') === 'all'); });
          recalcOpenBoardSize();
          var zone = document.querySelector('[data-zone-id="' + zid + '"]');
          if (zone && zone.scrollIntoView) zone.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        });
      });

      var bZoomIn = document.getElementById('boardZoomIn');
      var bZoomOut = document.getElementById('boardZoomOut');
      var bCenter = document.getElementById('boardRecenterBtn');
      var bZoomReadout = document.getElementById('boardZoomReadout');
      var setBoardZoom = function (next) {
        boardZoom = Math.max(0.65, Math.min(1.4, next));
        if (bZoomReadout) bZoomReadout.textContent = Math.round(boardZoom * 100) + '%';
        recalcOpenBoardSize();
      };
      if (bZoomIn) bZoomIn.addEventListener('click', function () { setBoardZoom(boardZoom + 0.12); });
      if (bZoomOut) bZoomOut.addEventListener('click', function () { setBoardZoom(boardZoom - 0.12); });
      if (bCenter) bCenter.addEventListener('click', function () {
        boardZoom = 1;
        if (bZoomReadout) bZoomReadout.textContent = '100%';
        openViewport.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
        recalcOpenBoardSize();
      });

      recalcOpenBoardSize();
      updateDockPreview();
    }
  }

  syncSavedButtons();
})();
