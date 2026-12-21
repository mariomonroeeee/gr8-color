/* GR8 Color · puente con Premiere (UXP).
 * Busca el efecto "GR8 Color" en los clips seleccionados, lee sus valores y
 * los escribe. Todas las acciones se crean dentro de lockedAccess, como pide Adobe.
 */
(function (GR8) {
  "use strict";

  var ppro = null;
  try { ppro = require("premierepro"); } catch (e) { ppro = null; }

  var MATCH_NAME = "AE.GR8 Color";

  var resolvedMatch = null;

  /** Busca el nombre interno real del efecto en la lista de Premiere
   * (no siempre es "AE.GR8 Color"). Devuelve null si Premiere no lo cargó. */
  async function resolveMatchName() {
    if (resolvedMatch) return resolvedMatch;
    var names = [], disp = [];
    try { names = await ppro.VideoFilterFactory.getMatchNames(); } catch (e) {}
    try { disp = await ppro.VideoFilterFactory.getDisplayNames(); } catch (e) {}
    for (var i = 0; i < names.length; i++) {
      if (/gr8\s*color/i.test(names[i]) || /gr8\s*color/i.test(disp[i] || "")) { resolvedMatch = names[i]; return resolvedMatch; }
    }
    return null;
  }

  function isOurs(mn) { return (resolvedMatch && mn === resolvedMatch) || /gr8\s*color/i.test(mn || ""); }

  async function diagnose() {
    var out = [];
    try { out.push("Premiere " + require("uxp").host.version); } catch (e) {}
    var names = [], disp = [];
    try { names = await ppro.VideoFilterFactory.getMatchNames(); } catch (e) { out.push("getMatchNames falló: " + e); }
    try { disp = await ppro.VideoFilterFactory.getDisplayNames(); } catch (e) {}
    out.push("Efectos de video en Premiere: " + names.length);
    var hits = [];
    names.forEach(function (n, i) { if (/gr8/i.test(n) || /gr8/i.test(disp[i] || "")) hits.push(n + " (" + (disp[i] || "") + ")"); });
    out.push(hits.length ? "GR8 encontrado: " + hits.join(", ") : "GR8 Color NO está cargado en Premiere.");
    return out.join(" · ");
  }

  function norm(s) { return String(s || "").normalize("NFC").trim().toLowerCase(); }

  async function context() {
    if (!ppro) throw new Error("Este panel solo funciona dentro de Premiere Pro.");
    var project = await ppro.Project.getActiveProject();
    if (!project) throw new Error("No hay un proyecto abierto.");
    var sequence = await project.getActiveSequence();
    return { project: project, sequence: sequence };
  }

  async function selectedClips() {
    var ctx = await context();
    if (!ctx.sequence) return { ctx: ctx, clips: [] };
    var sel = await ctx.sequence.getSelection();
    var items = await sel.getTrackItems();
    var clips = items.filter(function (it) {
      try { return ppro.VideoClipTrackItem && it instanceof ppro.VideoClipTrackItem; } catch (e) { return true; }
    });
    return { ctx: ctx, clips: clips };
  }

  async function clipKey(clip) {
    var name = "", start = "";
    try { name = await clip.getName(); } catch (e) {}
    try { var t = await clip.getStartTime(); start = t && (t.ticks || t.seconds); } catch (e) {}
    return name + "@" + start;
  }

  /** Índice del efecto GR8 Color en la cadena del clip, o -1. */
  async function findEffectIndex(chain) {
    var n = chain.getComponentCount();
    for (var i = 0; i < n; i++) {
      var comp = chain.getComponentAtIndex(i);
      var mn = "";
      try { mn = await comp.getMatchName(); } catch (e) {}
      if (isOurs(mn)) return i;
    }
    return -1;
  }

  var paramMapCache = null;

  /** clave → índice del parámetro, buscando por nombre visible. */
  function buildParamMap(component) {
    if (paramMapCache) return paramMapCache;
    var byName = {};
    GR8.params.list.forEach(function (p) { byName[norm(p.name)] = p.key; });
    var map = {}, count = component.getParamCount();
    for (var i = 0; i < count; i++) {
      var prm = component.getParam(i), key = byName[norm(prm.displayName)];
      if (key && map[key] == null) map[key] = i;
    }
    // Plan B: por orden, si los nombres no coincidieron (otro idioma, etc.).
    if (Object.keys(map).length < GR8.params.list.length * 0.8) {
      var groupNames = {};
      GR8.params.groups.forEach(function (g) { groupNames[norm(g.name)] = true; });
      map = {};
      var k = 0;
      for (var j = 0; j < count && k < GR8.params.list.length; j++) {
        var dn = norm(component.getParam(j).displayName);
        if (groupNames[dn] || dn === "") continue;
        map[GR8.params.list[k++].key] = j;
      }
    }
    paramMapCache = map;
    return map;
  }

  function keyframeValue(kf) {
    var v = kf;
    for (var i = 0; i < 3 && v && typeof v === "object" && "value" in v; i++) v = v.value;
    if (typeof v === "boolean") return v ? 1 : 0;
    return typeof v === "number" ? v : null;
  }

  /** Estado de la selección: clips, cuáles tienen el efecto, nombre del primero. */
  async function inspectSelection() {
    var r = await selectedClips();
    var info = { ctx: r.ctx, clips: r.clips, withEffect: [], without: [], key: "", firstName: "" };
    var keys = [];
    for (var i = 0; i < r.clips.length; i++) {
      var clip = r.clips[i];
      var chain = await clip.getComponentChain();
      var idx = await findEffectIndex(chain);
      keys.push(await clipKey(clip));
      if (i === 0) { try { info.firstName = await clip.getName(); } catch (e) {} }
      if (idx >= 0) info.withEffect.push({ clip: clip, chain: chain, index: idx }); else info.without.push(clip);
    }
    info.key = keys.join("|") + "#" + info.withEffect.length;
    return info;
  }

  async function readValues(target) {
    var comp = target.chain.getComponentAtIndex(target.index);
    var map = buildParamMap(comp);
    var out = {};
    for (var key in map) {
      try {
        var prm = comp.getParam(map[key]);
        var v = keyframeValue(await prm.getStartValue());
        if (v != null) out[key] = v;
      } catch (e) {}
    }
    return out;
  }

  async function addEffect(project, clips) {
    if (!clips.length) return 0;
    var chains = [];
    for (var i = 0; i < clips.length; i++) chains.push(await clips[i].getComponentChain());
    var mn = await resolveMatchName();
    if (!mn) throw new Error("Premiere no tiene cargado el efecto GR8 Color. Revisa que instalaste el .pkg y que reiniciaste Premiere; en el panel Efectos debe aparecer en Efectos de video → GR8. Usa el botón Diagnóstico y mándame lo que diga.");
    var comps = [];
    for (i = 0; i < clips.length; i++) comps.push(await ppro.VideoFilterFactory.createComponent(mn));
    var ok = false;
    project.lockedAccess(function () {
      ok = project.executeTransaction(function (ca) {
        for (var j = 0; j < chains.length; j++) ca.addAction(chains[j].createAppendComponentAction(comps[j]));
      }, "Aplicar GR8 Color");
    });
    paramMapCache = null;
    return ok ? clips.length : 0;
  }

  /** Escribe valores {clave: número} en todos los clips indicados, en un solo paso de deshacer. */
  async function writeValues(project, targets, values) {
    var keys = Object.keys(values);
    if (!targets.length || !keys.length) return { ok: true, skipped: 0 };
    // Refresca cadenas e índices (pueden cambiar si el editor movió efectos).
    var fresh = [];
    for (var i = 0; i < targets.length; i++) {
      var chain = await targets[i].clip.getComponentChain();
      var idx = await findEffectIndex(chain);
      if (idx >= 0) fresh.push({ chain: chain, index: idx });
    }
    var skipped = 0, ok = false, error = null;
    project.lockedAccess(function () {
      try {
        ok = project.executeTransaction(function (ca) {
          fresh.forEach(function (t) {
            var comp = t.chain.getComponentAtIndex(t.index);
            var map = buildParamMap(comp);
            keys.forEach(function (key) {
              if (map[key] == null) return;
              var prm = comp.getParam(map[key]);
              var spec = GR8.params.byKey[key];
              if (prm.isTimeVarying && prm.isTimeVarying()) { skipped++; return; }
              var v = spec && spec.type === "checkbox" ? values[key] > 0.5 : Number(values[key]);
              ca.addAction(prm.createSetValueAction(prm.createKeyframe(v), true));
            });
          });
        }, "GR8 Color");
      } catch (e) { error = e; }
    });
    return { ok: ok && !error, skipped: skipped, error: error };
  }

  GR8.ppro = {
    available: !!ppro,
    MATCH_NAME: MATCH_NAME,
    context: context,
    inspectSelection: inspectSelection,
    readValues: readValues,
    addEffect: addEffect,
    diagnose: diagnose,
    writeValues: writeValues
  };
})(window.GR8 = window.GR8 || {});
