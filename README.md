# GR8 Color

Corrección de color para Premiere Pro al estilo Red Giant Colorista, con navegador de LUTs con miniaturas (idea tomada de Dehancer).

Tiene dos partes que trabajan juntas:

| Parte | Qué hace | Archivo |
|---|---|---|
| **Efecto "GR8 Color"** | Procesa la imagen en la línea de tiempo (nativo, Apple Silicon + Intel) | `GR8Color-Efecto-x.y.z.pkg` |
| **Panel "GR8 Color"** | La interfaz: ruedas, básicos, HSL, curvas, LUTs y Looks | `GR8Color-Panel-x.y.z.ccx` |

## Descargar

Siempre está la última versión en **Releases → "GR8 Color · última versión"**:
https://github.com/mariomonroeeee/gr8-color/releases/tag/ultima-version

Se compila sola en GitHub cada vez que cambia el código (pestaña **Actions**).

## Instalar en Mac

1. **Cierra Premiere.**
2. **Efecto:** doble clic en `GR8Color-Efecto-….pkg` y sigue los pasos (pide tu contraseña de Mac una vez).
   - Si macOS dice que no puede verificar al desarrollador: abre **Ajustes del Sistema → Privacidad y seguridad**, baja hasta el aviso de GR8Color y da clic en **Abrir de todos modos**.
3. **Panel:** doble clic en `GR8Color-Panel-….ccx`. Se abre Creative Cloud y lo instala.
   - Plan B: abre **UXP Developer Tool** (se instala desde Creative Cloud), clic en **Add Plugin**, elige `manifest.json` dentro del `.zip` del panel descomprimido y luego **Load**.
4. Abre Premiere. El panel está en el menú **Ventana (Window) → UXP Plugins → GR8 Color**.

## Cómo se usa

1. Selecciona uno o varios clips en la línea de tiempo.
2. En el panel da clic en **Aplicar GR8 Color** (o simplemente mueve cualquier control: el efecto se agrega solo).
3. Todo lo que muevas se aplica a **todos los clips seleccionados**.

- **Primaria:** ruedas de sombras, medios y altas (arrastra el punto; Shift = movimiento fino; doble clic = resetear) y sliders de exposición, contraste, pivote, saturación, vibrance, temperatura, tinte, regiones de altas/sombras y fade.
- **HSL:** arrastra cada punto de color: girarlo cambia el tono, acercarlo o alejarlo del centro cambia la saturación. "Proteger piel" evita que los cambios ensucien los tonos de piel.
- **Curvas:** luma, rojo, verde y azul con 5 puntos cada una.
- **LUTs:** elige tu carpeta de `.cube`. Verás miniaturas con cada LUT aplicado. Clic en una miniatura la pone en la ranura **LUT creativo** o **LUT de cámara** (elige cuál arriba de las miniaturas) y ajusta la intensidad con su slider.
  - Para que las miniaturas muestren tu toma: en el Monitor del programa usa el botón de cámara (**Exportar fotograma**) como PNG y elígelo con **Usar fotograma (PNG)**.
  - Si la carpeta es enorme, activa **Solo nombres**.
- **Looks:** looks GR8 de arranque y los tuyos. Se pueden exportar e importar para compartirlos con el equipo.
- **Copiar corrección / Pegar en seleccionados:** pasa una corrección completa a otros clips.
- **Antes / Después:** baja la fuerza a 0 y la regresa.

También puedes mover los mismos controles en **Controles de efectos** (los grupos de "GR8 Color").

## Cómo funciona por dentro

- Todo el proceso de color se "hornea" en un LUT 3D de 49³ cada vez que cambias algo; el render solo hace una búsqueda por pixel (muy rápido, también en 4K y en 32 bits sin recortar súper blancos).
- Orden: LUT de cámara → exposición y balance → 3 vías → contraste → regiones → curvas → HSL → saturación/vibrance → LUT creativo → fade → fuerza.
- Los efectos de Adobe no pueden guardar rutas de archivo que un panel pueda escribir, así que el panel le da un número a cada `.cube` y guarda la relación en `~/Library/Application Support/GR8Color/luts.json`. El efecto lee ese archivo. Si mueves o renombras un LUT, vuelve a abrir la carpeta en el panel.

## Estructura del código

- `panel/params.json`: lista única de controles (nombres, rangos, valores por defecto). La usan el efecto y el panel.
- `crates/color-core`: motor de color en Rust con pruebas (`cargo test -p gr8-color-core`).
- `crates/effect`: el efecto para Premiere/After Effects (SDK de Adobe vía el crate `after-effects`).
- `panel/`: panel UXP (HTML/JS sin compilación).
- `tests/preview_panel.py`: abre el panel en Chrome con un Premiere simulado y saca capturas.
- `scripts/build-macos.sh`: compila, firma y empaqueta (lo usa GitHub Actions).

## Pendiente (siguientes versiones)

- Corrección guiada, keyer de piel, Clarity y Highlight Boost (necesitan procesar vecinos de pixel).
- Grano, halation, bloom y viñeta estilo película.
- Ruedas dibujadas directamente en Controles de efectos.
- Render por GPU (Metal).
- Exportar la corrección como `.cube`.
- Versión de Windows.
