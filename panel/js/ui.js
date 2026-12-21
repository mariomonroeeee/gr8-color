/* GR8 Color · interfaz del panel. */
(function (GR8) {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var C = GR8.color;
  var controls = {};      // clave → función que refresca su control
  var S = GR8.state = { values: {}, dirty: {}, info: null, dragging: false, compareSaved: null, curveCh: "l", lutFilter: "Todos", assign: "cre" };

  // ---------- utilidades ----------
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function fmt(v, prec) { return (prec ? v.toFixed(prec) : String(Math.round(v))); }
  function signed(v, prec) { var s = fmt(v, prec); return v > 0 ? "+" + s : s; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function val(key) { var v = S.values[key]; return v == null ? GR8.params.byKey[key].def : v; }

  var toastTimer = null;
  function toast(msg, isErr) {
    var t = $("toast");
    t.textContent = msg;
    t.className = "toast show" + (isErr ? " err" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = "toast"; }, isErr ? 5000 : 2500);
  }

  /** Arrastre con eventos de puntero; detecta doble clic. */
  function draggable(elm, h) {
    var last = 0;
    elm.addEventListener("pointerdown", function (e) {
      var now = Date.now();
      if (now - last < 320 && h.dbl) { last = 0; h.dbl(); e.preventDefault(); return; }
      last = now;
      S.dragging = true;
      var start = { x: e.clientX, y: e.clientY };
      if (h.start) h.start(e);
      function move(ev) { if (h.move) h.move(ev.clientX - start.x, ev.clientY - start.y, ev); }
      function up() {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        S.dragging = false;
        if (h.end) h.end();
        GR8.ui.flushSoon(0);
      }
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
      e.preventDefault();
    });
  }

  // ---------- estado y escritura en Premiere ----------
  function set(key, v, opts) {
    var spec = GR8.params.byKey[key];
    if (!spec) return;
    v = clamp(Number(v), spec.min, spec.max);
    S.values[key] = v;
    S.dirty[key] = true;
    if (!(opts && opts.noRefresh)) refreshKey(key);
    flushSoon(90);
  }

  function setMany(values) {
    Object.keys(values).forEach(function (k) { if (GR8.params.byKey[k]) { S.values[k] = values[k]; S.dirty[k] = true; } });
    refreshAll();
    flushSoon(0);
  }

  var flushTimer = null, flushing = false;
  function flushSoon(ms) {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, ms);
  }

  async function flush() {
    if (flushing) { flushSoon(60); return; }
    var keys = Object.keys(S.dirty);
    if (!keys.length) return;
    flushing = true;
    try {
      var info = S.info;
      if (!info || !info.clips.length) { S.dirty = {}; toast("Selecciona uno o más clips en la línea de tiempo.", true); return; }
      if (info.without.length) {
        await GR8.ppro.addEffect(info.ctx.project, info.without);
        info = S.info = await GR8.ppro.inspectSelection();
        // Un efecto nuevo empieza en valores por defecto: manda todos los que no lo son.
        GR8.params.list.forEach(function (p) { if (val(p.key) !== p.def) S.dirty[p.key] = true; });
        keys = Object.keys(S.dirty);
        renderStatus();
      }
      var out = {};
      keys.forEach(function (k) { out[k] = val(k); });
      S.dirty = {};
      var r = await GR8.ppro.writeValues(info.ctx.project, info.withEffect, out);
      if (r.error) toast("Premiere no aceptó el cambio: " + (r.error.message || r.error), true);
      else if (r.skipped) toast("Algunos controles tienen keyframes y no se cambiaron (" + r.skipped + ").", true);
    } catch (e) {
      toast(String(e.message || e), true);
    } finally {
      flushing = false;
    }
  }

  function refreshKey(key) { if (controls[key]) controls[key](); }
  function refreshAll() { Object.keys(controls).forEach(function (k) { controls[k](); }); }

  // ---------- sliders ----------
  function sliderRow(key, label) {
    var spec = GR8.params.byKey[key];
    var row = el("div", "srow");
    var lbl = el("span", "lbl", label || spec.name);
    var input = el("input");
    input.type = "range"; input.min = spec.min; input.max = spec.max; input.step = spec.prec ? 0.1 : 1;
    var num = el("span", "num");
    row.appendChild(lbl); row.appendChild(input); row.appendChild(num);
    input.addEventListener("input", function () { set(key, input.value, { noRefresh: true }); num.textContent = shown(); });
    input.addEventListener("change", function () { set(key, input.value); flushSoon(0); });
    var lastClick = 0;
    lbl.addEventListener("click", function () { var n = Date.now(); if (n - lastClick < 320) set(key, spec.def); lastClick = n; });
    function shown() { var v = val(key); return spec.min < 0 ? signed(v, spec.prec) : fmt(v, spec.prec); }
    controls[key] = function () { input.value = val(key); num.textContent = shown(); };
    controls[key]();
    return row;
  }

  // ---------- ruedas de 3 vías ----------
  var WHEEL_IMG = null;
  function buildWheels() {
    var box = $("wheels"); box.innerHTML = "";
    WHEEL_IMG = WHEEL_IMG || C.wheelImage(150, true);
    [["sh", "Sombras", "side"], ["mid", "Medios", "mid"], ["hi", "Altas", "side"]].forEach(function (w) {
      var p = w[0], wrap = el("div", "wheel " + w[2]);
      var area = el("div", "wheel-area");
      var img = el("img"); img.src = WHEEL_IMG; area.appendChild(img);
      var dot = el("div", "dot"); area.appendChild(dot);
      wrap.appendChild(area);
      wrap.appendChild(el("div", "wheel-title", w[1]));
      var vals = el("div", "wheel-vals"); wrap.appendChild(vals);
      var lum = el("div", "lum");
      var lr = el("input"); lr.type = "range"; lr.min = -100; lr.max = 100; lr.step = 0.5;
      var ln = el("span", "num");
      lum.appendChild(el("span", "muted", "Luz&nbsp;")); lum.appendChild(lr); lum.appendChild(ln);
      wrap.appendChild(lum);
      box.appendChild(wrap);

      var R = 64, start = null;
      function update() {
        var x = val(p + "_x"), y = val(p + "_y");
        dot.style.left = (75 + x / 100 * R) + "px";
        dot.style.top = (75 - y / 100 * R) + "px";
        var mag = Math.min(100, Math.sqrt(x * x + y * y));
        var hue = mag > 0.5 ? Math.round(((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360) + "°" : "–";
        vals.textContent = "Tono " + hue + " · Sat " + (mag / 100).toFixed(2);
        lr.value = val(p + "_l"); ln.textContent = signed(val(p + "_l"), 0);
      }
      draggable(area, {
        start: function () { start = { x: val(p + "_x"), y: val(p + "_y") }; },
        move: function (dx, dy, ev) {
          var k = (ev.shiftKey ? 0.15 : 0.5) / R * 100;
          var nx = start.x + dx * k, ny = start.y - dy * k, m = Math.sqrt(nx * nx + ny * ny);
          if (m > 100) { nx = nx / m * 100; ny = ny / m * 100; }
          S.values[p + "_x"] = Math.round(nx * 10) / 10; S.values[p + "_y"] = Math.round(ny * 10) / 10;
          S.dirty[p + "_x"] = S.dirty[p + "_y"] = true;
          update(); flushSoon(90);
        },
        dbl: function () { set(p + "_x", 0); set(p + "_y", 0); set(p + "_l", 0); }
      });
      lr.addEventListener("input", function () { set(p + "_l", lr.value, { noRefresh: true }); ln.textContent = signed(val(p + "_l"), 0); });
      lr.addEventListener("change", function () { flushSoon(0); });
      controls[p + "_x"] = controls[p + "_y"] = controls[p + "_l"] = update;
      update();
    });
  }

  var BASICS = ["exposure", "contrast", "pivot", "saturation", "vibrance", "temperature", "tint", "hi_region", "sh_region", "fade"];
  function buildBasics() {
    var box = $("basics"); box.innerHTML = "";
    BASICS.forEach(function (k) { box.appendChild(sliderRow(k)); });
    $("resetBasics").onclick = function () { var v = {}; BASICS.forEach(function (k) { v[k] = GR8.params.byKey[k].def; }); setMany(v); };
  }

  // ---------- HSL ----------
  function buildHSL() {
    var wheel = $("hslWheel"); wheel.innerHTML = "";
    var img = el("img"); img.src = C.wheelImage(200, false); wheel.appendChild(img);
    var list = $("hslList"); list.innerHTML = "";
    var R = 92, BASE = 0.62, RANGE = 0.33;
    C.HSL_KEYS.forEach(function (key, i) {
      var center = C.HSL_CENTERS[i], rgb = C.hsvToRgb(center, 0.75, 0.9);
      var css = "rgb(" + Math.round(rgb[0] * 255) + "," + Math.round(rgb[1] * 255) + "," + Math.round(rgb[2] * 255) + ")";
      var dot = el("div", "hsl-dot"); dot.style.backgroundColor = css; wheel.appendChild(dot);
      var item = el("div", "hsl-item");
      var sw = el("span", "sw"); sw.style.backgroundColor = css;
      var vals = el("span", "vals");
      var lr = el("input"); lr.type = "range"; lr.min = -100; lr.max = 100; lr.step = 1;
      item.appendChild(sw); item.appendChild(el("span", "nm", C.HSL_NAMES[i])); item.appendChild(vals);
      item.appendChild(el("span", "muted", "Luz&nbsp;")); item.appendChild(lr);
      list.appendChild(item);
      var kh = "hsl_" + key + "_h", ks = "hsl_" + key + "_s", kl = "hsl_" + key + "_l";
      function pos(h, s) {
        var a = (center + h) * Math.PI / 180, r = R * (BASE + s / 100 * RANGE);
        return { x: 100 + Math.cos(a) * r, y: 100 - Math.sin(a) * r };
      }
      function update() {
        var p = pos(val(kh), val(ks));
        dot.style.left = p.x + "px"; dot.style.top = p.y + "px";
        vals.textContent = "T " + signed(val(kh), 0) + "° · S " + signed(val(ks), 0);
        lr.value = val(kl);
      }
      var startP = null;
      draggable(dot, {
        start: function () { startP = pos(val(kh), val(ks)); },
        move: function (dx, dy, ev) {
          var k = ev.shiftKey ? 0.3 : 1;
          var x = startP.x + dx * k - 100, y = 100 - (startP.y + dy * k);
          var ang = Math.atan2(y, x) * 180 / Math.PI, d = ((ang - center + 540) % 360) - 180;
          var r = Math.sqrt(x * x + y * y) / R;
          S.values[kh] = Math.round(clamp(d, -60, 60));
          S.values[ks] = Math.round(clamp((r - BASE) / RANGE * 100, -100, 100));
          S.dirty[kh] = S.dirty[ks] = true;
          update(); flushSoon(90);
        },
        dbl: function () { set(kh, 0); set(ks, 0); set(kl, 0); }
      });
      lr.addEventListener("input", function () { set(kl, lr.value, { noRefresh: true }); });
      lr.addEventListener("change", function () { flushSoon(0); });
      controls[kh] = controls[ks] = controls[kl] = update;
      update();
    });
    var cb = $("skinProtect");
    cb.addEventListener("change", function () { set("skin_protect", cb.checked ? 1 : 0); });
    controls.skin_protect = function () { cb.checked = val("skin_protect") > 0.5; };
    controls.skin_protect();
  }

  // ---------- curvas ----------
  var CH = { l: { name: "Luma", col: [232, 232, 234] }, r: { name: "Rojo", col: [255, 107, 107] }, g: { name: "Verde", col: [95, 209, 122] }, b: { name: "Azul", col: [107, 155, 255] } };
  var XS = [0, 25, 50, 75, 100], CS = 260, PAD = 10;
  function curveImage() {
    var r = new GR8.png.Raster(CS, CS, [22, 22, 24, 255]);
    var span = CS - PAD * 2;
    for (var i = 1; i < 4; i++) {
      var p = PAD + span * i / 4;
      r.line(p, PAD, p, CS - PAD, 1, [255, 255, 255], 0.07);
      r.line(PAD, p, CS - PAD, p, 1, [255, 255, 255], 0.07);
    }
    r.line(PAD, CS - PAD, CS - PAD, PAD, 1, [255, 255, 255], 0.18);
    ["l", "r", "g", "b"].forEach(function (c) {
      var ys = XS.map(function (x) { return val("curve_" + c + "_" + x) / 100; });
      var f = C.monotoneCurve([0, 0.25, 0.5, 0.75, 1], ys);
      var active = c === S.curveCh, px = null, py = null;
      for (var s = 0; s <= 64; s++) {
        var x = s / 64, y = clamp(f(x), -0.05, 1.05);
        var X = PAD + x * span, Y = CS - PAD - y * span;
        if (px != null) r.line(px, py, X, Y, active ? 2.2 : 1.2, CH[c].col, active ? 1 : 0.25);
        px = X; py = Y;
      }
    });
    return r.toURL();
  }
  var curveImg = null, handles = [];
  function buildCurves() {
    var chips = $("curveChannels"); chips.innerHTML = "";
    Object.keys(CH).forEach(function (c) {
      var b = el("button", "chip" + (c === S.curveCh ? " on" : ""), CH[c].name);
      b.onclick = function () { S.curveCh = c; buildCurves(); };
      chips.appendChild(b);
    });
    var box = $("curveBox"); box.innerHTML = "";
    curveImg = el("img"); box.appendChild(curveImg);
    handles = [];
    var span = CS - PAD * 2;
    XS.forEach(function (x, i) {
      var h = el("div", "handle"); box.appendChild(h); handles.push(h);
      var key = function () { return "curve_" + S.curveCh + "_" + x; }, startV = 0;
      draggable(h, {
        start: function () { startV = val(key()); },
        move: function (dx, dy, ev) {
          var k = ev.shiftKey ? 0.3 : 1;
          S.values[key()] = Math.round(clamp(startV - dy * k / span * 100, 0, 100) * 10) / 10;
          S.dirty[key()] = true; updateCurves(); flushSoon(120);
        },
        dbl: function () { set(key(), x); }
      });
    });
    $("resetCurve").onclick = function () { var v = {}; XS.forEach(function (x) { v["curve_" + S.curveCh + "_" + x] = x; }); setMany(v); };
    ["l", "r", "g", "b"].forEach(function (c) { XS.forEach(function (x) { controls["curve_" + c + "_" + x] = updateCurves; }); });
    updateCurves();
  }
  var curveTimer = null;
  function updateCurves() {
    var span = CS - PAD * 2;
    XS.forEach(function (x, i) {
      var y = val("curve_" + S.curveCh + "_" + x);
      handles[i].style.left = (PAD + x / 100 * span) + "px";
      handles[i].style.top = (CS - PAD - y / 100 * span) + "px";
      handles[i].style.borderColor = "rgb(" + CH[S.curveCh].col.join(",") + ")";
    });
    clearTimeout(curveTimer);
    curveTimer = setTimeout(function () { curveImg.src = curveImage(); }, 30);
  }

  // ---------- LUTs ----------
  function buildLuts() {
    var L = GR8.luts;
    $("lutFolder").onclick = function () { L.chooseFolder().catch(function (e) { toast(String(e.message || e), true); }); };
    $("lutRescan").onclick = function () { L.rescan().catch(function (e) { toast(String(e.message || e), true); }); };
    $("lutSearch").addEventListener("input", renderLutGrid);
    $("refFrame").onclick = function () { L.chooseReferenceFrame().catch(function (e) { toast(String(e.message || e), true); }); };
    $("refReset").onclick = function () { L.resetReference(); };
    var no = $("namesOnly"); no.checked = L.state.namesOnly;
    no.addEventListener("change", function () { L.setNamesOnly(no.checked); });

    var chips = $("lutChips"); chips.innerHTML = "";
    ["Todos", "Favoritos", "Cámara", "Creativos"].forEach(function (f) {
      var b = el("button", "chip" + (f === S.lutFilter ? " on" : ""), f);
      b.onclick = function () { S.lutFilter = f; buildLutChips(); renderLutGrid(); };
      chips.appendChild(b);
    });
    function buildLutChips() { Array.prototype.forEach.call(chips.children, function (b) { b.className = "chip" + (b.textContent === S.lutFilter ? " on" : ""); }); }
    var assign = $("assignTo"); assign.innerHTML = "";
    [["cre", "LUT creativo"], ["cam", "LUT de cámara"]].forEach(function (a) {
      var b = el("button", "chip" + (a[0] === S.assign ? " on" : ""), a[1]);
      b.onclick = function () { S.assign = a[0]; Array.prototype.forEach.call(assign.children, function (x) { x.className = "chip"; }); b.className = "chip on"; renderSlots(); };
      assign.appendChild(b);
    });

    [["cam", "camMix", "camMixVal", "camClear"], ["cre", "creMix", "creMixVal", "creClear"]].forEach(function (s) {
      var r = $(s[1]), n = $(s[2]);
      r.addEventListener("input", function () { set(s[0] + "_mix", r.value, { noRefresh: true }); n.textContent = Math.round(r.value) + "%"; });
      r.addEventListener("change", function () { flushSoon(0); });
      $(s[3]).onclick = function () { set(s[0] + "_lut", 0); };
      controls[s[0] + "_mix"] = function () { r.value = val(s[0] + "_mix"); n.textContent = Math.round(val(s[0] + "_mix")) + "%"; };
      controls[s[0] + "_lut"] = function () { renderSlots(); renderLutGrid(); };
      controls[s[0] + "_mix"]();
    });

    L.state.onChange = function (file) {
      if (file && thumbEls[file.path]) { setThumb(thumbEls[file.path], file); return; }
      renderSlots();
      renderLutGrid();
    };
    renderSlots();
    renderLutGrid();
  }

  function renderSlots() {
    var L = GR8.luts;
    [["cam", "slotCam", "slotCamName"], ["cre", "slotCre", "slotCreName"]].forEach(function (s) {
      var id = Math.round(val(s[0] + "_lut")), f = id ? L.byId(id) : null;
      $(s[2]).textContent = id ? (f ? f.name : "LUT #" + id + " (no está en la carpeta)") : "Ninguno";
      $(s[1]).className = "slot" + (S.assign === s[0] ? " on" : "");
    });
  }

  var thumbEls = {};
  function setThumb(img, f) {
    var t = GR8.luts.state.thumbs[f.path];
    if (t && t !== "error") img.src = t;
  }

  function renderLutGrid() {
    var L = GR8.luts, grid = $("lutGrid"), q = ($("lutSearch").value || "").toLowerCase();
    grid.innerHTML = ""; thumbEls = {};
    $("lutPath").textContent = L.state.folderPath ? L.state.folderPath + " · " + L.state.files.length + " LUTs" : "Sin carpeta. Elige la carpeta donde tienes tus .cube.";
    var selCam = Math.round(val("cam_lut")), selCre = Math.round(val("cre_lut"));
    var names = L.state.namesOnly;
    var files = L.state.files.filter(function (f) {
      if (q && (f.sub + f.name).toLowerCase().indexOf(q) < 0) return false;
      if (S.lutFilter === "Favoritos") return !!L.state.favs[f.path];
      if (S.lutFilter === "Cámara" || S.lutFilter === "Creativos") return f.cat === S.lutFilter;
      return true;
    });
    if (!names && files.length) {
      var orig = el("div", "lut" + (!selCre && S.assign === "cre" ? " sel" : ""));
      var oi = el("img", "thumb"); oi.src = L.originalThumb(); orig.appendChild(oi);
      orig.appendChild(el("div", "meta", "<span class='nm'>Original</span>"));
      orig.onclick = function () { set(S.assign + "_lut", 0); };
      grid.appendChild(orig);
    }
    files.forEach(function (f) {
      var tile = el("div", "lut" + (names ? " names" : "") + ((f.id === selCre || f.id === selCam) ? " sel" : ""));
      if (!names) { var img = el("img", "thumb"); tile.appendChild(img); thumbEls[f.path] = img; setThumb(img, f); }
      var meta = el("div", "meta");
      var nm = el("span", "nm"); nm.textContent = (f.id === selCam ? "[Cám] " : f.id === selCre ? "[Cre] " : "") + f.name; nm.title = f.sub + f.name;
      var fav = el("button", "fav" + (L.state.favs[f.path] ? " on" : ""), "★");
      fav.onclick = function (e) { e.stopPropagation(); L.toggleFav(f.path); };
      meta.appendChild(nm); meta.appendChild(fav); tile.appendChild(meta);
      tile.onclick = function () {
        L.writeIndex().catch(function () {});
        var k = S.assign + "_lut";
        set(k, Math.round(val(k)) === f.id ? 0 : f.id);
      };
      grid.appendChild(tile);
    });
    if (L.state.folderPath && !files.length) grid.appendChild(el("div", "muted", "No hay LUTs con ese filtro."));
  }

  // ---------- Looks ----------
  var BUILTIN_LOOKS = [
    { name: "GR8 · Cálido limpio", builtin: true, values: { temperature: 12, contrast: 12, vibrance: 15, mid_x: 9, mid_y: 6, hi_x: 6, hi_y: 5, sh_x: -8, sh_y: -6 } },
    { name: "GR8 · Teal & Orange", builtin: true, values: { contrast: 18, saturation: 6, sh_x: -22, sh_y: -12, hi_x: 14, hi_y: 10, hsl_orange_h: -4, hsl_green_h: 20, hsl_green_s: -25, hsl_cyan_s: 12, hsl_blue_h: -8, skin_protect: 1 } },
    { name: "GR8 · Interiores (departamentos)", builtin: true, values: { exposure: 10, sh_region: 25, hi_region: -20, contrast: 8, vibrance: 12, temperature: 4, fade: 4 } },
    { name: "GR8 · Contraste suave", builtin: true, values: { "curve_l_25": 22, "curve_l_75": 78, saturation: -6, fade: 10 } }
  ];
  function userLooks() { try { return JSON.parse(localStorage.getItem("gr8.looks") || "[]"); } catch (e) { return []; } }
  function saveUserLooks(l) { localStorage.setItem("gr8.looks", JSON.stringify(l)); }
  function nonDefaults() { var v = {}; GR8.params.list.forEach(function (p) { if (val(p.key) !== p.def) v[p.key] = val(p.key); }); return v; }
  function applyLook(look) {
    var v = {};
    GR8.params.list.forEach(function (p) { v[p.key] = p.def; });
    v.strength = val("strength");
    Object.keys(look.values).forEach(function (k) { v[k] = look.values[k]; });
    setMany(v);
    toast("Look aplicado: " + look.name);
  }
  function buildLooks() {
    var list = $("looksList"); list.innerHTML = "";
    BUILTIN_LOOKS.concat(userLooks()).forEach(function (look, i) {
      var row = el("div", "look");
      var nm = el("span", "nm"); nm.textContent = look.name; row.appendChild(nm);
      var ap = el("button", "btn small primary", "Aplicar"); ap.onclick = function () { applyLook(look); }; row.appendChild(ap);
      if (!look.builtin) {
        var del = el("button", "btn small", "Borrar");
        del.onclick = function () { var u = userLooks(); u.splice(i - BUILTIN_LOOKS.length, 1); saveUserLooks(u); buildLooks(); };
        row.appendChild(del);
      }
      list.appendChild(row);
    });
    $("lookSave").onclick = function () {
      var name = ($("lookName").value || "").trim() || "Look " + new Date().toLocaleDateString();
      var u = userLooks(); u.push({ name: name, values: nonDefaults() }); saveUserLooks(u);
      $("lookName").value = ""; buildLooks(); toast("Look guardado: " + name);
    };
    $("lookExport").onclick = async function () {
      try {
        var f = await require("uxp").storage.localFileSystem.getFileForSaving("Looks GR8.json", { types: ["json"] });
        if (f) { await f.write(JSON.stringify(userLooks(), null, 1)); toast("Looks exportados."); }
      } catch (e) { toast(String(e.message || e), true); }
    };
    $("lookImport").onclick = async function () {
      try {
        var f = await require("uxp").storage.localFileSystem.getFileForOpening({ types: ["json"] });
        if (!f) return;
        var arr = JSON.parse(await f.read());
        var u = userLooks().concat(arr.filter(function (l) { return l && l.name && l.values; }));
        saveUserLooks(u); buildLooks(); toast("Looks importados: " + arr.length);
      } catch (e) { toast("No pude leer ese archivo de looks.", true); }
    };
  }

  // ---------- encabezado, estado y pie ----------
  function buildHeader() {
    var r = $("strength"), n = $("strengthVal");
    r.addEventListener("input", function () { set("strength", r.value, { noRefresh: true }); n.textContent = Math.round(r.value) + "%"; });
    r.addEventListener("change", function () { flushSoon(0); });
    controls.strength = function () { r.value = val("strength"); n.textContent = Math.round(val("strength")) + "%"; };
    controls.strength();
    $("compare").onclick = function () {
      var b = $("compare");
      if (S.compareSaved == null) { S.compareSaved = val("strength"); set("strength", 0); b.className = "btn on"; b.textContent = "Viendo: Antes"; }
      else { set("strength", S.compareSaved); S.compareSaved = null; b.className = "btn"; b.textContent = "Antes / Después"; }
      flushSoon(0);
    };
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) {
      t.onclick = function () {
        Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (x) { x.className = "tab"; });
        Array.prototype.forEach.call(document.querySelectorAll(".page"), function (x) { x.className = "page"; });
        t.className = "tab active";
        $("page-" + t.getAttribute("data-tab")).className = "page active";
      };
    });
    $("copyGrade").onclick = function () {
      GR8.clipboard = JSON.parse(JSON.stringify(S.values));
      try { localStorage.setItem("gr8.copied", JSON.stringify(GR8.clipboard)); } catch (e) {}
      toast("Corrección copiada.");
    };
    $("pasteGrade").onclick = function () {
      var c = GR8.clipboard || JSON.parse(localStorage.getItem("gr8.copied") || "null");
      if (!c) { toast("Primero copia una corrección.", true); return; }
      var v = {}; GR8.params.list.forEach(function (p) { v[p.key] = c[p.key] != null ? c[p.key] : p.def; });
      setMany(v);
      toast("Corrección pegada en los clips seleccionados.");
    };
    $("resetAll").onclick = function () { var v = {}; GR8.params.list.forEach(function (p) { v[p.key] = p.def; }); setMany(v); };
    var logo = $("logo");
    logo.onload = function () { logo.style.display = "block"; };
    if (logo.complete && logo.naturalWidth) logo.style.display = "block";
  }

  function renderStatus() {
    var st = $("status"), info = S.info;
    st.innerHTML = "";
    if (!GR8.ppro.available) { st.textContent = "Abre este panel dentro de Premiere Pro."; return; }
    if (!info) { st.textContent = "Buscando la selección…"; return; }
    if (!info.ctx.sequence) { st.textContent = "Abre una secuencia."; return; }
    if (!info.clips.length) { st.textContent = "Selecciona uno o más clips de video en la línea de tiempo."; $("footInfo").textContent = ""; return; }
    var name = el("span", "", ""); name.textContent = (info.firstName || "Clip") + (info.clips.length > 1 ? " y " + (info.clips.length - 1) + " más" : "");
    st.appendChild(name);
    if (info.without.length) {
      st.appendChild(el("span", "warn", "&nbsp;· " + info.without.length + " sin GR8 Color"));
      var b = el("button", "btn small primary", "Aplicar GR8 Color");
      b.onclick = async function () {
        try { await GR8.ppro.addEffect(info.ctx.project, info.without); GR8.main.pollNow(true); }
        catch (e) { toast(String(e.message || e), true); }
      };
      st.appendChild(b);
    }
    $("footInfo").textContent = "Editando " + info.clips.length + (info.clips.length === 1 ? " clip" : " clips");
  }

  GR8.ui = {
    build: function () { buildHeader(); buildWheels(); buildBasics(); buildHSL(); buildCurves(); buildLuts(); buildLooks(); renderStatus(); },
    refreshAll: refreshAll,
    renderStatus: renderStatus,
    renderLutGrid: renderLutGrid,
    flushSoon: flushSoon,
    toast: toast,
    loadValues: function (values) { S.values = {}; Object.keys(values).forEach(function (k) { S.values[k] = values[k]; }); S.dirty = {}; refreshAll(); }
  };
})(window.GR8 = window.GR8 || {});
