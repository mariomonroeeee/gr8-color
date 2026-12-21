/* GR8 Color · barra de desplazamiento siempre visible.
 * UXP en Mac oculta las barras nativas, así que dibujamos una propia que se
 * arrastra, responde a clics en el riel y se sincroniza con la rueda/trackpad.
 */
(function (GR8) {
  "use strict";

  function attach(content, track) {
    var thumb = document.createElement("div");
    thumb.className = "vthumb";
    track.appendChild(thumb);
    var MIN = 32, last = "";

    function metrics() {
      var view = content.clientHeight, total = content.scrollHeight, trackH = track.clientHeight;
      var thumbH = Math.max(MIN, Math.round(trackH * view / Math.max(total, 1)));
      return { view: view, total: total, trackH: trackH, thumbH: thumbH, maxScroll: Math.max(0, total - view), maxThumb: Math.max(0, trackH - thumbH) };
    }

    function update() {
      var m = metrics();
      var key = [m.view, m.total, m.trackH, content.scrollTop].join(",");
      if (key === last) return;
      last = key;
      if (m.maxScroll <= 1) { track.style.display = "none"; return; }
      track.style.display = "block";
      thumb.style.height = m.thumbH + "px";
      thumb.style.top = Math.round(m.maxThumb * content.scrollTop / m.maxScroll) + "px";
    }

    content.addEventListener("scroll", update);
    setInterval(update, 250); // el contenido cambia de alto al cambiar de pestaña o de tamaño

    thumb.addEventListener("pointerdown", function (e) {
      e.preventDefault(); e.stopPropagation();
      var startY = e.clientY, startScroll = content.scrollTop, m = metrics();
      thumb.className = "vthumb drag";
      function move(ev) {
        if (!m.maxThumb) return;
        content.scrollTop = startScroll + (ev.clientY - startY) * m.maxScroll / m.maxThumb;
        update();
      }
      function up() {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerup", up);
        thumb.className = "vthumb";
      }
      document.addEventListener("pointermove", move);
      document.addEventListener("pointerup", up);
    });

    // Clic en el riel: avanza o retrocede una pantalla.
    track.addEventListener("pointerdown", function (e) {
      if (e.target !== track) return;
      var rect = thumb.getBoundingClientRect();
      content.scrollTop += (e.clientY < rect.top ? -1 : 1) * content.clientHeight * 0.9;
      update();
    });

    update();
    return { update: update };
  }

  GR8.scrollbar = { attach: attach };
})(window.GR8 = window.GR8 || {});
