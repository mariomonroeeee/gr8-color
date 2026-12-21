/* GR8 Color · arranque del panel y seguimiento de la selección. */
(function (GR8) {
  "use strict";

  async function loadParams() {
    var lfs = require("uxp").storage.localFileSystem;
    var folder = await lfs.getPluginFolder();
    var file = await folder.getEntry("params.json");
    var json = JSON.parse(await file.read());
    var list = [], byKey = {};
    json.groups.forEach(function (g) { g.params.forEach(function (p) { list.push(p); byKey[p.key] = p; }); });
    GR8.params = { list: list, byKey: byKey, groups: json.groups, matchName: json.matchName };
  }

  var lastKey = null, polling = false;

  async function poll(force) {
    if (polling || (GR8.state && GR8.state.dragging)) return;
    polling = true;
    try {
      var info = await GR8.ppro.inspectSelection();
      GR8.state.info = info;
      if (force || info.key !== lastKey) {
        lastKey = info.key;
        if (info.withEffect.length) {
          var values = await GR8.ppro.readValues(info.withEffect[0]);
          GR8.ui.loadValues(values);
        }
        GR8.ui.renderStatus();
      }
    } catch (e) {
      GR8.state.info = null;
      var st = document.getElementById("status");
      if (st) st.textContent = String(e.message || e);
    } finally {
      polling = false;
    }
  }

  async function start() {
    try {
      await loadParams();
    } catch (e) {
      document.getElementById("status").textContent = "No pude leer params.json: " + (e.message || e);
      return;
    }
    GR8.ui.build();
    GR8.scrollbar.attach(document.getElementById("main"), document.getElementById("vtrack"));
    GR8.main = { pollNow: function (force) { lastKey = null; return poll(force); } };
    if (GR8.ppro.available) {
      await poll(true);
      setInterval(poll, 900);
    }
    GR8.luts.restoreFolder().catch(function () {});
  }

  start();
})(window.GR8 = window.GR8 || {});
