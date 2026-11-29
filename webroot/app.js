/* HiFi SRC Bypass - WebUI front-end  (universal)
 *
 * Talks to bin/hifi through the KernelSU / APatch root bridge.
 * Every command is a plain shell line, so it also works from a terminal.
 *
 * ---------------------------------------------------------------------------
 * Universal version.  Everything that used to be pinned to a single model is
 * now discovered on the device:
 *
 *   - module id is hifi_src_bypass (the controller resolves its own dir)
 *   - the audio policy file(s) to patch are found at runtime, so the policy
 *     box shows one or more real paths instead of one hard-coded OnePlus path
 *   - the patcher auto-detects the QTI vs AOSP dialect, so the same module
 *     works on OnePlus / Redmi / Xiaomi / Samsung / Pixel ...
 *
 * The root bridge contract is unchanged and is the one KernelSU documents:
 *
 *       ksu.exec(command, optionsAsJsonString, callbackNameAsString)
 *
 * i.e. the callback is the *NAME* of a function registered on `window`, and
 * the options argument is a JSON *string* -- that is literally what the
 * official `kernelsu` npm library does:
 *
 *       ksu.exec(command, JSON.stringify(options), callbackFuncName)
 *
 * We probe every plausible signature, remember the one that actually calls
 * back, and show the negotiation result in the on-page self test.
 * ---------------------------------------------------------------------------
 */
