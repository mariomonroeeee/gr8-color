/* GR8 Color · utilidades de color para el panel (miniaturas, ruedas, curvas). */
(function (GR8) {
  "use strict";

  function hsvToRgb(h, s, v) {
    h = ((h % 360) + 360) % 360 / 60;
    var i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
    switch (i) {
      case 0: return [v, t, p];
      case 1: return [q, v, p];
      case 2: return [p, v, t];
      case 3: return [p, q, v];
      case 4: return [t, p, v];
      default: return [v, p, q];
    }
  }

  /** Curva monótona (Fritsch–Carlson), igual que el efecto. */
  function monotoneCurve(xs, ys) {
    var n = xs.length, d = [], m = new Array(n);
    for (var i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (i = 0; i < n - 1; i++) {
      if (Math.abs(d[i]) < 1e-9) { m[i] = 0; m[i + 1] = 0; continue; }
      var a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) { var t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
    }
    return function (x) {
      if (x <= xs[0]) return ys[0] + (x - xs[0]) * m[0];
      if (x >= xs[n - 1]) return ys[n - 1] + (x - xs[n - 1]) * m[n - 1];
      var k = 0; while (k < n - 2 && x > xs[k + 1]) k++;
      var h = xs[k + 1] - xs[k], u = (x - xs[k]) / h, u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * ys[k] + (u3 - 2 * u2 + u) * h * m[k] + (-2 * u3 + 3 * u2) * ys[k + 1] + (u3 - u2) * h * m[k + 1];
    };
  }

  /** Lee un .cube (3D o 1D). */
  function parseCube(text) {
    var size3 = 0, size1 = 0, dmin = [0, 0, 0], dmax = [1, 1, 1], vals = [];
    var lines = text.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line || line[0] === "#") continue;
      var c = line.charCodeAt(0);
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) {
        var parts = line.split(/\s+/), key = parts[0].toUpperCase();
        if (key === "LUT_3D_SIZE") size3 = parseInt(parts[1], 10);
        else if (key === "LUT_1D_SIZE") size1 = parseInt(parts[1], 10);
        else if (key === "DOMAIN_MIN") dmin = [+parts[1], +parts[2], +parts[3]];
        else if (key === "DOMAIN_MAX") dmax = [+parts[1], +parts[2], +parts[3]];
        continue;
      }
      var p = line.split(/\s+/);
      vals.push(+p[0], +p[1], +p[2]);
    }
    var data = new Float32Array(vals);
    if (size3 >= 2 && data.length === size3 * size3 * size3 * 3) return { kind: 3, size: size3, data: data, dmin: dmin, dmax: dmax };
    if (size1 >= 2 && data.length === size1 * 3) return { kind: 1, size: size1, data: data, dmin: dmin, dmax: dmax };
    throw new Error("Archivo .cube inválido");
  }

  function applyCube(lut, rgb) {
    var n = [0, 0, 0], i;
    for (i = 0; i < 3; i++) n[i] = Math.max(0, Math.min(1, (rgb[i] - lut.dmin[i]) / Math.max(1e-6, lut.dmax[i] - lut.dmin[i])));
    var s = lut.size - 1, d = lut.data;
    if (lut.kind === 1) {
      var o1 = [0, 0, 0];
      for (i = 0; i < 3; i++) { var x = n[i] * s, a = Math.min(Math.floor(x), s - 1), t = x - a; o1[i] = d[a * 3 + i] + (d[(a + 1) * 3 + i] - d[a * 3 + i]) * t; }
      return o1;
    }
    var fr = n[0] * s, fg = n[1] * s, fb = n[2] * s;
    var r0 = Math.min(Math.floor(fr), s - 1), g0 = Math.min(Math.floor(fg), s - 1), b0 = Math.min(Math.floor(fb), s - 1);
    var dr = fr - r0, dg = fg - g0, db = fb - b0, N = lut.size;
    function at(r, g, b, c) { return d[((b * N + g) * N + r) * 3 + c]; }
    var out = [0, 0, 0];
    for (var c = 0; c < 3; c++) {
      var x00 = at(r0, g0, b0, c) + (at(r0 + 1, g0, b0, c) - at(r0, g0, b0, c)) * dr;
      var x10 = at(r0, g0 + 1, b0, c) + (at(r0 + 1, g0 + 1, b0, c) - at(r0, g0 + 1, b0, c)) * dr;
      var x01 = at(r0, g0, b0 + 1, c) + (at(r0 + 1, g0, b0 + 1, c) - at(r0, g0, b0 + 1, c)) * dr;
      var x11 = at(r0, g0 + 1, b0 + 1, c) + (at(r0 + 1, g0 + 1, b0 + 1, c) - at(r0, g0 + 1, b0 + 1, c)) * dr;
      var y0 = x00 + (x10 - x00) * dg, y1 = x01 + (x11 - x01) * dg;
      out[c] = y0 + (y1 - y0) * db;
    }
    return out;
  }

  /** Imagen de referencia de 16:9 para las miniaturas: cielo, sol, piel, pasto y una tira de colores. */
  function referenceImage(w, h) {
    var px = new Uint8Array(w * h * 4);
    var skin = [0.80, 0.56, 0.44], patches = [[0.75, 0.2, 0.2], [0.85, 0.6, 0.2], [0.85, 0.8, 0.3], [0.3, 0.65, 0.3], [0.25, 0.6, 0.7], [0.25, 0.35, 0.75], [0.5, 0.3, 0.6], [0.5, 0.5, 0.5]];
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var u = x / w, v = y / h, c;
      if (v > 0.86) {
        c = patches[Math.min(7, Math.floor(u * 8))];
      } else if (v < 0.55) {
        var t = v / 0.55;
        c = [0.45 + 0.4 * t, 0.62 + 0.18 * t, 0.82 - 0.12 * t];
        var ds = Math.hypot((u - 0.7) * 1.78, v - 0.25);
        if (ds < 0.13) { var k = 1 - ds / 0.13; c = [c[0] + (1 - c[0]) * k, c[1] + (0.95 - c[1]) * k, c[2] + (0.8 - c[2]) * k]; }
      } else {
        var g = (v - 0.55) / 0.31;
        c = [0.36 - 0.14 * g, 0.45 - 0.17 * g, 0.24 - 0.1 * g];
      }
      // persona: cabeza y torso
      var hx = (u - 0.27) * 1.78, hy = v - 0.36;
      if (Math.hypot(hx, hy) < 0.085) c = [skin[0] * (1 - hy), skin[1] * (1 - hy), skin[2] * (1 - hy)];
      if (Math.abs(u - 0.27) < 0.075 && v > 0.45 && v < 0.86) c = [0.16, 0.22, 0.3];
      var o = (y * w + x) * 4;
      px[o] = Math.round(Math.max(0, Math.min(1, c[0])) * 255);
      px[o + 1] = Math.round(Math.max(0, Math.min(1, c[1])) * 255);
      px[o + 2] = Math.round(Math.max(0, Math.min(1, c[2])) * 255);
      px[o + 3] = 255;
    }
    return { width: w, height: h, rgba: px };
  }

  function applyCubeToImage(lut, img) {
    var out = new Uint8Array(img.rgba.length);
    for (var i = 0; i < img.rgba.length; i += 4) {
      var o = applyCube(lut, [img.rgba[i] / 255, img.rgba[i + 1] / 255, img.rgba[i + 2] / 255]);
      out[i] = Math.max(0, Math.min(255, Math.round(o[0] * 255)));
      out[i + 1] = Math.max(0, Math.min(255, Math.round(o[1] * 255)));
      out[i + 2] = Math.max(0, Math.min(255, Math.round(o[2] * 255)));
      out[i + 3] = 255;
    }
    return { width: img.width, height: img.height, rgba: out };
  }

  /** Rueda de color: rojo a la derecha, tonos en sentido antihorario. */
  function wheelImage(size, darkCenter) {
    var r = new GR8.png.Raster(size, size, [0, 0, 0, 0]);
    var c = size / 2, R = size / 2 - 1;
    for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) {
      var dx = x + 0.5 - c, dy = c - (y + 0.5), d = Math.sqrt(dx * dx + dy * dy);
      if (d > R + 1) continue;
      var hue = Math.atan2(dy, dx) * 180 / Math.PI;
      var sat = Math.min(1, d / R);
      var rgb = hsvToRgb(hue, sat * 0.75, 0.82);
      var shade = darkCenter ? 0.25 + 0.75 * Math.pow(sat, 0.8) : 1;
      var bg = [31 / 255, 31 / 255, 34 / 255];
      var col = [bg[0] + (rgb[0] - bg[0]) * shade, bg[1] + (rgb[1] - bg[1]) * shade, bg[2] + (rgb[2] - bg[2]) * shade];
      var a = Math.max(0, Math.min(1, R - d + 0.5));
      r.blend(x, y, [col[0] * 255, col[1] * 255, col[2] * 255], a);
    }
    r.line(c, c - R + 8, c, c + R - 8, 1, [255, 255, 255], 0.12);
    r.line(c - R + 8, c, c + R - 8, c, 1, [255, 255, 255], 0.12);
    return r.toURL();
  }

  GR8.color = {
    hsvToRgb: hsvToRgb,
    monotoneCurve: monotoneCurve,
    parseCube: parseCube,
    applyCube: applyCube,
    applyCubeToImage: applyCubeToImage,
    referenceImage: referenceImage,
    wheelImage: wheelImage,
    HSL_KEYS: ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "magenta"],
    HSL_NAMES: ["Rojos", "Naranjas", "Amarillos", "Verdes", "Cianes", "Azules", "Morados", "Magentas"],
    HSL_CENTERS: [0, 30, 60, 120, 180, 220, 270, 315]
  };
})(window.GR8 = window.GR8 || {});
