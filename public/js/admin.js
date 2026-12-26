(function () {
  var stage = document.getElementById('adminStage3d');
  var shell = document.getElementById('adminDevice3dShell');
  var face = document.getElementById('adminPreviewFace');
  var back = document.getElementById('adminPreviewBack');
  var fileInput = document.getElementById('adminDesignFileInput');
  var nameInput = document.getElementById('adminSkinName');
  var swatchInput = document.getElementById('adminSwatchHex');
  var accentInput = document.getElementById('adminAccentHex');
  var sheetCatSelect = document.getElementById('adminSheetCategory');
  var kindSelect = document.getElementById('adminProductKind');
  var labelEl = document.getElementById('adminPreviewLabel');

  if (!stage || !shell || !face) return;

  var rotX = 6;
  var rotY = 20;
  var zoom = 1;
  var dragging = false;
  var startX = 0;
  var startY = 0;
  var ox = 6;
  var oy = 20;

  var updateRot = function () {
    shell.style.transform = 'rotateX(' + rotX.toFixed(1) + 'deg) rotateY(' + rotY.toFixed(1) + 'deg) scale(' + zoom.toFixed(2) + ')';
  };
  updateRot();

  stage.addEventListener('pointerdown', function (e) {
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    ox = rotX;
    oy = rotY;
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    rotY = oy + (e.clientX - startX) * 0.5;
    rotX = Math.max(-55, Math.min(55, ox - (e.clientY - startY) * 0.4));
    updateRot();
  });
  var stop = function () { dragging = false; };
  stage.addEventListener('pointerup', stop);
  stage.addEventListener('pointercancel', stop);

  var currentMockup = 'phone';
  var applyAdminClasses = function () {
    var finish = sheetCatSelect ? sheetCatSelect.value : 'roll';
    shell.className = 'device-3d-shell is-' + currentMockup + ' finish-' + finish;
  };

  document.querySelectorAll('[data-admin-mockup]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      currentMockup = btn.getAttribute('data-admin-mockup') || 'phone';
      document.querySelectorAll('[data-admin-mockup]').forEach(function (b) {
        b.classList.toggle('is-active', b === btn);
      });
      applyAdminClasses();
      if (labelEl) labelEl.textContent = (nameInput && nameInput.value ? nameInput.value : '3D LIVE PREVIEW') + ' · ' + currentMockup.toUpperCase();
    });
  });

  if (sheetCatSelect) {
    sheetCatSelect.addEventListener('change', function () {
      if (kindSelect && sheetCatSelect.value === 'roll') kindSelect.value = 'vinyl_roll';
      else if (kindSelect && kindSelect.value === 'vinyl_roll' && sheetCatSelect.value !== 'roll') kindSelect.value = 'printed_sheet';
      applyAdminClasses();
    });
  }
  if (kindSelect && sheetCatSelect) {
    kindSelect.addEventListener('change', function () {
      if (kindSelect.value === 'vinyl_roll') sheetCatSelect.value = 'roll';
      else if (sheetCatSelect.value === 'roll') sheetCatSelect.value = 'embossed';
      applyAdminClasses();
    });
  }

  document.querySelectorAll('[data-admin-angle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var preset = btn.getAttribute('data-admin-angle');
      if (preset === 'back') { rotX = 0; rotY = 0; }
      else if (preset === 'three-quarter') { rotX = 8; rotY = 28; }
      else if (preset === 'side') { rotX = 0; rotY = 72; }
      else if (preset === 'front') { rotX = 0; rotY = 180; }
      updateRot();
    });
  });

  var zIn = document.getElementById('adminZoomIn');
  var zOut = document.getElementById('adminZoomOut');
  var zReset = document.getElementById('adminZoomReset');
  if (zIn) zIn.addEventListener('click', function () { zoom = Math.min(1.6, zoom + 0.15); updateRot(); });
  if (zOut) zOut.addEventListener('click', function () { zoom = Math.max(0.7, zoom - 0.15); updateRot(); });
  if (zReset) zReset.addEventListener('click', function () { rotX = 6; rotY = 20; zoom = 1; updateRot(); });

  if (swatchInput) {
    swatchInput.addEventListener('input', function () {
      face.style.setProperty('--swatch', swatchInput.value);
      if (back) back.style.setProperty('--swatch', swatchInput.value);
    });
  }
  if (accentInput) {
    accentInput.addEventListener('input', function () {
      face.style.setProperty('--accent', accentInput.value);
      if (back) back.style.setProperty('--accent', accentInput.value);
    });
  }
  if (fileInput) {
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      var url = URL.createObjectURL(file);
      face.style.setProperty('--wrap-img', "url('" + url + "')");
      if (back) back.style.setProperty('--wrap-img', "url('" + url + "')");
    });
  }
})();