(function () {
  'use strict';

  var MOD_ID = 'hifi_src_bypass';
  var CANDIDATES = [
    '/data/adb/modules/' + MOD_ID,
    '/data/adb/modules_update/' + MOD_ID
  ];

  /* how long to wait for a callback before declaring a call form dead */
  var PROBE_GRACE = 1500;    /* negotiation - a working form answers at once  */
  var CMD_GRACE = 120000;    /* real command - apply/restore restart audio    */

  /* the ceilings bin/hifi accepts.  192 kHz is deliberately first-class:
     it is the universal 96 kHz compatibility step. */
  var RATES = [
    [96000, '96 kHz'],
    [176400, '176.4 kHz'],
    [192000, '192 kHz'],
    [352800, '352.8 kHz'],
    [384000, '384 kHz']
  ];

  /* global mixer work rate.  AudioPolicyManager picks the MAXIMUM of a mixed
     output's rate list, so the module rewrites the mixer mixPort to hold this
     rate ALONE -- that is why these are the only choices offered. */
  var MIXERS = [
    [44100, '44.1 kHz', 'Avoid SRC with 44.1 kHz music (recommended)'],
    [48000, '48 kHz', 'Factory default'],
    [192000, '192 kHz', 'High-rate upsampling'],
    [384000, '384 kHz', 'Maximum · high-end devices']
  ];

  /* The vendor HiFi port ("hifi_playback") is the one USB audio ACTUALLY plays
     through on Qualcomm / OnePlus style ROMs -- deep_buffer just sits in standby.
     It ships [dynamic], so the policy pins it to the DAC maximum and resamples
     everything up.  Pinning it to the rate YOUR library uses makes that content
     played back with no resampling; everything else is resampled UP (lossless band-limited
     interpolation), never DOWN (which would discard the ultrasonic band). */
  var HIFIS = [
    ['auto', 'auto', 'Factory behavior: follows DAC maximum'],
    [44100, '44.1 kHz', '44.1 kHz music'],
    [48000, '48 kHz', '48 kHz audio'],
    [96000, '96 kHz', '96 kHz masters'],
    [176400, '176.4 kHz', '176.4k'],
    [192000, '192 kHz', 'Studio master / hi-res audio'],
    [352800, '352.8 kHz', '352.8k'],
    [384000, '384 kHz', '384 kHz masters · high-end devices']
  ];

  var PRESETS = {
    /* 自动识别：不预设任何参数，交给设备端读小尾巴上报的能力后自己决定 */
    'auto': { auto: true, label: 'Auto Detect' },
    '384k': { mixer: 48000, max: 384000, bits: 32, label: '384 kHz Maximum' },
    '192k': { mixer: 48000, max: 192000, bits: 24, label: '192 kHz Studio Master' },
    '96k':  { mixer: 48000, max: 96000,  bits: 24, label: '96 kHz Hi-Res' },
    '44k':  { mixer: 44100, max: 384000, bits: 32, label: '44.1 kHz Music Match' },
    '192mix': { mixer: 192000, max: 384000, bits: 32, label: '192 kHz Global Mixer' },
    '384mix': { mixer: 384000, max: 384000, bits: 32, label: '384 kHz Global Mixer' }
  };

  /* bit-depth ceiling.  16-bit is always kept as the baseline, so these are
     ceilings, not exclusive choices: 24 => 16+24, 32 => 16+24+32. */
  var BITS = [
    [16, '16-bit', '16-bit only'],
    [24, '24-bit', '16 + 24bit'],
    [32, '32-bit', '16 + 24 + 32-bit (default)']
  ];

  /* 扬声器/听筒端口采样率档位。auto = 原厂不动；数字 = 钉死为该值。
     独立于全局混音率：混音器归 MIXERS 管，扬声器归这里管。 */
  var SPK_RATES = [
    ['auto', 'auto', 'Factory behavior (recommended)'],
    [44100, '44.1 kHz', '44.1 kHz music, no SRC if matched'],
    [48000, '48 kHz', '48 kHz audio, no SRC if matched'],
    [96000, '96 kHz', '96 kHz masters'],
    [192000, '192 kHz', '192 kHz masters'],
    [384000, '384 kHz', 'Maximum · high-end devices']
  ];
  var SPK_DSP = [
    [16, '16 (Off)', 'No enforced property (factory ADSP bit depth)'],
    [24, '24-bit', 'Force ADSP 24-bit (injected on apply, cleared on restore)'],
    [32, '32-bit', 'Force ADSP 32-bit (injected on apply, cleared on restore)']
  ];
  var SPK_BITS = [
    [16, '16-bit', 'Factory default'],
    [24, '24-bit', '16 + 24bit'],
    [32, '32-bit', '16 + 24 + 32bit']
  ];

  /* Smart PA loudspeaker gain tiers (tinymix control 23 on TFA9874-class
     devices).  0 = G_DEFAULT (factory, recommended); 1..6 = explicit +dB
     tiers that RAISE SPEAKER DRIVE POWER -- every click runs a two-step
     confirm on the device side as well (bin/hifi prints the warning). */
  var PA_GAINS = [
    [0, 'Factory 0 (recommended)'],
    [1, '+1dB'], [2, '+2dB'], [3, '+3dB'],
    [4, '+4dB'], [5, '+5dB'], [6, '+6dB']
  ];

  var state = {
    mod: null, mixer: 48000, max: 384000, bits: 32, hifi: 'auto',
    spk: 'auto', spkBits: 16, spkDsp: 16,
    paGain: null, paBoost: null,       /* smart PA knobs from `hifi json` */
    paConfirm: null,                   /* first click of the two-step confirm */
    paLastNonZero: 1,                  /* remembered non-zero tier for A/B audition */
    restart: true, applied: false, enabled: 1,
    bridge: null,          /* which window object answered                   */
    form: null,            /* which call signature that object speaks        */
    last: null,            /* last raw result, for the self test             */
    bg: { slots: [], active: -1, opacity: 1 }
  };

  /* ------------------------------------------------- background image system
   * Six slots: three builtin presets (webroot/bg/bgN.jpg, shipped assets) and
   * three user slots whose dataURL bodies live in localStorage keys
   * hifi.bg.uc1..3 (one key per slot, each under the per-key quota).  Slot
   * metadata (names, active slot, opacity) lives in hifi.bg.meta.  active:-1
   * means the background is off.  opacity is the FOREGROUND PANEL opacity in
   * percent (0..100, default 50): it drives --fg-alpha, so with a background
   * active the cards/pills go translucent while text stays opaque.  Quality
   * policy: NO downsampling and no lossy transcoding by default -- the crop
   * is exported exactly as drawn (PNG lossless, or the original JPEG format
   * at quality 0.92); only when the export exceeds the storage budget do we
   * (1) retry as PNG, then (2) downscale once, and the user is told about
   * any scaling. */
  var BG_BUILTIN = [
    { key: 'bg1', name: 'Preset 1' },
    { key: 'bg2', name: 'Preset 2' },
    { key: 'bg3', name: 'Preset 3' }
  ];
  var BG_CUSTOM = ['uc1', 'uc2', 'uc3'];
  var BG_META_KEY = 'hifi.bg.meta.en';
  var BG_BUDGET = 2.5 * 1024 * 1024;   /* max dataURL chars per custom slot */
  var BG_JPEG_QUALITY = 0.92;

  function bgStore() {
    try { return window.localStorage; } catch (e) { return null; }
  }

  function bgLoadMeta() {
    var st = bgStore();
    if (!st) return null;
    try {
      var v = JSON.parse(st.getItem(BG_META_KEY) || 'null');
      return (v && typeof v === 'object') ? v : null;
    } catch (e) { return null; }
  }

  function bgSaveMeta() {
    var st = bgStore();
    if (!st) return;
    var names = {};
    state.bg.slots.forEach(function (s) { names[s.key] = s.name; });
    try {
      st.setItem(BG_META_KEY, JSON.stringify({
        active: state.bg.active, opacity: state.bg.opacity, names: names
      }));
    } catch (e) { /* quota hit on a tiny key: nothing sensible to do */ }
  }

  function bgLoadCustom(key) {
    var st = bgStore();
    if (!st) return null;
    try { return st.getItem('hifi.bg.' + key) || null; } catch (e) { return null; }
  }

  function bgSlotUrl(slot) {
    if (state.bg.active < 0) return null;
    var s = state.bg.slots[state.bg.active];
    if (!s) return null;
    return s.custom ? bgLoadCustom(s.key) : ('bg/' + s.key + '.jpg');
  }

  /* apply the current slot to the body css variables (fixed ::before layer).
     When the background is on, --fg-alpha carries the panel opacity percent
     from the slider (cards mix var(--panel) at that % over the image); off
     means full opacity, but the slider value itself is kept in meta. */
  function bgApply() {
    var b = document.body;
    if (!b) return;
    var root = document.documentElement;
    var url = bgSlotUrl();
    if (!url) {
      b.style.setProperty('--bg-img', 'none');
      b.style.setProperty('--fg-alpha', '100');
      b.classList.remove('has-bg');
      root.classList.remove('has-bg');
    } else {
      b.style.setProperty('--bg-img', 'url("' + url + '")');
      b.classList.add('has-bg');
      /* html keeps the class too: its var(--bg) background would otherwise
         paint over the fixed layer, and :has() is not safe on older WebViews */
      root.classList.add('has-bg');
      b.style.setProperty('--fg-alpha', String(state.bg.opacity));
    }
  }

  function bgInit() {
    state.bg.slots = [];
    BG_BUILTIN.forEach(function (b) {
      state.bg.slots.push({ name: b.name, custom: false, key: b.key });
    });
    BG_CUSTOM.forEach(function (k) {
      state.bg.slots.push({ name: '', custom: true, key: k });
    });
    var meta = bgLoadMeta();
    if (meta) {
      state.bg.active = Number(meta.active) | 0;
      if (state.bg.active < -1 || state.bg.active >= state.bg.slots.length) state.bg.active = -1;
      /* opacity is the PANEL percent 0..100 (default 50).  Older drafts of
         this feature stored a background opacity 0..1 -- map 0/1 to 100 so
         those users do not end up with an invisible panel. */
      var op = Number(meta.opacity);
      if (isNaN(op)) op = 50;
      if (op === 0 || op === 1) op = 100;
      state.bg.opacity = Math.min(100, Math.max(0, Math.round(op)));
      var names = meta.names || {};
      state.bg.slots.forEach(function (s) {
        if (typeof names[s.key] === 'string' && names[s.key]) s.name = names[s.key];
      });
    } else {
      state.bg.active = -1;
      state.bg.opacity = 50;
    }
    bgApply();
    bgRender();
  }

  function bgRender() {
    var host = $('pillBg');
    if (!host) return;
    host.innerHTML = '';
    var st = bgStore();
    state.bg.slots.forEach(function (s, i) {
      var el = document.createElement('button');
      var has = s.custom ? !!bgLoadCustom(s.key) : true;
      var label = s.custom ? (has ? (s.name || ('Custom ' + (i - 2))) : 'Empty slot ' + (i - 2)) : s.name;
      el.className = 'pill' + (state.bg.active === i ? ' sel' : '');
      el.textContent = label;
      var em = document.createElement('em');
      em.textContent = s.custom
        ? (has ? ('Custom · ' + Math.round(bgLoadCustom(s.key).length / 1024) + 'KB') : 'Edit to upload')
        : 'Built-in preset';
      el.appendChild(em);
      el.dataset.slot = String(i);
      host.appendChild(el);
    });
    var ed = document.createElement('button');
    ed.className = 'pill';
    ed.textContent = 'Edit';
    var edm = document.createElement('em');
    edm.textContent = 'Rename / upload / crop';
    ed.appendChild(edm);
    ed.dataset.slot = 'edit';
    host.appendChild(ed);
    var cur = state.bg.active >= 0 ? state.bg.slots[state.bg.active] : null;
    var line = $('bgState');
    if (line) {
      if (!cur) {
        line.textContent = 'Background disabled. Tap any preset to enable.';
      } else if (!cur.custom) {
        line.textContent = 'Current: "' + cur.name + '" (built-in). Tap Edit to rename.';
      } else {
        var has = bgLoadCustom(cur.key);
        line.textContent = has
          ? 'Current: "' + (cur.name || cur.key) + '" (custom · ' + Math.round(has.length / 1024) + 'KB)'
          : 'Current: empty slot ' + cur.key + '. Choose an image to use this slot.';
      }
    }
    /* keep the editor name input in sync with the selected slot */
    var inp = $('bgName');
    if (inp && cur) inp.value = cur.name;
    var ov = $('bgOpacityVal');
    if (ov) ov.textContent = state.bg.opacity + '%';
    var os = $('bgOpacity');
    if (os) os.value = String(state.bg.opacity);
    if (st === null && line) {
      line.textContent += ' (localStorage unavailable; settings cannot be saved)';
    }
  }

  /* like bgRender, but deferred: the pill host is re-rendered from inside a
     click on one of its own pills.  The document-level pill delegate runs
     LATER in the same bubble and reads el.parentNode -- replacing the host
     children synchronously detaches that pill and makes the delegate throw. */
  function bgRenderSoon() { setTimeout(bgRender, 0); }

  function bgSelect(i) {
    state.bg.active = i;
    bgApply();
    bgSaveMeta();
    bgRenderSoon();
  }

  /* ------------------------------------------------ crop editor (canvas 2D) */
  var BG_RATIOS = [
    ['9:19.5', '9:19.5 (full screen, recommended)', 9 / 19.5],
    ['9:16', '9:16 (standard)', 9 / 16],
    ['3:4', '3:4', 3 / 4],
    ['1:1', '1:1', 1],
    ['fit', 'Fit device screen', 0]                  /* 0 = measured from viewport */
  ];
  var BG_MAX_ZOOM = 5;
  var bgEdit = {
    img: null, jpeg: false, ratio: '9:19.5',
    fw: 0, fh: 0, fx: 0, fy: 0,
    k: 1,
    dx: 0, dy: 0,
    lastX: 0, lastY: 0, pinch: 0, dpr: 1
  };

  function bgRatioValue() {
    for (var i = 0; i < BG_RATIOS.length; i++) {
      if (BG_RATIOS[i][0] === bgEdit.ratio) {
        return BG_RATIOS[i][2] || (window.innerWidth / Math.max(1, window.innerHeight));
      }
    }
    return 9 / 19.5;
  }

  function bgCanvasSize() {
    var c = $('bgCanvas');
    var cw = (c.parentNode.clientWidth || c.clientWidth || 320) - 2;
    var m = Math.max(6, Math.round(cw * 0.03));
    var fw = Math.max(120, cw - m * 2);
    var fh = Math.max(120, Math.round(fw / bgRatioValue()));
    var dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    c.style.height = (fh + m * 2) + 'px';
    c.width = Math.round((fw + m * 2) * dpr);
    c.height = Math.round((fh + m * 2) * dpr);
    bgEdit.fw = fw; bgEdit.fh = fh; bgEdit.fx = m; bgEdit.fy = m;
    bgEdit.dpr = dpr;
    return { w: fw + m * 2, h: fh + m * 2 };
  }

  function bgMinScale() {
    var img = bgEdit.img;
    if (!img) return 0.01;
    return Math.max(bgEdit.fw / img.width, bgEdit.fh / img.height);
  }

  function bgClamp() {
    var kmin = bgMinScale();
    bgEdit.k = Math.min(kmin * BG_MAX_ZOOM, Math.max(kmin, bgEdit.k));
    function axis(d, f, span, size) {
      var lo = Math.min(f, f + span - size), hi = Math.max(f, f + span - size);
      return Math.min(hi, Math.max(lo, d));
    }
    bgEdit.dx = axis(bgEdit.dx, bgEdit.fx, bgEdit.fw, bgEdit.img.width * bgEdit.k);
    bgEdit.dy = axis(bgEdit.dy, bgEdit.fy, bgEdit.fh, bgEdit.img.height * bgEdit.k);
  }

  function bgCanvasOpen(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        bgCanvasSize();
        bgEdit.img = img;
        bgEdit.jpeg = /image\/jpe?g/i.test(String(file.type || ''));
        bgEdit.k = bgMinScale();
        bgEdit.dx = bgEdit.fx + (bgEdit.fw - img.width * bgEdit.k) / 2;
        bgEdit.dy = bgEdit.fy + (bgEdit.fh - img.height * bgEdit.k) / 2;
        bgCanvasDraw();
        $('bgEditor').hidden = false;
        bgMsg('Loaded ' + img.width + '×' + img.height + '. Drag or pinch to position, then tap Save Cropped Area.');
      };
      img.onerror = function () { bgMsg('Image could not be loaded. Try another.'); };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  function bgCanvasDraw() {
    var c = $('bgCanvas');
    var ctx = c.getContext('2d');
    var d = bgEdit.dpr || 1;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, c.width / d, c.height / d);
    if (!bgEdit.img) return;
    bgClamp();
    var lw = c.width / d, lh = c.height / d;
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.fillRect(0, 0, lw, lh);
    ctx.drawImage(bgEdit.img, bgEdit.dx, bgEdit.dy,
                  bgEdit.img.width * bgEdit.k, bgEdit.img.height * bgEdit.k);
    ctx.fillStyle = 'rgba(0,0,0,.5)';
    ctx.fillRect(0, 0, lw, bgEdit.fy);
    ctx.fillRect(0, bgEdit.fy + bgEdit.fh, lw, lh - bgEdit.fy - bgEdit.fh);
    ctx.fillRect(0, bgEdit.fy, bgEdit.fx, bgEdit.fh);
    ctx.fillRect(bgEdit.fx + bgEdit.fw, bgEdit.fy, lw - bgEdit.fx - bgEdit.fw, bgEdit.fh);
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(bgEdit.fx + 1, bgEdit.fy + 1, bgEdit.fw - 2, bgEdit.fh - 2);
  }

  function bgScaleAt(factor, px, py) {
    if (!bgEdit.img) return;
    var k0 = bgEdit.k;
    var kmin = bgMinScale();
    var k1 = Math.min(kmin * BG_MAX_ZOOM, Math.max(kmin, k0 * factor));
    if (k1 === k0) return;
    px = (px === undefined) ? bgEdit.fx + bgEdit.fw / 2 : px;
    py = (py === undefined) ? bgEdit.fy + bgEdit.fh / 2 : py;
    bgEdit.dx = px - (px - bgEdit.dx) * (k1 / k0);
    bgEdit.dy = py - (py - bgEdit.dy) * (k1 / k0);
    bgEdit.k = k1;
    bgClamp();
    bgCanvasDraw();
  }

  function bgSetRatio(key) {
    bgEdit.ratio = key;
    setTimeout(bgRenderRatio, 0);
    if (bgEdit.img) {
      bgCanvasSize();
      bgEdit.k = bgMinScale();
      bgEdit.dx = bgEdit.fx + (bgEdit.fw - bgEdit.img.width * bgEdit.k) / 2;
      bgEdit.dy = bgEdit.fy + (bgEdit.fh - bgEdit.img.height * bgEdit.k) / 2;
      bgCanvasDraw();
    }
  }

  function bgRenderRatio() {
    var host = $('bgRatio');
    if (!host) return;
    host.innerHTML = '';
    BG_RATIOS.forEach(function (r) {
      var el = document.createElement('button');
      el.className = 'pill' + (bgEdit.ratio === r[0] ? ' sel' : '');
      el.textContent = r[1];
      el.dataset.ratio = r[0];
      host.appendChild(el);
    });
  }

  function bgExport() {
    var img = bgEdit.img;
    var d = bgEdit.dpr || 1;
    var off = document.createElement('canvas');
    off.width = Math.round(bgEdit.fw * d);
    off.height = Math.round(bgEdit.fh * d);
    var octx = off.getContext('2d');
    octx.scale(d, d);
    octx.drawImage(img, bgEdit.dx - bgEdit.fx, bgEdit.dy - bgEdit.fy,
                   img.width * bgEdit.k, img.height * bgEdit.k);
    return bgEdit.jpeg ? off.toDataURL('image/jpeg', BG_JPEG_QUALITY)
                       : off.toDataURL('image/png');
  }

  function bgExportScaled(w, h) {
    var img = bgEdit.img;
    var d = bgEdit.dpr || 1;
    var off = document.createElement('canvas');
    off.width = w; off.height = h;
    off.getContext('2d').drawImage(img, (bgEdit.dx - bgEdit.fx) * (w / (bgEdit.fw * d)),
                                   (bgEdit.dy - bgEdit.fy) * (h / (bgEdit.fh * d)),
                                   img.width * bgEdit.k * (w / (bgEdit.fw * d)),
                                   img.height * bgEdit.k * (h / (bgEdit.fh * d)));
    return bgEdit.jpeg ? off.toDataURL('image/jpeg', BG_JPEG_QUALITY)
                       : off.toDataURL('image/png');
  }

  function bgSave() {
    if (!bgEdit.img) { bgMsg('Choose an image before saving.'); return; }
    var slotIdx = bgPickTarget();
    if (slotIdx < 0) { bgMsg('No slot available.'); return; }
    var slot = state.bg.slots[slotIdx];
    var data = bgExport();
    var over = data.length - BG_BUDGET;
    if (over > 0) {
      if (bgEdit.jpeg) {
        var d = bgEdit.dpr || 1;
        data = bgExportScaled(Math.round(bgEdit.fw * d), Math.round(bgEdit.fh * d));
      }
      if (data.length > BG_BUDGET) {
        var d2 = bgEdit.dpr || 1;
        var k = Math.sqrt(BG_BUDGET / data.length) * 0.98;
        var w = Math.max(1, Math.round(bgEdit.fw * d2 * k));
        var h = Math.max(1, Math.round(bgEdit.fh * d2 * k));
        data = bgExportScaled(w, h);
        if (data.length > BG_BUDGET) {
          bgMsg('Cannot save: exported image is approximately ' + bgKb(data.length) + 'KB, exceeding the 2.5 MB slot limit by ' +
                bgKb(data.length - BG_BUDGET) + 'KB, even after resizing to ' + w + '×' + h +
                '. Crop a smaller area and save again.');
          return;
        }
        bgMsg('Resized to ' + w + '×' + h + ' to fit storage (reduced by ' +
              Math.round((1 - k) * 100) + '%). Choose a smaller crop to avoid resizing.');
      }
    }
    var st = bgStore();
    if (!st) { bgMsg('localStorage unavailable; cannot save custom images.'); return; }
    var total = 0;
    BG_CUSTOM.forEach(function (k2) { total += (bgLoadCustom(k2) || '').length; });
    if ((bgLoadCustom(slot.key) || '').length > 0) {
      if (!window.confirm('Slot "' + (slot.name || slot.key) + '" already has an image (three custom slots total ' +
          bgKb(total) + 'KB, max 2.5 MB each). Overwrite?')) return;
    }
    try {
      st.setItem('hifi.bg.' + slot.key, data);
    } catch (e) {
      bgMsg('Save failed: storage quota exceeded. This image is about ' + bgKb(data.length) +
            'KB. Crop it smaller or clear another slot.');
      return;
    }
    if (!slot.name) slot.name = 'Custom image ' + (slotIdx - 2);
    bgSaveMeta();
    bgRender();
    bgMsg('Saved to "' + slot.name + '" (' + bgKb(data.length) + 'KB).');
  }

  function bgPickTarget() {
    var cur = state.bg.active >= 0 ? state.bg.slots[state.bg.active] : null;
    if (cur && cur.custom) return state.bg.active;
    for (var i = 3; i < 6; i++) {
      if (!bgLoadCustom(state.bg.slots[i].key)) return i;
    }
    return state.bg.active >= 3 ? state.bg.active : 3;
  }

  function bgClear() {
    var cur = state.bg.active >= 0 ? state.bg.slots[state.bg.active] : null;
    if (!cur || !cur.custom) { bgMsg('Select a custom slot (1–3) before clearing it.'); return; }
    var st = bgStore();
    if (st) {
      try { st.removeItem('hifi.bg.' + cur.key); } catch (e) { /* ignore */ }
    }
    cur.name = '';
    bgSaveMeta();
    bgRender();
    bgMsg('Cleared slot ' + cur.key + ' .');
  }

  function bgRename() {
    if (state.bg.active < 0) { bgMsg('Select a slot before renaming.'); return; }
    var slot = state.bg.slots[state.bg.active];
    var inp = $('bgName');
    var name = String(inp.value || '').trim();
    if (!name) { bgMsg('Name cannot be empty.'); return; }
    slot.name = name;
    bgSaveMeta();
    bgRender();
    bgMsg('Renamed current slot to "' + name + '".');
  }

  function bgKb(n) { return Math.round(n / 1024); }

  function bgMsg(t) {
    var ed = $('bgEditor');
    if (ed && !ed.hidden) {
      var line = $('bgState');
      if (line) line.textContent = t;
    } else {
      toast(t);
    }
  }

  function bgBind() {
    var host = $('pillBg');
    if (!host) return;
    host.addEventListener('click', function (ev) {
      var el = ev.target.closest ? ev.target.closest('.pill') : null;
      if (!el) return;
      if (el.dataset.slot === 'edit') {
        var ed = $('bgEditor');
        ed.hidden = !ed.hidden;
        if (!ed.hidden) {
          bgRenderRatio();
          var c = $('bgCanvas');
          if (!bgEdit.img) { bgCanvasSize(); bgCanvasDraw(); }
          else { bgCanvasSize(); bgCanvasDraw(); }
        }
        bgRenderSoon();
        return;
      }
      bgSelect(Number(el.dataset.slot));
    });
    $('btnBgOff').addEventListener('click', function () {
      state.bg.active = -1;
      bgApply();
      bgSaveMeta();
      bgRenderSoon();
    });
    $('btnBgPick').addEventListener('click', function () { $('bgFile').click(); });
    $('bgFile').addEventListener('change', function () {
      var f = this.files && this.files[0];
      this.value = '';
      if (f) bgCanvasOpen(f);
    });
    $('btnBgSave').addEventListener('click', bgSave);
    $('btnBgClear').addEventListener('click', bgClear);
    $('btnBgRename').addEventListener('click', bgRename);
    $('bgName').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); bgRename(); }
    });
    $('bgOpacity').addEventListener('input', function () {
      state.bg.opacity = Math.min(100, Math.max(0, Math.round(Number(this.value) || 0)));
      var ov = $('bgOpacityVal');
      if (ov) ov.textContent = state.bg.opacity + '%';
      if (state.bg.active >= 0) {
        document.body.style.setProperty('--fg-alpha', String(state.bg.opacity));
      }
    });
    $('bgOpacity').addEventListener('change', function () {
      state.bg.opacity = Math.min(100, Math.max(0, Math.round(Number(this.value) || 0)));
      bgSaveMeta();
      bgApply();
    });

    var c = $('bgCanvas');
    var rhost = $('bgRatio');
    if (rhost) {
      rhost.addEventListener('click', function (ev) {
        var el = ev.target.closest ? ev.target.closest('.pill') : null;
        if (!el || !el.dataset.ratio) return;
        bgSetRatio(el.dataset.ratio);
      });
    }
    function bgPt(e) {
      var r = c.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) * (c.width / (r.width * (bgEdit.dpr || 1))) - 0,
        y: (e.clientY - r.top) * (c.height / (r.height * (bgEdit.dpr || 1))) - 0
      };
    }
    c.addEventListener('touchstart', function (e) {
      if (e.touches.length === 1) {
        var p = bgPt(e.touches[0]);
        bgEdit.lastX = p.x; bgEdit.lastY = p.y;
      } else if (e.touches.length === 2) {
        var p0 = bgPt(e.touches[0]), p1 = bgPt(e.touches[1]);
        bgEdit.pinch = Math.hypot(p0.x - p1.x, p0.y - p1.y);
        bgEdit.pinchX = (p0.x + p1.x) / 2; bgEdit.pinchY = (p0.y + p1.y) / 2;
      }
      e.preventDefault();
    }, { passive: false });
    c.addEventListener('touchmove', function (e) {
      if (e.touches.length === 1 && bgEdit.img) {
        var p = bgPt(e.touches[0]);
        bgEdit.dx += p.x - bgEdit.lastX;
        bgEdit.dy += p.y - bgEdit.lastY;
        bgEdit.lastX = p.x; bgEdit.lastY = p.y;
        bgCanvasDraw();
      } else if (e.touches.length === 2 && bgEdit.pinch > 0 && bgEdit.img) {
        var p0 = bgPt(e.touches[0]), p1 = bgPt(e.touches[1]);
        var d = Math.hypot(p0.x - p1.x, p0.y - p1.y);
        bgScaleAt(d / bgEdit.pinch, bgEdit.pinchX, bgEdit.pinchY);
        bgEdit.pinch = d;
        bgEdit.pinchX = (p0.x + p1.x) / 2; bgEdit.pinchY = (p0.y + p1.y) / 2;
      }
      e.preventDefault();
    }, { passive: false });
    c.addEventListener('touchend', function (e) {
      bgEdit.pinch = 0;
      if (e.touches.length === 1) {
        var p = bgPt(e.touches[0]);
        bgEdit.lastX = p.x; bgEdit.lastY = p.y;
      }
    });
    c.addEventListener('mousedown', function (e) {
      var p = bgPt(e);
      bgEdit.lastX = p.x; bgEdit.lastY = p.y;
      bgEdit.drag = true;
      e.preventDefault();
    });
    window.addEventListener('mousemove', function (e) {
      if (!bgEdit.drag || !bgEdit.img) return;
      var p = bgPt(e);
      bgEdit.dx += p.x - bgEdit.lastX;
      bgEdit.dy += p.y - bgEdit.lastY;
      bgEdit.lastX = p.x; bgEdit.lastY = p.y;
      bgCanvasDraw();
    });
    window.addEventListener('mouseup', function () { bgEdit.drag = false; });
    c.addEventListener('wheel', function (e) {
      if (!bgEdit.img) return;
      e.preventDefault();
      var p = bgPt(e);
      bgScaleAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, p.x, p.y);
    }, { passive: false });
  }

  var $ = function (id) { return document.getElementById(id); };

  /* ------------------------------------------------------------ root bridge */
  var BRIDGES = ['ksu', 'kernelsu', 'KernelSU', 'KsuWebUI',
                 'apatch', 'APatch', 'APatchWebUI'];

  function bridge() {
    for (var i = 0; i < BRIDGES.length; i++) {
      var b = window[BRIDGES[i]];
      if (b && typeof b.exec === 'function') { state.bridge = BRIDGES[i]; return b; }
    }
    return null;
  }

  var FORMS = ['name3-json', 'fn3-json', 'fn2', 'obj3', 'sync1'];
  var cbSeq = 0;

  function tryForm(b, form, cmd, grace) {
    return new Promise(function (resolve) {
      var settled = false;
      var cbName = 'hifisrc_cb_' + (++cbSeq);
      var timer = null;

      function finish(v) {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        try { delete window[cbName]; } catch (e) { /* ignore */ }
        resolve(v);
      }
      window[cbName] = function (errno, out, err) {
        finish({
          errno: Number(errno) || 0,
          stdout: out == null ? '' : String(out),
          stderr: err == null ? '' : String(err)
        });
      };
      function done(errno, out, err) {
        finish({ errno: Number(errno) || 0, stdout: out == null ? '' : String(out),
                 stderr: err == null ? '' : String(err) });
      }
      timer = setTimeout(function () { finish(null); }, grace);

      var r;
      try {
        if (form === 'name3-json')      r = b.exec(cmd, '{"cwd":"/"}', cbName);
        else if (form === 'fn3-json')   r = b.exec(cmd, '{"cwd":"/"}', done);
        else if (form === 'fn2')        r = b.exec(cmd, done);
        else if (form === 'obj3')       r = b.exec(cmd, { cwd: '/' }, done);
        else                            r = b.exec(cmd);
      } catch (e) {
        finish(null);
        return;
      }

      if (r && typeof r.then === 'function') {
        r.then(function (v) {
          if (typeof v === 'string') done(0, v, '');
          else done(v && v.errno, v && v.stdout, v && v.stderr);
        })['catch'](function (e) { done(-1, '', String(e)); });
        return;
      }
      if (typeof r === 'string') { done(0, r, ''); return; }
      if (r && typeof r === 'object' && 'errno' in r) { done(r.errno, r.stdout, r.stderr); return; }

    });
  }

  var negotiation = null;

  function negotiate(b) {
    if (negotiation) return negotiation;
    negotiation = (function () {
      var i = 0;
      function next() {
        if (i >= FORMS.length) throw new Error('ROOT_BRIDGE_NO_RESULT');
        var f = FORMS[i++];
        return tryForm(b, f, 'id -u', PROBE_GRACE).then(function (r) {
          if (!r) return next();
          state.form = f;
          state.probe = r;
          return f;
        });
      }
      return Promise.resolve().then(next);
    })();
    negotiation['catch'](function () { negotiation = null; });
    return negotiation;
  }

  function sh(cmd, depth) {
    depth = depth || 0;
    var b = bridge();
    if (!b) return Promise.reject(new Error('ROOT_BRIDGE_MISSING'));
    return Promise.resolve(state.form || negotiate(b))
      .then(function (form) { return tryForm(b, form, cmd, CMD_GRACE); })
      .then(function (r) {
        if (!r) {
          state.form = null;
          negotiation = null;
          if (depth === 0) return sh(cmd, 1);
          throw new Error('ROOT_BRIDGE_NO_RESULT');
        }
        state.last = { cmd: cmd, form: state.form, errno: r.errno,
                       stdout: r.stdout, stderr: r.stderr };
        return r;
      });
  }

  function q(p) { return "'" + String(p).replace(/'/g, "'\\''") + "'"; }

  /* ------------------------------------------------------------------- ui */
  function toast(msg, ms) {
    var t = document.querySelector('.toast');
    if (!t) {
      t = document.createElement('div');
      t.className = 'toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, ms || 2200);
  }

  function banner(msg, isErr) {
    var el = $('banner');
    if (!el) return;
    if (!msg) { el.classList.add('hidden'); return; }
    el.textContent = msg;
    el.classList.toggle('err', !!isErr);
    el.classList.remove('hidden');
  }

  function fmtHz(v) {
    if (!v) return '—';
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return '—';
    return (n % 1000 === 0 ? n / 1000 : (n / 1000).toFixed(1)) + ' kHz';
  }

  function esc(t) {
    return String(t).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function clip(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n) + ' …(+' + (s.length - n) + 'B)' : s;
  }

  /* Enhanced terminal renderer: preserves exact plain-text in el.textContent
     while wrapping lines for pure-CSS line numbers and collapsible sections */
  function renderTerminal(el, rawText, allowFold) {
    if (!el) return;
    var txt = String(rawText == null ? '—' : rawText);
    el.dataset.raw = txt;
    var lines = txt.split('\n');
    if (lines.length <= 1 && (txt === '—' || !txt)) {
      el.textContent = txt || '—';
      return;
    }
    var html = [];
    var inSec = false;
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      var isSecHd = allowFold && /^(\s*===|\s*\[[0-9a-zA-Z]+\]|\s*[①②③④⑤⑥⑦⑧])/.test(l);
      var cls = 'log-line';
      if (isSecHd) cls += ' hl-sec log-sec-hd';
      else if (/✅|已生效|已挂载|RUNNING|PCM_24|PCM_32/.test(l)) cls += ' hl-ok';
      else if (/⚠|失败|未生效|被拒|不支持/.test(l)) cls += ' hl-warn';

      var nl = i < lines.length - 1 ? '\n' : '';
      if (isSecHd) {
        if (inSec) html.push('</div></div>');
        html.push('<div class="log-sec"><span class="' + cls + '">' + esc(l) + nl + '</span><div class="log-sec-body">');
        inSec = true;
      } else {
        html.push('<span class="' + cls + '">' + esc(l) + nl + '</span>');
      }
    }
    if (inSec) html.push('</div></div>');
    el.innerHTML = html.join('');
  }

  function copyTerminal(boxId, btnEl) {
    var el = $(boxId);
    if (!el) return;
    var text = el.dataset.raw || el.textContent || '';
    if (!text || text === '—') {
      toast('No log content to copy');
      return;
    }
    function ok() {
      toast('Copied to clipboard (' + text.length + ' characters)');
      if (btnEl) {
        var orig = btnEl.textContent;
        btnEl.textContent = 'Copied ✓';
        setTimeout(function () { btnEl.textContent = orig; }, 1400);
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok)['catch'](function () { fallbackCopy(text, ok); });
    } else {
      fallbackCopy(text, ok);
    }
  }

  function fallbackCopy(text, onOk) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      onOk();
    } catch (e) {
      toast('Copy failed. Long-press the log to select and copy manually.');
    }
  }

  function toggleFoldTerminal(boxId, btnEl) {
    var el = $(boxId);
    if (!el) return;
    var secs = el.querySelectorAll('.log-sec');
    if (!secs.length) {
      toast('Run verification first to generate a report');
      return;
    }
    var anyOpen = false;
    for (var i = 0; i < secs.length; i++) {
      if (!secs[i].classList.contains('collapsed')) { anyOpen = true; break; }
    }
    for (var j = 0; j < secs.length; j++) {
      secs[j].classList.toggle('collapsed', anyOpen);
    }
    if (btnEl) btnEl.textContent = anyOpen ? 'Expand All' : 'Collapse Sections';
  }

  function currentPreset() {
    if (Number(state.max) === 384000 && Number(state.mixer) === 384000) return '384mix';
    if (Number(state.max) === 384000 && Number(state.mixer) === 192000) return '192mix';
    if (Number(state.max) === 384000 && Number(state.mixer) === 44100) return '44k';
    if (Number(state.max) === 384000 && Number(state.mixer) === 48000) return '384k';
    if (Number(state.max) === 192000 && Number(state.mixer) === 48000) return '192k';
    if (Number(state.max) === 96000 && Number(state.mixer) === 48000) return '96k';
    return null;
  }

  function renderPills() {
    var host = $('pillMax');
    host.innerHTML = '';
    RATES.forEach(function (r) {
      var b = document.createElement('button');
      b.className = 'pill' + (Number(state.max) === r[0] ? ' sel' : '');
      b.dataset.v = r[0];
      b.textContent = r[1];
      if (r[0] === 96000) b.title = 'Hi-Res · 96 kHz / 24-bit';
      if (r[0] === 384000) b.title = 'CX31993 / DAC supporting 384 kHz';
      host.appendChild(b);
    });
    var mh = $('pillMixer');
    if (mh) {
      mh.innerHTML = '';
      MIXERS.forEach(function (m) {
        var el = document.createElement('button');
        el.className = 'pill' + (Number(state.mixer) === m[0] ? ' sel' : '');
        el.dataset.v = m[0];
        el.textContent = m[1];
        var em = document.createElement('em');
        em.textContent = m[2];
        el.appendChild(em);
        mh.appendChild(el);
      });
    }
    var ph = $('pillHifi');
    if (ph) {
      ph.innerHTML = '';
      HIFIS.forEach(function (m) {
        var el = document.createElement('button');
        el.className = 'pill' + (String(state.hifi) === String(m[0]) ? ' sel' : '');
        el.dataset.h = m[0];
        el.textContent = m[1];
        var em = document.createElement('em');
        em.textContent = m[2];
        el.appendChild(em);
        ph.appendChild(el);
      });
    }
    var cur = currentPreset();
    Array.prototype.forEach.call($('pillPreset').children, function (b) {
      b.classList.toggle('sel', b.dataset.p === cur);
    });
    $('btnRestart').setAttribute('aria-checked', state.restart ? 'true' : 'false');
  }

  function renderBits() {
    var host = $('pillBits');
    if (!host) return;
    host.innerHTML = '';
    BITS.forEach(function (b) {
      var el = document.createElement('button');
      el.className = 'pill' + (Number(state.bits) === b[0] ? ' sel' : '');
      el.dataset.b = b[0];
      el.textContent = b[1];
      el.title = b[2];
      host.appendChild(el);
    });
  }

  function renderSpk() {
    var host = $('pillSpk');
    if (!host) return;
    host.innerHTML = '';
    SPK_RATES.forEach(function (r) {
      var el = document.createElement('button');
      el.className = 'pill' + (String(state.spk) === String(r[0]) ? ' sel' : '');
      el.dataset.v = r[0];
      el.textContent = r[1];
      var em = document.createElement('em');
      em.textContent = r[2];
      el.appendChild(em);
      host.appendChild(el);
    });
  }

  function renderSpkDsp() {
    var host = $('pillSpkDsp');
    if (!host) return;
    host.innerHTML = '';
    SPK_DSP.forEach(function (b) {
      var el = document.createElement('button');
      el.className = 'pill' + (Number(state.spkDsp) === b[0] ? ' sel' : '');
      el.dataset.d = b[0];
      el.textContent = b[1];
      el.title = b[2];
      host.appendChild(el);
    });
  }

  function renderSpkBits() {
    var host = $('pillSpkBits');
    if (!host) return;
    host.innerHTML = '';
    SPK_BITS.forEach(function (b) {
      var el = document.createElement('button');
      el.className = 'pill' + (Number(state.spkBits) === b[0] ? ' sel' : '');
      el.dataset.b = b[0];
      el.textContent = b[1];
      el.title = b[2];
      host.appendChild(el);
    });
  }

  /* Update the 7-segment stepped VU meter & A/B button label */
  function syncPaVisuals() {
    var cur = state.paGain === null || state.paGain === undefined ? 0 : Number(state.paGain);
    if (cur > 0) state.paLastNonZero = cur;
    var meter = $('paMeter');
    if (meter) {
      var segs = meter.querySelectorAll('.pa-seg');
      for (var i = 0; i < segs.length; i++) {
        var lv = Number(segs[i].dataset.lv);
        segs[i].classList.toggle('active', lv <= cur);
        segs[i].classList.toggle('armed', state.paConfirm !== null && lv === Number(state.paConfirm));
      }
    }
    var ro = $('paMeterReadout');
    if (ro) {
      if (state.paConfirm !== null) {
        ro.textContent = 'Confirm → ' + (state.paConfirm === 0 ? '0 dB' : '+' + state.paConfirm + ' dB');
        ro.className = 'pa-readout mono tabular warn';
      } else if (cur === 0) {
        ro.textContent = '0 dB · SAFE';
        ro.className = 'pa-readout mono tabular';
      } else if (cur <= 2) {
        ro.textContent = '+' + cur + ' dB · MILD BOOST';
        ro.className = 'pa-readout mono tabular warn';
      } else {
        ro.textContent = '+' + cur + ' dB · HIGH POWER';
        ro.className = 'pa-readout mono tabular danger';
      }
    }
    var abLbl = $('paAbLabel');
    if (abLbl) {
      var target = state.paLastNonZero || 1;
      abLbl.textContent = cur === 0
        ? ('A/B: Switch to +' + target + 'dB')
        : ('A/B: Return to factory 0 dB (current +' + cur + 'dB)');
    }
  }

  /* smart PA pills.  the selected tier comes from state.pa_gain, i.e. from
     the persisted CONFIG (json), never from a tinymix read -- the WebUI must
     not depend on root-only mixer control reads. */
  function renderPa() {
    var host = $('pillPa');
    if (!host) return;
    host.innerHTML = '';
    var cur = state.paGain === null ? 0 : Number(state.paGain);
    PA_GAINS.forEach(function (g) {
      var el = document.createElement('button');
      var armed = state.paConfirm === g[0];
      el.className = 'pill' + (cur === g[0] ? ' sel' : '') + (armed ? ' arm' : '');
      el.dataset.g = g[0];
      el.textContent = g[1];
      host.appendChild(el);
    });
    var st = $('paState');
    if (st) {
      if (state.paGain === null || state.paGain === undefined) {
        st.textContent = 'Current: not configured (factory 0)';
      } else if (Number(state.paGain) === 0) {
        st.textContent = 'Current: factory 0 (safest)';
      } else {
        st.textContent = 'Current: +' + Number(state.paGain) +
          'dB (above factory power; reset to 0 if distorted)';
      }
      if (state.paBoost !== null && state.paBoost !== undefined && Number(state.paBoost) !== 2) {
        st.textContent += '; boost ' + Number(state.paBoost) + ' (below factory 2; earlier clipping)';
      }
    }
    syncPaVisuals();
  }

  /* self test: everything we need to diagnose a failure remotely */
  function renderDiag() {
    var el = $('diagBox');
    if (!el) return;
    var L = [];
    L.push('Root bridge   : ' + (state.bridge || '— Not found'));
    L.push('Invocation mode    : ' + (state.form || '—') + '   [name3-json = exec(cmd, optsJson, cbName)]');
    L.push('Module folder    : ' + (state.mod || '— Unresolved'));
    L.push('Current settings: mixer ' + fmtHz(state.mixer) + ' / ceiling ' + fmtHz(state.max) +
           ' / bit depth ' + state.bits + 'bit');
    if (state.last) {
      L.push('Last command    : ' + state.last.cmd);
      L.push('  errno     : ' + state.last.errno);
      L.push('  stdout    : ' + (clip(state.last.stdout, 700) || '(empty)'));
      L.push('  stderr    : ' + (clip(state.last.stderr, 700) || '(empty)'));
    } else {
      L.push('Last command    : — No successful command yet');
    }
    renderTerminal(el, L.join('\n'), false);
  }

  function renderStatus(s) {
    state.mixer = Number(s.mixer_rate);
    state.max = Number(s.max_rate);
    state.hifi = s.hifi_rate || 'auto';
    state.bits = Number(s.bit_depth) || 32;
    state.spk = s.spk_rate || 'auto';
    state.spkBits = Number(s.spk_bits) || 16;
    state.spkDsp = Number(s.spk_dsp_bits) || 16;
    state.paGain = (s.pa_gain === undefined || s.pa_gain === null) ? null : Number(s.pa_gain);
    state.paBoost = (s.pa_boost === undefined || s.pa_boost === null) ? null : Number(s.pa_boost);
    state.paConfirm = null;
    state.restart = !(s.restart === 0 || s.restart === false);
    state.applied = !!s.applied;
    state.enabled = s.enabled === 0 ? 0 : 1;

    var verTxt = 'v' + (s.version || '?');
    $('badgeVersion').textContent = verTxt + ' · Studio 2.0 RC';
    var footVer = $('footVersion');
    if (footVer) footVer.textContent = verTxt;
    var badge = $('badgeApplied');
    var led = $('heroLed');
    if (s.enabled === 0) {
      badge.textContent = 'Pengaturan pabrik';
      badge.className = 'badge off';
      if (led) led.className = 'led-dot off';
    } else if (s.applied) {
      badge.textContent = 'Patch aktif';
      badge.className = 'badge on';
      if (led) led.className = 'led-dot on';
    } else {
      badge.textContent = 'Belum aktif';
      badge.className = 'badge off';
      if (led) led.className = 'led-dot off';
    }

    $('stApplied').textContent = s.applied ? 'Terpasang' : 'Belum terpasang';
    $('stMixer').textContent = fmtHz(s.mixer_rate);
    $('stMax').textContent = fmtHz(s.max_rate);
    var stHf = $('stHifi');
    if (stHf) stHf.textContent = (s.hifi_rate || 'auto') === 'auto'
      ? 'Auto (DAC maximum)' : fmtHz(s.hifi_rate) + ' (locked)';
    var stB = $('stBits');
    if (stB) stB.textContent = s.bit_depth ? (s.bit_depth + '-bit') : '—';
    var stS = $('stSpk');
    if (stS) stS.textContent = (s.spk_rate || 'auto') === 'auto'
      ? 'Auto (factory)' : fmtHz(s.spk_rate) + ' (locked)';
    var stSB = $('stSpkBits');
    if (stSB) stSB.textContent = state.spkBits + '-bit';
    var stDsp = $('stSpkDsp');
    if (stDsp) stDsp.textContent = Number(state.spkDsp) === 16
      ? '16 (Off)' : state.spkDsp + '-bit (forced)';
    $('stAudio').textContent = s.audioserver || '—';
    var dia = s.dialect && s.dialect !== 'unknown'
      ? ' / ' + (s.dialect === 'qti' ? 'AIDL' : 'HIDL') : '';
    $('stDevice').textContent = (s.device || '—') + ' / SDK ' + (s.sdk || '—') + dia;
    var stF = $('stFiles');
    if (stF) {
      var ok = Number(s.applied_files || 0), all = Number(s.total_files || 0);
      stF.textContent = all ? (ok + ' / ' + all + ' files') : '—';
    }
    var hOn = !(s.hal_enabled === 0 || s.hal_enabled === false);
    var hAll = Number(s.hal_files || 0), hOk = Number(s.hal_applied || 0);
    var stH = $('stHal');
    if (stH) {
      if (!hOn) stH.textContent = 'Disabled';
      else if (!hAll) stH.textContent = 'Library not present';
      else stH.textContent = hOk + ' / ' + hAll + ' libraries';
    }
    $('stTarget').textContent = s.target || 'Not found';
    renderTerminal($('logBox'), (s.log_tail || '').replace(/\n$/, '') || '—', false);

    if (s.old_module) {
      banner('⚠ Old OnePlus 13 module detected. Both edit the same audio policy. Uninstall the old module and reboot.', true);
    } else if (!state.applied) {
      banner('Patch belum terpasang. Audio masih memakai pengaturan asli. Tekan Terapkan & aktifkan, atau reboot.', false);
    } else if (hOn && hAll && !hOk) {
      banner('⚠ Policy patch active, but USB HAL (libalsautils) still has factory rates. ' +
             'The HAL may limit the hardware rate (often 96 kHz). Retry Apply & Activate or reboot. ' +
             'If it persists, run Start Verification or hifi status to inspect the HAL.', true);
    } else if (hOn && !hAll) {
      banner('AOSP USB HAL library not found (vendor HAL possible). Only the policy layer is patched; this may be normal.', false);
    } else if (s.dac_max && Number(s.dac_max) < Number(s.max_rate)) {
      banner('⚠ Your DAC reports a ceiling of ' + fmtHz(s.dac_max) + ' but the selected direct ceiling is ' +
             fmtHz(s.max_rate) + '. Unsupported rates may cause silence; lower the ceiling.', true);
    } else if (s.dac_max && Number(s.dac_max) > Number(s.max_rate)) {
      banner('DAC mendukung hingga ' + fmtHz(s.dac_max) + '; batas yang dipilih ' + fmtHz(s.max_rate) + '. Tidak perlu dinaikkan jika tidak dibutuhkan.', false);
    } else {
      banner('');
    }

    renderPills();
    renderBits();
    renderSpk();
    renderSpkBits();
    renderSpkDsp();
    renderPa();
    renderDac(s);
    renderDiag();
  }

  function renderDac(s) {
    var box = $('dacBox');
    if (!s.dac_name) {
      box.innerHTML = '<p class="muted">DAC belum terbaca. Sambungkan dongle lalu pindai ulang.</p>';
      return;
    }
    var html = '<div class="dname">' + esc(s.dac_name) + '</div>';
    html += '<div class="drow">Batas maksimum yang didukung DAC: <b>' + fmtHz(s.dac_max) + '</b></div>';
    if (s.dac_formats) {
      html += '<div class="drow">Format yang didukung: <b>' + esc(s.dac_formats) + '</b> (S16_LE = 16-bit; S24_3LE = 24-bit; S32_LE = 32-bit)</div>';
    }
    var cap = dacBits(s.dac_formats);
    if (state.max && s.dac_max && Number(state.max) > Number(s.dac_max)) {
      html += '<div class="drow">⚠ Batas rate melebihi kemampuan DAC. Turunkan agar audio tidak hilang.</div>';
    }
    if (cap && state.bits && Number(state.bits) > cap) {
      html += '<div class="drow">⚠ Selected bit depth ' + state.bits + '-bit exceeds DAC capability (' + cap +
              '-bit). To avoid silence, lower it to ' + cap + 'bit .</div>';
    }
    if (Number(s.dac_max) >= 96000) {
      html += '<div class="drow">Ini kemampuan DAC, bukan rate yang sedang diputar.</div>';
    }
    box.innerHTML = html;
  }

  function dacBits(formats) {
    var f = String(formats || '').toUpperCase();
    var m = 0;
    if (f.indexOf('S16') !== -1) m = Math.max(m, 16);
    if (f.indexOf('S24') !== -1) m = Math.max(m, 24);
    if (f.indexOf('S32') !== -1) m = Math.max(m, 32);
    return m;
  }

  function busy(on, label) {
    uiBusy = !!on;
    $('liveNow').disabled = uiBusy || live.pending;
    if (on) {
      invalidateLive();
      if (!live.paused) liveClear('waiting', 'Menunggu', 'Pengaturan atau pemeriksaan audio sedang diproses.');
    } else if (!live.paused) scheduleLive(0);
    ['btnApply', 'btnReset', 'btnDac', 'btnRefresh', 'btnDiag', 'btnDoctor', 'btnAdapt',
     'btnSpkFlat', 'btnSpkAuto', 'btnPaAB', 'btnPaSafeReset'].forEach(function (id) {
      var el = $(id);
      if (el) el.disabled = !!on;
    });
    Array.prototype.forEach.call($('pillPreset').children, function (b) { b.disabled = !!on; });
    var pbg = $('pillBg');
    if (pbg) Array.prototype.forEach.call(pbg.children, function (b) { b.disabled = !!on; });
    ['btnBgOff', 'btnBgPick', 'btnBgSave', 'btnBgClear', 'btnBgRename'].forEach(function (id) {
      var el = $(id);
      if (el) el.disabled = !!on;
    });
    var pb = $('pillBits');
    if (pb) Array.prototype.forEach.call(pb.children, function (b) { b.disabled = !!on; });
    var ps = $('pillSpk');
    if (ps) Array.prototype.forEach.call(ps.children, function (b) { b.disabled = !!on; });
    var psb = $('pillSpkBits');
    if (psb) Array.prototype.forEach.call(psb.children, function (b) { b.disabled = !!on; });
    var psd = $('pillSpkDsp');
    if (psd) Array.prototype.forEach.call(psd.children, function (b) { b.disabled = !!on; });
    var pp = $('pillPa');
    if (pp) Array.prototype.forEach.call(pp.children, function (b) { b.disabled = !!on; });
    if (on && label) $('btnApply').textContent = label;
    if (!on) $('btnApply').textContent = 'Terapkan & aktifkan';
  }

  /* -------------------------------------------------------------- commands */
  function resolveModule() {
    if (state.mod) return Promise.resolve(state.mod);

    var probes = [
      'ls -1d ' + CANDIDATES.join(' '),
      'for d in /data/adb/modules /data/adb/modules_update; do ' +
        '[ -f "$d/' + MOD_ID + '/module.prop" ] && echo "$d/' + MOD_ID + '"; done',
      'for f in /data/adb/modules/*/module.prop /data/adb/modules_update/*/module.prop; do ' +
        '[ -f "$f" ] || continue; ' +
        'grep -q "^id=' + MOD_ID + '$" "$f" && echo "${f%/module.prop}"; done'
    ];

    var i = 0;
    function attempt() {
      if (i >= probes.length) throw new Error('MODULE_DIR_NOT_FOUND');
      return sh(probes[i++]).then(function (r) {
        var first = String(r.stdout || '').split('\n')
          .map(function (s) { return s.replace(/\s+$/, ''); })
          .filter(function (s) { return s.length > 0; })[0];
        if (!first) return attempt();
        state.mod = first.replace(/\/+$/, '');
        return state.mod;
      });
    }
    return Promise.resolve().then(attempt);
  }

  function hifi(args) {
    return resolveModule().then(function (m) {
      return sh('sh ' + q(m + '/bin/hifi') + ' ' + args);
    });
  }

  function explain(e) {
    var m = String((e && e.message) || e);
    if (m === 'ROOT_BRIDGE_MISSING') {
      return 'No root WebUI bridge found. In a terminal run: su -c "' +
             '/data/adb/modules/' + MOD_ID + '/bin/hifi status"';
    }
    if (m === 'ROOT_BRIDGE_NO_RESULT') {
      return 'The root bridge is visible (' + (state.bridge || '?') + '), but ' + FORMS.length +
             ' invocation modes returned no callback. Share the Self-Test report.';
    }
    if (m === 'MODULE_DIR_NOT_FOUND') {
      return 'Root bridge is working (' + (state.bridge || '?') + '; mode ' + (state.form || '?') +
             '); none of the three probes found the module folder. It may be disabled, missing, or have an ID other than ' + MOD_ID + ' .';
    }
    return m;
  }

  /* USB playback telemetry: separate from the configuration/status refresh.
     Never run hifi apply, doctor, or set on a timer. Only when hardware
     is unobservable, query the bounded audio-policy output descriptors. */
  var live = { paused: false, hidden: false, pending: false, timer: null, epoch: 0, last: null, lastFullAt: 0, fullDelay: 4000 };
  var uiBusy = false;
  var LIVE_INTERVAL = 2000;
  function liveText(id, text) { $(id).textContent = text; }
  function liveRateText(hz, estimated) {
    var value = estimated ? (hz / 1000).toFixed(3).replace(/\.?0+$/, '') : String(hz / 1000);
    return (estimated ? '≈ ' : '') + value.replace('.', ',') + ' kHz';
  }
  function liveFormatText(fmt) {
    if (fmt === 'AUDIO_FORMAT_PCM_8_24_BIT') return '24-bit PCM (32-bit container)';
    if (fmt === 'AUDIO_FORMAT_PCM_24_BIT_PACKED') return '24-bit PCM (packed)';
    if (fmt === 'AUDIO_FORMAT_PCM_FLOAT') return '32-bit float PCM';
    if (fmt === 'AUDIO_FORMAT_PCM_16_BIT') return '16-bit PCM';
    if (fmt === 'AUDIO_FORMAT_PCM_32_BIT') return '32-bit PCM';
    var bits = /^(?:S|U)(8|16|20|24|32)(?:_|$)/.exec(fmt || '');
    return bits ? bits[1] + '-bit PCM (' + fmt + ')' : (fmt || 'Tidak terbaca');
  }
  function liveNumber(value) {
    return /^\d+$/.test(value || '') && Number(value) > 0 && Number(value) <= 10000000 ? Number(value) : 0;
  }
  function parseLive(raw) {
    var lines = String(raw || '').replace(/\r/g, '').trim().split('\n');
    if (lines[0] !== 'HIFI_LIVE_V1') throw Error('Format data pemantauan tidak dikenali');
    var x = { result: '', cards: [], pcm: [], clock: [], clockUnknown: [], states: [], policy: [], policyResult: '' };
    lines.slice(1).forEach(function (line) {
      var p = line.split('|');
      var card = p[1];
      if (p[0] === 'RESULT') { x.result = p[1]; return; }
      if (p[0] === 'POLICY_RESULT') { x.policyResult = p[1]; return; }
      if (p[0] === 'POLICY') {
        if (/^\d+$/.test(p[1] || '') && liveNumber(p[4]) &&
            /^[A-Za-z0-9_.-]+$/.test(p[2] || '') && /^(android|mixer|direct|offload)$/.test(p[3] || '') &&
            /^AUDIO_FORMAT_[A-Z0-9_]+$/.test(p[5] || '')) {
          x.policy.push({source:'policy', handle:p[1], stream:p[2], route:p[3], hz:liveNumber(p[4]),
            fmt:p[5], channels:liveNumber(p[6]), card:/^\d+$/.test(p[7] || '') ? p[7] : '', estimated:false});
        }
        return;
      }
      if (!/^\d+$/.test(card || '')) return;
      if (p[0] === 'CARD') x.cards.push(card);
      if (p[0] === 'PCM' && /^(RUNNING|DRAINING)$/.test(p[3] || '') && liveNumber(p[4])) {
        x.pcm.push({ card: card, stream: p[2], state: p[3], hz: liveNumber(p[4]),
          fmt: /^[A-Za-z0-9_]+$/.test(p[5] || '') ? p[5] : '', channels: liveNumber(p[6]), estimated: false });
      }
      if (p[0] === 'CLOCK' && liveNumber(p[3])) x.clock.push({ card: card, stream: p[2], hz: liveNumber(p[3]), estimated: true });
      if (p[0] === 'CLOCK_UNKNOWN') x.clockUnknown.push(card);
      if (p[0] === 'STATE') x.states.push(p[2]);
    });
    if (['ok', 'no_usb', 'unavailable'].indexOf(x.result) < 0 ||
        (x.result === 'ok' && !x.cards.length)) throw Error('Data pemantauan tidak lengkap');
    if (x.policyResult !== 'ok') x.policy = [];
    return x;
  }
  function liveState(tone, title, summary) {
    $('liveIndicator').dataset.tone = tone;
    liveText('liveIndicator', title);
    liveText('liveSummary', summary);
  }
  function liveClear(tone, title, summary, freshness) {
    live.last = null;
    liveState(tone, title, summary);
    liveText('liveCaption', 'SAMPLE RATE PLAYBACK');
    liveText('liveRate', '—');
    liveText('liveFormatLabel', 'Format output');
    liveText('liveFormat', '—');
    liveText('livePath', '—');
    liveText('liveHardware', '—');
    liveText('liveChannels', '—');
    $('liveStreams').textContent = '';
    $('liveStreams').hidden = true;
    liveText('liveEvidence', 'Sumber: kernel USB / audio policy Android (hanya baca).');
    liveText('liveFreshness', freshness || 'Tidak ada pembacaan terkini');
    liveCompare();
  }
  function liveCompare() {
    var row = live.last;
    var source = Number($('liveSourceRate').value);
    var msg;
    if (!source) msg = 'Tanpa sample rate asli lagu, perubahan rate belum bisa diketahui.';
    else if (!row || row.estimated) msg = 'Belum ada rate PCM aktual yang bisa dibandingkan.';
    else if (row.source === 'policy') msg = row.hz === source
      ? 'Rate output Android cocok dengan sumber. Rate hardware DAC belum terverifikasi.'
      : 'Rate output Android berbeda dari sumber. Ada indikasi perubahan rate sebelum DAC; rate hardware belum terverifikasi.';
    else if (row.hz === source) msg = 'Rate cocok dengan sumber. Ini belum membuktikan bit-perfect.';
    else msg = 'Rate berbeda dari sumber yang dipilih: kemungkinan ada perubahan sample rate di jalur audio.';
    liveText('liveCompare', msg);
  }
  function policyRoute(row) {
    var kind = row.route === 'mixer' ? 'Mixer Android' : row.route === 'direct' ? 'Direct Android' :
       row.route === 'offload' ? 'Offload Android' : 'Output Android';
    return kind + (row.stream !== 'unknown' ? ' (' + row.stream + ')' : '');
  }
  function channelText(row) {
    return row.channels ? (row.channels === 2 ? '2 (Stereo)' : String(row.channels)) : 'Tidak terbaca';
  }
  function renderLive(data) {
    var hardware = data.pcm.concat(data.clock);
    var fromPolicy = hardware.length === 0 && data.policy.length > 0;
    var entries = fromPolicy ? data.policy : hardware;
    var stamp = 'Dibaca ' + new Date().toLocaleTimeString();
    liveClear('waiting', 'Menunggu', '', stamp);
    if (!entries.length) {
      if (data.clockUnknown.length) liveState('warn','Stream aktif','USB melaporkan stream berjalan, tetapi clock dan format tidak terbaca.');
      else if (data.result === 'unavailable') liveState('warn','Tidak terbaca','Kernel tidak terbaca dan belum ada bukti rate output Android.');
      else if (data.result === 'no_usb') liveState('warn','DAC tidak terlihat','Tidak ada DAC USB yang terlihat oleh kernel. Sambungkan DAC atau cek apakah pemutar memakai driver USB eksklusif.');
      else if (data.states.length && data.states.every(function (s) { return s === 'idle'; })) {
        if (data.policyResult === 'no_active') liveState('waiting','Tidak aktif','Tidak ada playback USB aktif yang dilaporkan kernel maupun Android.');
        else liveState('warn','Belum terverifikasi','Kernel USB idle, tetapi output Android belum terbaca. Bisa saja audio melewati jalur lain.');
      } else if (data.policyResult === 'no_active') liveState('waiting','Belum ada output USB','Android tidak melaporkan output USB aktif. Status kernel belum pasti.');
      else liveState('warn','Status tidak terbaca','DAC terdeteksi, tetapi rate playback belum dapat dibuktikan. Coba verifikasi mendalam.');
      return;
    }
    if (fromPolicy) {
      liveText('liveCaption','RATE OUTPUT ANDROID');
      liveText('liveFormatLabel','Format output Android');
      liveText('liveHardware','Tidak terbaca');
      liveState('warn','Android aktif','Android melaporkan playback aktif menuju USB. Rate hardware DAC belum dapat dibaca dari kernel.');
      liveText('liveEvidence','Sumber: dumpsys media.audio_policy · output USB aktif (bukan rate fisik DAC).');
    } else {
      liveText('liveCaption','RATE USB DARI KERNEL');
      liveText('liveFormatLabel','Format PCM USB');
      liveText('livePath','USB kernel / ALSA');
    }
    if (entries.length === 1) {
      var row = entries[0];
      live.last = row;
      liveText('liveRate',liveRateText(row.hz,row.estimated));
      liveText('liveFormat',row.estimated ? 'Tidak terbaca' : liveFormatText(row.fmt));
      liveText('liveChannels',channelText(row));
      if (fromPolicy) {
        liveText('livePath',policyRoute(row));
        liveText('liveEvidence','Sumber: media.audio_policy · I/O ' + row.handle + ' · ' + policyRoute(row));
      } else {
        liveText('liveHardware',liveRateText(row.hz,row.estimated));
        if (row.estimated) liveState('warn','Perkiraan clock','Stream USB aktif. Angka ≈ adalah perkiraan clock USB, bukan rate PCM atau kemampuan maksimum.');
        else liveState('active',row.state === 'DRAINING' ? 'Mengakhiri stream' : 'Stream aktif','Rate dibaca dari stream playback USB di kernel, bukan dari batas konfigurasi.');
        liveText('liveEvidence','Sumber: /proc/asound/card' + row.card + '/' + row.stream + (row.estimated ? ' (clock USB)' : '/hw_params + status'));
      }
    } else {
      liveState(fromPolicy || data.clock.length ? 'warn' : 'active','Beberapa stream',fromPolicy ? 'Beberapa output Android aktif mengarah ke USB. Rate hardware belum terbaca.' : 'Lebih dari satu stream USB terlihat. Lihat hasil masing-masing.');
      liveText('liveRate','Beberapa rate');
      liveText('liveFormat','Lihat stream');
      liveText('liveChannels','Lihat stream');
      liveText('livePath','Beberapa output');
      if (!fromPolicy) liveText('liveHardware','Lihat stream');
      var list = $('liveStreams');
      entries.forEach(function (row) {
        var el = document.createElement('div');
        el.className = 'live-stream-row';
        el.textContent = (fromPolicy ? policyRoute(row) + ' · I/O ' + row.handle : 'USB card ' + row.card + ' · ' + row.stream) + ' · ' + liveRateText(row.hz,row.estimated) +
          (row.estimated ? ' (perkiraan clock)' : ' · ' + liveFormatText(row.fmt) + (row.channels ? ' · ' + row.channels + ' kanal' : ''));
        list.appendChild(el);
      });
      list.hidden = false;
    }
    liveCompare();
  }
  function scheduleLive(delay) {
    if (live.timer !== null) clearTimeout(live.timer);
    live.timer = null;
    if (document.hidden || live.hidden || live.paused) return;
    live.timer = setTimeout(function () { live.timer = null; pollLive(false); }, delay);
  }
  function invalidateLive() {
    live.epoch++;
    live.lastFullAt = 0;
    if (live.timer !== null) clearTimeout(live.timer);
    live.timer = null;
  }
  function pollLive(manual) {
    if (document.hidden || live.hidden || (live.paused && !manual)) return;
    if (live.pending || uiBusy) {
      if (!live.paused) scheduleLive(500);
      return;
    }
    if (!state.form || !state.mod) {
      liveClear('warn', 'Menunggu root', 'Belum ada koneksi root WebUI atau folder modul belum ditemukan. Cek koneksi root di bawah.');
      if (!live.paused) scheduleLive(3000);
      return;
    }
    var b = bridge();
    if (!b) {
      liveClear('warn','Root tidak tersedia','Buka halaman melalui WebUI yang mendukung akses root.');
      if (!live.paused) scheduleLive(3000);
      return;
    }
    live.pending = true;
    $('liveNow').disabled = true;
    var epoch = live.epoch, nextDelay = 4000;
    // Reuse the already-negotiated bridge signature; do not overwrite the
    // diagnostics state.last or renegotiate on every poll.
    var analyzer = window.HifiStudio && window.HifiStudio.analyzerEnabled();
    var quickCapture = !manual && analyzer && live.lastFullAt && Date.now()-live.lastFullAt < live.fullDelay;
    var cmd = quickCapture ? 'sh ' + q(state.mod + '/webroot/eqctl.sh') + ' capture' : 'sh ' + q(state.mod + '/webroot/live-probe.sh');
    tryForm(b, state.form, cmd, 5000).then(function (r) {
      if (epoch !== live.epoch) return;
      if (!r || r.errno !== 0) throw Error('Tidak dapat membaca data kernel');
      if (quickCapture) {
        window.HifiStudio.readCapture(r.stdout);
        nextDelay = 600;
        return;
      }
      var data = parseLive(r.stdout);
      live.fullDelay = (data.pcm.length || data.clock.length) ? LIVE_INTERVAL : 4000;
      live.lastFullAt = Date.now();
      nextDelay = live.fullDelay;
      renderLive(data);
      if (window.HifiEQ) window.HifiEQ.readReport(r.stdout);
      if (window.HifiStudio) { window.HifiStudio.readReport(r.stdout); if (window.HifiStudio.analyzerEnabled()) nextDelay = 600; }
      if (live.paused) liveText('liveFreshness', 'Snapshot manual · auto dijeda');
    })['catch'](function () {
      if (epoch === live.epoch) {
        if (quickCapture) {
          live.lastFullAt = 0;
          window.HifiStudio.staleCapture();
          nextDelay = 600;
          return;
        }
        liveClear('warn','Pembacaan gagal','Data aktual tidak tersedia. Cek koneksi root atau tekan Cek sekarang.');
        if (window.HifiEQ) window.HifiEQ.stale();
        if (window.HifiStudio) window.HifiStudio.stale();
      }
    }).then(function () {
      live.pending = false;
      $('liveNow').disabled = uiBusy;
      scheduleLive(nextDelay);
    });
  }
  function runEq(args) {
    var b = bridge();
    if (!b || !state.form || !state.mod) return Promise.reject(new Error('WebUI root belum tersambung'));
    if (uiBusy) return Promise.reject(new Error('Tunggu pengaturan HiFi selesai'));
    var cmd = 'sh ' + q(state.mod + '/webroot/eqctl.sh') + ' ' + args.map(q).join(' ');
    invalidateLive();
    return tryForm(b, state.form, cmd, 8000).then(function (r) {
      scheduleLive(500);
      if (!r) throw new Error('Root timeout; cek DSP sebelum mengulang');
      return r;
    });
  }
  function liveInit() {
    $('liveNow').addEventListener('click', function () { pollLive(true); });
    $('liveToggle').addEventListener('click', function () {
      live.paused = !live.paused;
      if (live.paused && window.HifiEQ) window.HifiEQ.stale();
      if (live.paused && window.HifiStudio) window.HifiStudio.stale();
      invalidateLive();
      $('liveToggle').textContent = live.paused ? 'Lanjutkan' : 'Jeda';
      $('liveToggle').setAttribute('aria-pressed', live.paused ? 'true' : 'false');
      liveClear('waiting', live.paused ? 'Dijeda' : 'Memuat', live.paused ? 'Pantauan otomatis dijeda. Cek sekarang untuk snapshot manual.' : 'Membaca stream USB…');
      if (!live.paused) scheduleLive(0);
    });
    $('liveSourceRate').addEventListener('change', liveCompare);
    $('liveDetails').addEventListener('click', function () { $('verificationHeading').scrollIntoView({block:'start',behavior:'smooth'}); });
    document.addEventListener('visibilitychange', function () {
      invalidateLive();
      if (document.hidden) {
        liveClear('waiting','Dijeda','Pantauan otomatis berhenti saat halaman disembunyikan.');
        if (window.HifiEQ) window.HifiEQ.stale();
        if (window.HifiStudio) window.HifiStudio.stale();
      }
      else if (!live.paused) { liveClear('waiting','Memuat','Membaca stream USB…'); scheduleLive(0); }
    });
    window.addEventListener('pagehide', function () { live.hidden = true; invalidateLive(); liveClear('waiting','Dijeda','Halaman ditutup atau berada di latar belakang.'); });
    window.addEventListener('pageshow', function () { live.hidden = false; if (!live.paused) scheduleLive(0); });
    scheduleLive(0);
  }

  function refresh() {
    busy(true);
    return hifi('json')
      .then(function (r) {
        var txt = String(r.stdout || '').trim();
        var start = txt.indexOf('{');
        if (start < 0) {
          throw new Error('BAD_STATUS (hifi json returned no JSON; stderr: ' +
                          clip(String(r.stderr || '').trim(), 200) + ')');
        }
        renderStatus(JSON.parse(txt.slice(start)));
        busy(false);
      })
      ['catch'](function (e) {
        busy(false);
        var m = String((e && e.message) || e);
        if (m === 'ROOT_BRIDGE_MISSING') {
          $('badgeApplied').textContent = 'Root belum terhubung';
          $('badgeApplied').className = 'badge off';
          var led = $('heroLed');
          if (led) led.className = 'led-dot off';
        }
        banner('Failed to read status: ' + explain(e), true);
        renderDiag();
      });
  }

  function applySettings() {
    busy(true, 'Applying…');
    return hifi('set mixer ' + state.mixer)
      .then(function () { return hifi('set max ' + state.max); })
      .then(function () { return hifi('set hifirate ' + state.hifi); })
      .then(function () { return hifi('set bitdepth ' + state.bits); })
      .then(function () { return hifi('set spk ' + state.spk); })
      .then(function () { return hifi('set spkbits ' + state.spkBits); })
      .then(function () { return hifi('set spkdsp ' + state.spkDsp); })
      .then(function () { return hifi('set restart ' + (state.restart ? 1 : 0)); })
      .then(function () { return hifi('set enabled 1'); })
      .then(function () { return hifi('apply'); })
      .then(function (r) {
        busy(false);
        if (r.errno !== 0) { banner('Apply failed: ' + ((r.stdout + r.stderr).trim() || 'unknown'), true); }
        else {
          toast('Applied · Mixer ' + fmtHz(state.mixer) + ' / ceiling ' + fmtHz(state.max) +
                ' / HiFi port ' + state.hifi + ' / bit depth ' + state.bits + 'bit' +
                ' / Speaker ' + (state.spk === 'auto' ? 'auto' : fmtHz(state.spk)) + ' / ' + state.spkBits + 'bit' +
                ' / DSP ' + (Number(state.spkDsp) === 16 ? 'Off' : state.spkDsp + 'bit'));
          banner('');
        }
        return refresh();
      })
      ['catch'](function (e) { busy(false); banner('Apply failed: ' + explain(e), true); renderDiag(); });
  }

  function applyPreset(key) {
    var p = PRESETS[key];
    if (!p) return;
    busy(true, 'Applying…');

    if (p.auto) {
      return hifi('set restart ' + (state.restart ? 1 : 0))
        .then(function () { return hifi('preset auto'); })
        .then(function (r) {
          busy(false);
          var txt = ((r.stdout || '') + (r.stderr || '')).trim();
          if (r.errno !== 0) {
            banner(txt || 'Auto detection failed: no USB audio device', true);
          } else {
            toast('Detected and configured automatically');
            banner(txt, false);
          }
          return refresh();
        })
        ['catch'](function (e) { busy(false); banner('Auto detection failed: ' + explain(e), true); renderDiag(); });
    }

    state.mixer = p.mixer;
    state.max = p.max;
    state.bits = p.bits;
    return hifi('set restart ' + (state.restart ? 1 : 0))
      .then(function () { return hifi('preset ' + key); })
      .then(function (r) {
        busy(false);
        if (r.errno !== 0) {
          banner('Preset failed: ' + ((r.stdout + r.stderr).trim() || 'unknown'), true);
        } else {
          toast('Switched to "' + p.label + '" · ' + fmtHz(p.max) + ' / ' + p.bits + 'bit');
          banner('');
        }
        return refresh();
      })
      ['catch'](function (e) { busy(false); banner('Preset failed: ' + explain(e), true); renderDiag(); });
  }

  /* deep verification: run the on-device four-layer probe and show it in the page */
  function runDoctor() {
    var out = $('doctorBox');
    busy(true, 'Verifying…');
    if (out) renderTerminal(out, 'Collecting four-layer evidence (configuration / system / capability / active link)…\n' +
      'Tip: keep music playing so the active stream can be inspected.', false);
    return hifi('doctor')
      .then(function (r) {
        busy(false);
        var txt = ((r.stdout || '') + (r.stderr || '')).trim();
        if (out) renderTerminal(out, txt || '(No output)', true);
        toast('Verification complete');
      })
      ['catch'](function (e) {
        busy(false);
        if (out) renderTerminal(out, 'Verification failed: ' + explain(e), false);
        banner('Verification failed: ' + explain(e), true);
        renderDiag();
      });
  }

  /* device adaptation info: the [8] half, kept in its own pane */
  function runAdapt() {
    var out = $('adaptBox');
    busy(true, 'Collecting compatibility report…');
    if (out) renderTerminal(out, 'Collecting device details (policy files / original baseline / actual output path)…\n' +
      'Share this report with the maintainer if the module does not work on your device.', false);
    return hifi('adapt')
      .then(function (r) {
        busy(false);
        var txt = ((r.stdout || '') + (r.stderr || '')).trim();
        if (out) renderTerminal(out, txt || '(No output)', true);
        toast('Compatibility report collected');
      })
      ['catch'](function (e) {
        busy(false);
        if (out) renderTerminal(out, 'Collection failed: ' + explain(e), false);
        banner('Collection failed: ' + explain(e), true);
        renderDiag();
      });
  }

  function runSpeaker(tier) {
    busy(true, 'Optimizing…');
    return hifi('speaker ' + tier)
      .then(function (r) {
        busy(false);
        var txt = ((r.stdout || '') + (r.stderr || '')).trim();
        if (r.errno !== 0) {
          banner('Speaker ' + (tier === 'auto' ? 'Restore' : 'optimization') + ' failed: ' + (txt || 'unknown'), true);
        } else if (tier === 'loud') {
          toast('Turbo loudness enhancement applied');
        } else {
          toast(tier === 'auto' ? 'Speaker restored to factory' : 'Speaker optimized (44.1 kHz / 24-bit)');
        }
        return refresh();
      })
      ['catch'](function (e) {
        busy(false);
        banner('Speaker ' + (tier === 'auto' ? 'Restore' : 'optimization') + ' failed: ' + explain(e), true);
        renderDiag();
      });
  }

  function paFailLine(txt) {
    var lines = String(txt || '').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (/不支持|未识别|被拒|写入失败|未开放调节|回读不符/.test(l) || /^\s*!!/.test(l)) {
        l = l.replace(/^\s*!!\s*/, '').trim();
        return l.length > 60 ? l.slice(0, 60) + '…' : l;
      }
    }
    return '';
  }

  function runPaGain(n) {
    if (n > 0) state.paLastNonZero = n;
    if (state.paConfirm !== n) {
      state.paConfirm = n;
      var lvl = n === 0 ? 'Return to factory 0 (safest power)'
                        : 'Raise speaker PA gain to +' + n + 'dB';
      banner('⚠ ' + lvl + ' — this can increase speaker power and cause distortion or permanent hardware damage.' +
             'Tap the same level again to confirm. Reset to factory 0 immediately if you hear distortion.', true);
      var host = $('pillPa');
      if (host) {
        Array.prototype.forEach.call(host.children, function (b) {
          var g = Number(b.dataset.g);
          b.className = 'pill' + ((state.paGain === null ? 0 : Number(state.paGain)) === g ? ' sel' : '') +
                        (g === n ? ' arm' : '');
        });
      }
      syncPaVisuals();
      return;
    }
    state.paConfirm = null;
    busy(true, 'Adjusting PA…');
    var tier = n === 0 ? 'gain reset' : 'gain ' + n;
    return hifi('pa ' + tier)
      .then(function (r) {
        busy(false);
        var txt = ((r.stdout || '') + (r.stderr || '')).trim();
        if (r.errno !== 0 || /不支持|未识别|被拒/.test(txt)) {
          banner('Smart PA adjustment failed: ' + (txt || 'unknown'), true);
          toast('⚠️ ' + (paFailLine(txt) ||
                 'Smart PA gain adjustment unsupported on this device (share hifi adapt for compatibility)'));
        } else if (n === 0) {
          toast('PA gain restored to factory');
          banner(txt, false);
        } else {
          var dbm = txt.match(/≈\s*\+([0-9]+(?:\.[0-9]+)?)\s*dB/);
          var abs = dbm ? (', factory +20 dB → now ≈+' + dbm[1] + 'dB') : '';
          toast('PA gain set to +' + n + ' dB' + abs + ', speaker changes active');
          banner(txt, false);
        }
        return refresh();
      })
      ['catch'](function (e) {
        busy(false);
        banner('Smart PA adjustment failed: ' + explain(e), true);
        renderDiag();
      });
  }

  /* one-tap restore: lossless, reversible, settings are kept */
  function restoreFactory() {
    var msg = 'One-Tap Restore: unmount the patch, return to factory audio policy and restart audio services.\n\n' +
              '· Non-destructive and reversible; original files are unchanged\n' +
              '· Current playback will briefly stop\n' +
              '· Your settings are saved and can be enabled again\n\nContinue?';
    if (!window.confirm(msg)) return;
    busy(true, 'Restoring…');
    hifi('restore').then(function (r) {
      busy(false);
      if (r.errno !== 0) {
        banner('Restore failed: ' + ((r.stdout + r.stderr).trim() || 'unknown'), true);
      } else {
        toast('Restored factory audio policy');
        banner('');
      }
      return refresh();
    })['catch'](function (e) { busy(false); banner('Restore failed: ' + explain(e), true); renderDiag(); });
  }

  /* ---------------------------------------------------------------- events */
  document.addEventListener('click', function (ev) {
    /* Terminal section header click-to-collapse */
    var secHd = ev.target.closest ? ev.target.closest('.log-sec-hd') : null;
    if (secHd && secHd.parentNode && secHd.parentNode.classList.contains('log-sec')) {
      secHd.parentNode.classList.toggle('collapsed');
      return;
    }
    /* Copy & fold terminal buttons */
    var copyBtn = ev.target.closest ? ev.target.closest('.btn-copy') : null;
    if (copyBtn && copyBtn.dataset.copy) {
      copyTerminal(copyBtn.dataset.copy, copyBtn);
      return;
    }
    var foldBtn = ev.target.closest ? ev.target.closest('.btn-fold') : null;
    if (foldBtn && foldBtn.dataset.fold) {
      toggleFoldTerminal(foldBtn.dataset.fold, foldBtn);
      return;
    }

    var el = ev.target.closest ? ev.target.closest('.pill') : null;
    if (!el) return;
    var host = el.parentNode;
    if (!host) return;
    if (host.id === 'pillPreset') { applyPreset(el.dataset.p); return; }
    if (host.id === 'pillMax') state.max = Number(el.dataset.v);
    else if (host.id === 'pillMixer') state.mixer = Number(el.dataset.v);
    else if (host.id === 'pillHifi') state.hifi = el.dataset.h;
    else if (host.id === 'pillBits') { state.bits = Number(el.dataset.b); renderBits(); return; }
    else if (host.id === 'pillSpk') { state.spk = el.dataset.v === 'auto' ? 'auto' : Number(el.dataset.v); renderSpk(); return; }
    else if (host.id === 'pillSpkBits') { state.spkBits = Number(el.dataset.b); renderSpkBits(); return; }
    else if (host.id === 'pillSpkDsp') { state.spkDsp = Number(el.dataset.d); renderSpkDsp(); return; }
    else if (host.id === 'pillPa') { runPaGain(Number(el.dataset.g)); return; }
    else return;
    renderPills();
  });

  $('btnRestart').addEventListener('click', function () {
    state.restart = !state.restart;
    renderPills();
  });
  $('btnApply').addEventListener('click', applySettings);
  $('btnReset').addEventListener('click', restoreFactory);
  $('btnRefresh').addEventListener('click', function () { refresh(); toast('Refreshed'); });
  $('btnDac').addEventListener('click', function () {
    busy(true);
    hifi('dac').then(function () { return refresh(); }).then(function () {
      busy(false);
      toast('Rescan complete');
    })['catch'](function (e) { busy(false); banner('Rescan failed: ' + explain(e), true); renderDiag(); });
  });

  /* Smart PA Quick A/B Audition & Instant 0dB Safe Reset */
  var btnPaSafe = $('btnPaSafeReset');
  if (btnPaSafe) {
    btnPaSafe.addEventListener('click', function () {
      state.paConfirm = 0; /* bypass two-step wait on emergency reset */
      runPaGain(0);
    });
  }
  var btnPaAB = $('btnPaAB');
  if (btnPaAB) {
    btnPaAB.addEventListener('click', function () {
      var cur = state.paGain === null ? 0 : Number(state.paGain);
      if (cur > 0) {
        state.paLastNonZero = cur;
        state.paConfirm = 0; /* instant drop to 0dB reference for A/B listening */
        runPaGain(0);
      } else {
        var target = state.paLastNonZero || 1;
        runPaGain(target);
      }
    });
  }

  /* force a full re-probe of the root bridge and of the module directory */
  var btnDiag = $('btnDiag');
  if (btnDiag) {
    btnDiag.addEventListener('click', function () {
      state.mod = null;
      state.form = null;
      negotiation = null;
      state.last = null;
      renderDiag();
      refresh();
      toast('Self-test complete');
    });
  }

  var btnDoctor = $('btnDoctor');
  if (btnDoctor) btnDoctor.addEventListener('click', runDoctor);
  var btnAdapt = $('btnAdapt');
  if (btnAdapt) btnAdapt.addEventListener('click', runAdapt);
  var btnSpkLoud = $('btnSpkLoud');
  if (btnSpkLoud) btnSpkLoud.addEventListener('click', function () { runSpeaker('loud'); });
  var btnSpkFlat = $('btnSpkFlat');
  if (btnSpkFlat) btnSpkFlat.addEventListener('click', function () { runSpeaker('flat'); });
  var btnSpkAuto = $('btnSpkAuto');
  if (btnSpkAuto) btnSpkAuto.addEventListener('click', function () { runSpeaker('auto'); });

  renderPills();
  renderBits();
  renderSpk();
  renderSpkBits();
  renderSpkDsp();
  renderPa();
  bgInit();
  bgBind();
  renderDiag();
  if (window.HifiEQ) window.HifiEQ.init(runEq);
  if (window.HifiStudio) window.HifiStudio.init(runEq);
  refresh();
  liveInit();
})();