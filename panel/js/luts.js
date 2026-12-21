/* GR8 Color · navegador de LUTs.
 * Lee los .cube de una carpeta, les asigna un número fijo, escribe el índice
 * que lee el efecto y genera miniaturas aplicando cada LUT a una imagen de
 * referencia (o a un fotograma PNG que elijas).
 */
(function (GR8) {
  "use strict";

  var uxp = null, lfs = null, formats = null;
  try { uxp = require("uxp"); lfs = uxp.storage.localFileSystem; formats = uxp.storage.formats; } catch (e) {}

  var THUMB_W = 128, THUMB_H = 72;
  var LS = window.localStorage;

  function lsGet(k, d) { try { var v = LS.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { LS.setItem(k, JSON.stringify(v)); } catch (e) {} }

  var state = {
    folder: null,
    folderPath: "",
    files: [],          // {name, path, entry, id, size, cat}
    registry: lsGet("gr8.lutRegistry", { next: 1, ids: {} }),
    favs: lsGet("gr8.lutFavs", {}),
    thumbs: {},
    refVersion: lsGet("gr8.refVersion", 1),
    ref: null,
    namesOnly: lsGet("gr8.lutNamesOnly", false),
    onChange: function () {}
  };

  function isCamera(name) {
    return /(s-?log|v-?log|c-?log|n-?log|f-?log|logc|log ?3|log ?2|rec\.?\s?709|to ?709|2 ?709|→ ?709|slog|hlg|camera|cámara)/i.test(name);
  }

  function idFor(path) {
    var r = state.registry;
    if (!r.ids[path]) { r.ids[path] = r.next++; lsSet("gr8.lutRegistry", r); }
    return r.ids[path];
  }

  function homeDir(samplePath) {
    try { var h = require("os").homedir(); if (h) return h; } catch (e) {}
    var m = /^(\/Users\/[^/]+)/.exec(samplePath || "") || /^([A-Za-z]:\\Users\\[^\\]+)/.exec(samplePath || "");
    return m ? m[1] : null;
  }

  function indexLocation(samplePath) {
    var home = homeDir(samplePath);
    if (!home) return null;
    var win = /^[A-Za-z]:\\/.test(home);
    return win
      ? { dir: home + "\\AppData\\Roaming\\GR8Color", file: home + "\\AppData\\Roaming\\GR8Color\\luts.json" }
      : { dir: home + "/Library/Application Support/GR8Color", file: home + "/Library/Application Support/GR8Color/luts.json" };
  }

  /** Escribe el índice número → ruta que lee el efecto. */
  async function writeIndex() {
    var loc = indexLocation(state.folderPath);
    if (!loc) throw new Error("No encontré tu carpeta de usuario para guardar el índice de LUTs.");
    var luts = {};
    Object.keys(state.registry.ids).forEach(function (p) { luts[String(state.registry.ids[p])] = p; });
    var json = JSON.stringify({ version: 1, luts: luts }, null, 1);
    var fs = require("fs");
    var tries = [loc, { dir: "file:" + loc.dir, file: "file:" + loc.file }];
    var last = null;
    for (var i = 0; i < tries.length; i++) {
      try {
        try { await fs.mkdir(tries[i].dir, { recursive: true }); } catch (e) {}
        await fs.writeFile(tries[i].file, json, { encoding: "utf-8" });
        return loc.file;
      } catch (e) { last = e; }
    }
    throw last || new Error("No pude escribir el índice de LUTs.");
  }

  async function scan(folder, prefix, out) {
    var entries = await folder.getEntries();
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (e.isFolder) { if (out.length < 2000) await scan(e, prefix + e.name + "/", out); continue; }
      if (!/\.cube$/i.test(e.name)) continue;
      var size = 0;
      try { var md = await e.getMetadata(); size = md.size || 0; } catch (err) {}
      var path = e.nativePath;
      out.push({ name: e.name.replace(/\.cube$/i, ""), sub: prefix, path: path, entry: e, size: size, id: idFor(path), cat: isCamera(e.name) ? "Cámara" : "Creativos" });
    }
    return out;
  }

  async function openFolder(folder) {
    state.folder = folder;
    state.folderPath = folder.nativePath || "";
    var files = await scan(folder, "", []);
    files.sort(function (a, b) { return (a.sub + a.name).localeCompare(b.sub + b.name); });
    state.files = files;
    try { await writeIndex(); } catch (e) { GR8.ui && GR8.ui.toast(String(e.message || e), true); }
    state.onChange();
    if (!state.namesOnly) buildThumbs();
  }

  async function chooseFolder() {
    if (!lfs) throw new Error("Sin acceso a archivos.");
    var folder = await lfs.getFolder();
    if (!folder) return;
    try { lsSet("gr8.lutFolderToken", await lfs.createPersistentToken(folder)); } catch (e) {}
    await openFolder(folder);
  }

  async function restoreFolder() {
    var token = lsGet("gr8.lutFolderToken", null);
    if (!token || !lfs) return false;
    try { var folder = await lfs.getEntryForPersistentToken(token); await openFolder(folder); return true; }
    catch (e) { return false; }
  }

  async function rescan() { if (state.folder) await openFolder(state.folder); }

  // ---------- miniaturas ----------
  function reference() {
    if (state.ref) return state.ref;
    var saved = lsGet("gr8.refImage", null);
    if (saved && saved.w === THUMB_W) {
      var bin = atobSafe(saved.data);
      state.ref = { width: THUMB_W, height: THUMB_H, rgba: bin };
    } else {
      state.ref = GR8.color.referenceImage(THUMB_W, THUMB_H);
    }
    return state.ref;
  }

  function atobSafe(b64) {
    var map = {}, A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for (var i = 0; i < 64; i++) map[A[i]] = i;
    var clean = b64.replace(/[^A-Za-z0-9+/]/g, ""), out = new Uint8Array(Math.floor(clean.length * 3 / 4)), o = 0;
    for (i = 0; i + 3 < clean.length + 1; i += 4) {
      var n = (map[clean[i]] << 18) | (map[clean[i + 1]] << 12) | ((map[clean[i + 2]] || 0) << 6) | (map[clean[i + 3]] || 0);
      if (o < out.length) out[o++] = (n >> 16) & 255;
      if (o < out.length) out[o++] = (n >> 8) & 255;
      if (o < out.length) out[o++] = n & 255;
    }
    return out;
  }

  function originalThumb() {
    var r = reference();
    return GR8.png.encode(r.width, r.height, r.rgba);
  }

  var building = false, queue = [];
  function thumbKey(f) { return "gr8.thumb." + state.refVersion + "." + f.path + "|" + f.size; }

  async function buildThumbs() {
    queue = state.files.slice();
    if (building) return;
    building = true;
    while (queue.length) {
      var f = queue.shift();
      if (state.thumbs[f.path]) continue;
      var cached = null;
      try { cached = LS.getItem(thumbKey(f)); } catch (e) {}
      if (cached) { state.thumbs[f.path] = cached; state.onChange(f); continue; }
      try {
        var text = await f.entry.read();
        var lut = GR8.color.parseCube(text);
        var img = GR8.color.applyCubeToImage(lut, reference());
        var url = GR8.png.encode(img.width, img.height, img.rgba);
        state.thumbs[f.path] = url;
        try { LS.setItem(thumbKey(f), url); } catch (e) {}
      } catch (e) {
        state.thumbs[f.path] = "error";
      }
      state.onChange(f);
      await new Promise(function (r) { setTimeout(r, 10); });
    }
    building = false;
  }

  async function chooseReferenceFrame() {
    var file = await lfs.getFileForOpening({ types: ["png"] });
    if (!file) return;
    var buf = await file.read({ format: formats.binary });
    var img = GR8.png.decode(new Uint8Array(buf));
    var small = GR8.png.resizeCover(img, THUMB_W, THUMB_H);
    lsSet("gr8.refImage", { w: THUMB_W, data: GR8.png.toBase64(small.rgba) });
    useNewReference(small);
  }

  function resetReference() {
    try { LS.removeItem("gr8.refImage"); } catch (e) {}
    useNewReference(null);
  }

  function useNewReference(img) {
    state.ref = img;
    state.refVersion++;
    lsSet("gr8.refVersion", state.refVersion);
    state.thumbs = {};
    state.onChange();
    if (!state.namesOnly) buildThumbs();
  }

  function setNamesOnly(v) {
    state.namesOnly = !!v; lsSet("gr8.lutNamesOnly", state.namesOnly);
    state.onChange();
    if (!state.namesOnly) buildThumbs();
  }

  function toggleFav(path) {
    if (state.favs[path]) delete state.favs[path]; else state.favs[path] = true;
    lsSet("gr8.lutFavs", state.favs);
    state.onChange();
  }

  function byId(id) {
    for (var i = 0; i < state.files.length; i++) if (state.files[i].id === id) return state.files[i];
    var path = null;
    Object.keys(state.registry.ids).forEach(function (p) { if (state.registry.ids[p] === id) path = p; });
    return path ? { name: path.split(/[\\/]/).pop().replace(/\.cube$/i, ""), path: path, id: id } : null;
  }

  GR8.luts = {
    state: state,
    chooseFolder: chooseFolder,
    restoreFolder: restoreFolder,
    rescan: rescan,
    chooseReferenceFrame: chooseReferenceFrame,
    resetReference: resetReference,
    originalThumb: originalThumb,
    setNamesOnly: setNamesOnly,
    toggleFav: toggleFav,
    byId: byId,
    writeIndex: writeIndex
  };
})(window.GR8 = window.GR8 || {});
