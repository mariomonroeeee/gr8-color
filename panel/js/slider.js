/* GR8 Color · slider propio.
 * El <input type="range"> de UXP en Premiere salta a los extremos, así que
 * todos los sliders del panel usan este: lee la posición del mouse directamente,
 * acepta clic en cualquier punto de la barra y tiene cajita para escribir el número.
 */
(function (GR8) {
  "use strict";

  function Slider(host, opts) {
    this.min = Number(opts.min);
    this.max = Number(opts.max);
    this.step = Number(opts.step) || 1;
    this.prec = opts.prec || 0;
    this.signed = opts.signed != null ? opts.signed : this.min < 0;
    this.suffix = opts.suffix || "";
    this.onInput = opts.onInput || function () {};
    this.onEnd = opts.onEnd || function () {};
    this.value = this.min;

    host.className = (host.className ? host.className + " " : "") + "gslider";
    this.track = document.createElement("div"); this.track.className = "gs-track";
    this.fill = document.createElement("div"); this.fill.className = "gs-fill";
    this.thumb = document.createElement("div"); this.thumb.className = "gs-thumb";
    this.track.appendChild(this.fill); this.track.appendChild(this.thumb);
    this.box = document.createElement("input"); this.box.type = "text"; this.box.className = "gs-box";
    host.appendChild(this.track);
    if (opts.box !== false) host.appendChild(this.box);

    var self = this;
    this.track.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      GR8.state && (GR8.state.dragging = true);
      self.fromX(e.clientX);
      function move(ev) { self.fromX(ev.clientX); }
      function up() {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        GR8.state && (GR8.state.dragging = false);
        self.onEnd(self.value);
      }
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
    });
    function commitBox() {
      var v = parseFloat(String(self.box.value).replace(",", ".").replace("%", ""));
      if (!isNaN(v)) { self.set(v); self.onInput(self.value); self.onEnd(self.value); } else self.render();
    }
    this.box.addEventListener("keydown", function (e) { if (e.key === "Enter") { commitBox(); self.box.blur(); } });
    this.box.addEventListener("blur", commitBox);
    this.set(opts.value != null ? opts.value : this.min);
  }

  Slider.prototype.fromX = function (clientX) {
    var r = this.track.getBoundingClientRect();
    var t = r.width > 0 ? (clientX - r.left) / r.width : 0;
    t = Math.max(0, Math.min(1, t));
    var v = this.min + t * (this.max - this.min);
    v = Math.round(v / this.step) * this.step;
    if (v === this.value) return;
    this.set(v);
    this.onInput(this.value);
  };

  Slider.prototype.set = function (v) {
    v = Math.max(this.min, Math.min(this.max, Number(v)));
    if (isNaN(v)) return;
    this.value = v;
    this.render();
  };

  Slider.prototype.render = function () {
    var t = (this.value - this.min) / ((this.max - this.min) || 1);
    this.thumb.style.left = (t * 100) + "%";
    // El relleno sale del cero en sliders con negativos (como Lumetri).
    var z = this.min < 0 && this.max > 0 ? (0 - this.min) / (this.max - this.min) : 0;
    var a = Math.min(z, t), b = Math.max(z, t);
    this.fill.style.left = (a * 100) + "%";
    this.fill.style.width = ((b - a) * 100) + "%";
    var s = this.prec ? this.value.toFixed(this.prec) : String(Math.round(this.value));
    if (this.signed && this.value > 0) s = "+" + s;
    if (document.activeElement !== this.box) this.box.value = s + this.suffix;
  };

  GR8.Slider = Slider;
})(window.GR8 = window.GR8 || {});
