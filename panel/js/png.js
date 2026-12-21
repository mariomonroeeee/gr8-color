/* GR8 Color · imágenes sin canvas.
 * UXP no tiene canvas 2D completo, así que las ruedas, curvas y miniaturas se
 * dibujan en un búfer RGBA y se muestran como PNG (data URL).
 */
(function (GR8) {
  "use strict";

  // ---------- base64 ----------
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  function toBase64(bytes) {
    var out = "", i = 0, n = bytes.length;
    for (; i + 2 < n; i += 3) {
      var v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out += B64[(v >> 18) & 63] + B64[(v >> 12) & 63] + B64[(v >> 6) & 63] + B64[v & 63];
    }
    if (i < n) {
      var a = bytes[i], b = i + 1 < n ? bytes[i + 1] : 0;
      var w = (a << 16) | (b << 8);
      out += B64[(w >> 18) & 63] + B64[(w >> 12) & 63] + (i + 1 < n ? B64[(w >> 6) & 63] : "=") + "=";
    }
    return out;
  }

  // ---------- CRC32 ----------
  var CRC = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes, start, end) {
    var c = 0xffffffff;
    for (var i = start; i < end; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function u32(arr, off, v) {
    arr[off] = (v >>> 24) & 255; arr[off + 1] = (v >>> 16) & 255; arr[off + 2] = (v >>> 8) & 255; arr[off + 3] = v & 255;
  }

  function chunk(type, data) {
    var out = new Uint8Array(12 + data.length);
    u32(out, 0, data.length);
    for (var i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    u32(out, 8 + data.length, crc32(out, 4, 8 + data.length));
    return out;
  }

  /** RGBA (Uint8Array) → data URL PNG. */
  function encodePNG(width, height, rgba) {
    var raw = new Uint8Array((width * 4 + 1) * height);
    for (var y = 0; y < height; y++) {
      raw[y * (width * 4 + 1)] = 0;
      raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
    }
    var ihdr = new Uint8Array(13);
    u32(ihdr, 0, width); u32(ihdr, 4, height);
    ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    var idat = window.pako.deflate(raw, { level: 6 });
    var parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
    var len = 0; parts.forEach(function (p) { len += p.length; });
    var all = new Uint8Array(len), off = 0;
    parts.forEach(function (p) { all.set(p, off); off += p.length; });
    return "data:image/png;base64," + toBase64(all);
  }

  /** PNG (bytes) → {width, height, rgba}. Solo 8 bits, sin entrelazado. */
  function decodePNG(bytes) {
    var sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (var s = 0; s < 8; s++) if (bytes[s] !== sig[s]) throw new Error("No es un PNG");
    var off = 8, width = 0, height = 0, depth = 0, ctype = 0, interlace = 0, palette = null, trns = null;
    var idat = [];
    while (off < bytes.length) {
      var len = (bytes[off] << 24 | bytes[off + 1] << 16 | bytes[off + 2] << 8 | bytes[off + 3]) >>> 0;
      var type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
      var data = bytes.subarray(off + 8, off + 8 + len);
      if (type === "IHDR") {
        width = (data[0] << 24 | data[1] << 16 | data[2] << 8 | data[3]) >>> 0;
        height = (data[4] << 24 | data[5] << 16 | data[6] << 8 | data[7]) >>> 0;
        depth = data[8]; ctype = data[9]; interlace = data[12];
      } else if (type === "PLTE") palette = data;
      else if (type === "tRNS") trns = data;
      else if (type === "IDAT") idat.push(data);
      else if (type === "IEND") break;
      off += 12 + len;
    }
    if (depth !== 8 || interlace) throw new Error("PNG no soportado (usa 8 bits sin entrelazado)");
    var total = 0; idat.forEach(function (d) { total += d.length; });
    var comp = new Uint8Array(total), o = 0;
    idat.forEach(function (d) { comp.set(d, o); o += d.length; });
    var raw = window.pako.inflate(comp);
    var ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
    if (!ch) throw new Error("Tipo de PNG no soportado");
    var stride = width * ch, prev = new Uint8Array(stride), cur = new Uint8Array(stride);
    var rgba = new Uint8Array(width * height * 4), p = 0;
    for (var y = 0; y < height; y++) {
      var f = raw[p++];
      for (var x = 0; x < stride; x++) {
        var r = raw[p++], a = x >= ch ? cur[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0, v;
        if (f === 0) v = r;
        else if (f === 1) v = r + a;
        else if (f === 2) v = r + b;
        else if (f === 3) v = r + ((a + b) >> 1);
        else { var pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v = r + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
        cur[x] = v & 255;
      }
      for (var i = 0; i < width; i++) {
        var q = (y * width + i) * 4;
        if (ctype === 6) { rgba[q] = cur[i * 4]; rgba[q + 1] = cur[i * 4 + 1]; rgba[q + 2] = cur[i * 4 + 2]; rgba[q + 3] = cur[i * 4 + 3]; }
        else if (ctype === 2) { rgba[q] = cur[i * 3]; rgba[q + 1] = cur[i * 3 + 1]; rgba[q + 2] = cur[i * 3 + 2]; rgba[q + 3] = 255; }
        else if (ctype === 0) { rgba[q] = rgba[q + 1] = rgba[q + 2] = cur[i]; rgba[q + 3] = 255; }
        else if (ctype === 4) { rgba[q] = rgba[q + 1] = rgba[q + 2] = cur[i * 2]; rgba[q + 3] = cur[i * 2 + 1]; }
        else { var k = cur[i]; rgba[q] = palette[k * 3]; rgba[q + 1] = palette[k * 3 + 1]; rgba[q + 2] = palette[k * 3 + 2]; rgba[q + 3] = trns && k < trns.length ? trns[k] : 255; }
      }
      var t = prev; prev = cur; cur = t;
    }
    return { width: width, height: height, rgba: rgba };
  }

  /** Reduce una imagen RGBA al tamaño dado (promedio por caja, recorte centrado a 16:9). */
  function resizeCover(img, w, h) {
    var out = new Uint8Array(w * h * 4);
    var srcAspect = img.width / img.height, dstAspect = w / h;
    var sw = img.width, sh = img.height, sx = 0, sy = 0;
    if (srcAspect > dstAspect) { sw = Math.round(img.height * dstAspect); sx = Math.round((img.width - sw) / 2); }
    else { sh = Math.round(img.width / dstAspect); sy = Math.round((img.height - sh) / 2); }
    for (var y = 0; y < h; y++) {
      var y0 = sy + Math.floor(y * sh / h), y1 = Math.max(y0 + 1, sy + Math.floor((y + 1) * sh / h));
      for (var x = 0; x < w; x++) {
        var x0 = sx + Math.floor(x * sw / w), x1 = Math.max(x0 + 1, sx + Math.floor((x + 1) * sw / w));
        var r = 0, g = 0, b = 0, n = 0;
        for (var yy = y0; yy < y1; yy += Math.max(1, ((y1 - y0) / 4) | 0)) {
          for (var xx = x0; xx < x1; xx += Math.max(1, ((x1 - x0) / 4) | 0)) {
            var q = (yy * img.width + xx) * 4; r += img.rgba[q]; g += img.rgba[q + 1]; b += img.rgba[q + 2]; n++;
          }
        }
        var o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
      }
    }
    return { width: w, height: h, rgba: out };
  }

  // ---------- Raster: dibujo simple con antialias ----------
  function Raster(w, h, bg) {
    this.w = w; this.h = h; this.px = new Uint8Array(w * h * 4);
    if (bg) for (var i = 0; i < w * h; i++) { this.px[i * 4] = bg[0]; this.px[i * 4 + 1] = bg[1]; this.px[i * 4 + 2] = bg[2]; this.px[i * 4 + 3] = bg.length > 3 ? bg[3] : 255; }
  }
  Raster.prototype.blend = function (x, y, c, a) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    var i = (y * this.w + x) * 4, p = this.px, ia = 1 - a;
    var da = p[i + 3] / 255, oa = a + da * ia;
    if (oa <= 0) return;
    p[i] = (c[0] * a + p[i] * da * ia) / oa; p[i + 1] = (c[1] * a + p[i + 1] * da * ia) / oa; p[i + 2] = (c[2] * a + p[i + 2] * da * ia) / oa;
    p[i + 3] = oa * 255;
  };
  Raster.prototype.disc = function (cx, cy, r, c, alpha) {
    alpha = alpha == null ? 1 : alpha;
    for (var y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++)
      for (var x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        var d = Math.sqrt((x + 0.5 - cx) * (x + 0.5 - cx) + (y + 0.5 - cy) * (y + 0.5 - cy));
        this.blend(x, y, c, Math.max(0, Math.min(1, r - d + 0.5)) * alpha);
      }
  };
  Raster.prototype.ring = function (cx, cy, r, width, c, alpha) {
    alpha = alpha == null ? 1 : alpha;
    for (var y = Math.floor(cy - r - width); y <= Math.ceil(cy + r + width); y++)
      for (var x = Math.floor(cx - r - width); x <= Math.ceil(cx + r + width); x++) {
        var d = Math.abs(Math.sqrt((x + 0.5 - cx) * (x + 0.5 - cx) + (y + 0.5 - cy) * (y + 0.5 - cy)) - r);
        this.blend(x, y, c, Math.max(0, Math.min(1, width / 2 - d + 0.5)) * alpha);
      }
  };
  Raster.prototype.line = function (x0, y0, x1, y1, width, c, alpha) {
    alpha = alpha == null ? 1 : alpha;
    var minx = Math.floor(Math.min(x0, x1) - width), maxx = Math.ceil(Math.max(x0, x1) + width);
    var miny = Math.floor(Math.min(y0, y1) - width), maxy = Math.ceil(Math.max(y0, y1) + width);
    var dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
    for (var y = miny; y <= maxy; y++)
      for (var x = minx; x <= maxx; x++) {
        var px = x + 0.5, py = y + 0.5;
        var t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / l2));
        var qx = x0 + t * dx - px, qy = y0 + t * dy - py;
        var d = Math.sqrt(qx * qx + qy * qy);
        this.blend(x, y, c, Math.max(0, Math.min(1, width / 2 - d + 0.5)) * alpha);
      }
  };
  Raster.prototype.toURL = function () { return encodePNG(this.w, this.h, this.px); };

  GR8.png = { encode: encodePNG, decode: decodePNG, resizeCover: resizeCover, toBase64: toBase64, Raster: Raster };
})(window.GR8 = window.GR8 || {});
