"""Abre el panel con la simulación de Premiere y saca capturas de cada pestaña.
Uso: python3 tests/preview_panel.py <carpeta_salida>"""
import sys, os, threading, http.server, functools
from playwright.sync_api import sync_playwright

root = os.path.join(os.path.dirname(__file__), "..", "panel")
out = sys.argv[1] if len(sys.argv) > 1 else "/tmp/gr8shots"
os.makedirs(out, exist_ok=True)
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=root)
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8765), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
mock = open(os.path.join(os.path.dirname(__file__), "panel-mock.js")).read()
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 560, "height": 620})
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.add_init_script(mock)
    pg.goto("http://127.0.0.1:8765/index.html")
    pg.wait_for_timeout(1500)
    pg.screenshot(path=f"{out}/1_primaria.png", full_page=True)
    # arrastrar el punto de Medios y mover un slider
    dot = pg.locator(".wheel.mid .dot")
    box = dot.bounding_box()
    pg.mouse.move(box["x"] + 6, box["y"] + 6); pg.mouse.down(); pg.mouse.move(box["x"] + 46, box["y"] - 24, steps=5); pg.mouse.up()
    pg.wait_for_timeout(300)
    # slider propio: clic a 3/4 de la barra de Exposición
    pg.locator(".srow .gs-track").first.scroll_into_view_if_needed()
    tr = pg.locator(".srow .gs-track").first.bounding_box()
    pg.mouse.click(tr["x"] + tr["width"] * 0.75, tr["y"] + 9)
    pg.mouse.move(tr["x"] + tr["width"] * 0.6, tr["y"] + 9)
    pg.mouse.down(); pg.mouse.move(tr["x"] + tr["width"] * 0.7, tr["y"] + 9, steps=4); pg.mouse.up()
    pg.wait_for_timeout(300)
    print("exposicion tras clic y arrastre:", pg.evaluate("GR8.state.values.exposure"), pg.evaluate("document.querySelector('.srow .gs-box').value"))
    pg.click("#diag"); pg.wait_for_timeout(300)
    print("diagnostico:", pg.inner_text("#toast"))
    pg.screenshot(path=f"{out}/2_primaria_drag.png", full_page=True)
    for tab in ["hsl", "curvas", "luts", "looks"]:
        pg.click(f".tab[data-tab={tab}]")
        if tab == "luts":
            pg.click("#lutFolder"); pg.wait_for_timeout(2500)
        else:
            pg.wait_for_timeout(400)
        pg.screenshot(path=f"{out}/3_{tab}.png", full_page=True)
    writes = pg.evaluate("window.__writes")
    index = pg.evaluate("window.__index")
    b.close()
srv.shutdown()
print("errores:", errors)
print("escrituras:", writes[:12], "... total", len(writes))
print("indice:", index)

# Prueba de la barra de desplazamiento: arrastrar la barra baja el contenido.
with sync_playwright() as p:
    srv2 = http.server.ThreadingHTTPServer(("127.0.0.1", 8766), handler)
    threading.Thread(target=srv2.serve_forever, daemon=True).start()
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 560, "height": 620})
    pg.add_init_script(mock)
    pg.goto("http://127.0.0.1:8766/index.html"); pg.wait_for_timeout(1200)
    t = pg.locator(".vthumb").bounding_box()
    pg.mouse.move(t["x"] + 4, t["y"] + 10); pg.mouse.down(); pg.mouse.move(t["x"] + 4, t["y"] + 400, steps=6); pg.mouse.up()
    pg.wait_for_timeout(400)
    print("scrollTop tras arrastrar la barra:", pg.evaluate("document.getElementById('main').scrollTop"))
    pg.screenshot(path=f"{out}/4_scroll_abajo.png")
    b.close(); srv2.shutdown()
