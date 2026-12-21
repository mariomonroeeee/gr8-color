/* Simulación de Premiere/UXP para probar el panel en un navegador normal.
 * Uso: node tests/serve-preview.js (o cualquier servidor) y abrir panel/index.html
 * con este script inyectado antes que los demás. Solo para desarrollo. */
(function () {
  var names = [];
  var store = {};
  var log = window.__writes = [];
  function buildNames() {
    if (names.length) return;
    var x = new XMLHttpRequest(); x.open("GET", "params.json", false); x.send();
    JSON.parse(x.responseText).groups.forEach(function (g) {
      names.push({ group: true, name: g.name });
      g.params.forEach(function (p) { names.push({ name: p.name, key: p.key, def: p.def }); store[names.length - 1] = p.key === "cre_lut" ? 2 : p.def; });
    });
  }
  function Param(i) { this.i = i; this.displayName = names[i].name; }
  Param.prototype.getStartValue = async function () { return { value: { value: store[this.i] } }; };
  Param.prototype.isTimeVarying = function () { return false; };
  Param.prototype.createKeyframe = function (v) { return { v: v }; };
  Param.prototype.createSetValueAction = function (kf) { var i = this.i; return function () { store[i] = typeof kf.v === "boolean" ? (kf.v ? 1 : 0) : kf.v; log.push([names[i].key, store[i]]); }; };
  var comp = { getMatchName: async function () { return "AE.GR8 Color"; }, getParamCount: function () { buildNames(); return names.length; }, getParam: function (i) { return new Param(i); } };
  var motion = { getMatchName: async function () { return "AE.ADBE Motion"; }, getParamCount: function () { return 0; } };
  var chain = { getComponentCount: function () { return 2; }, getComponentAtIndex: function (i) { return i ? comp : motion; }, createAppendComponentAction: function () { return function () {}; } };
  function VideoClipTrackItem() {}
  VideoClipTrackItem.prototype.getName = async function () { return "A001_C003_Depa_Sala.mp4"; };
  VideoClipTrackItem.prototype.getStartTime = async function () { return { ticks: "0" }; };
  VideoClipTrackItem.prototype.getComponentChain = async function () { return chain; };
  var clip = new VideoClipTrackItem();
  var project = {
    getActiveSequence: async function () { return { getSelection: async function () { return { getTrackItems: async function () { return [clip]; } }; } }; },
    lockedAccess: function (f) { f(); },
    executeTransaction: function (f) { f({ addAction: function (a) { a(); } }); return true; }
  };
  var ppro = { Project: { getActiveProject: async function () { return project; } }, VideoClipTrackItem: VideoClipTrackItem, VideoFilterFactory: { createComponent: async function () { return {}; }, getMatchNames: async function () { return ["AE.ADBE Mosaic", "AE.GR8 Color"]; }, getDisplayNames: async function () { return ["Mosaico", "GR8 Color"]; } } };

  function cubeText(fn, n) {
    var s = "LUT_3D_SIZE " + n + "\n";
    for (var b = 0; b < n; b++) for (var g = 0; g < n; g++) for (var r = 0; r < n; r++) { var o = fn([r / (n - 1), g / (n - 1), b / (n - 1)]); s += o.map(function (v) { return Math.max(0, Math.min(1, v)).toFixed(5); }).join(" ") + "\n"; }
    return s;
  }
  var looks = {
    "Kodak 2383 Print": function (c) { return [c[0] * 1.05 + 0.03, c[1] * 0.98 + 0.02, c[2] * 0.85 + 0.04]; },
    "GR8 Teal Orange": function (c) { var l = (c[0] + c[1] + c[2]) / 3; return [c[0] + (l - 0.5) * 0.25, c[1], c[2] - (l - 0.5) * 0.3]; },
    "S-Log3 to Rec709": function (c) { return c.map(function (v) { return Math.pow(v, 0.8); }); },
    "BW HP5": function (c) { var l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; l = 0.5 + (l - 0.5) * 1.2; return [l, l, l]; },
    "Portra 400": function (c) { return [c[0] * 0.95 + 0.05, c[1] * 0.95 + 0.04, c[2] * 0.9 + 0.05]; },
    "Cinestill 800T": function (c) { return [c[0] * 0.9, c[1] * 0.97, c[2] * 1.1 + 0.03]; }
  };
  var lutEntries = Object.keys(looks).map(function (nm) {
    return { name: nm + ".cube", isFolder: false, nativePath: "/Users/test/LUTs/" + nm + ".cube", getMetadata: async function () { return { size: 1000 }; }, read: async function () { return cubeText(looks[nm], 9); } };
  });
  var lutFolder = { nativePath: "/Users/test/LUTs", getEntries: async function () { return lutEntries; } };
  var uxp = { storage: { formats: { binary: "binary" }, localFileSystem: {
    getPluginFolder: async function () { return { getEntry: async function (n) { return { read: async function () { return (await fetch(n)).text(); } }; } }; },
    getFolder: async function () { return lutFolder; },
    createPersistentToken: async function () { return "tok"; },
    getEntryForPersistentToken: async function () { return lutFolder; }
  } } };
  var fs = { mkdir: async function () {}, writeFile: async function (p, d) { window.__index = [p, d]; } };
  window.require = function (n) { return { premierepro: ppro, uxp: uxp, fs: fs, os: { homedir: function () { return "/Users/test"; } } }[n]; };
})();
