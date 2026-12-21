//! Orden del proceso de color (igual que en el panel):
//! LUT de cámara → exposición y balance → 3 vías → contraste → regiones →
//! curvas → HSL → saturación/vibrance → LUT creativo → fade → fuerza.

use std::sync::Arc;

use crate::cube::CubeLut;
use crate::curve::Curve;
use crate::lut3d::Lut3D;
use crate::settings::{Settings, Wheel, CURVE_XS, HSL_CENTERS};

const LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

#[inline]
fn luma(c: [f32; 3]) -> f32 {
    c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2]
}

#[inline]
fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn mix3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

pub fn hsv_to_rgb(h: f32, s: f32, v: f32) -> [f32; 3] {
    let h = h.rem_euclid(360.0) / 60.0;
    let i = h.floor();
    let f = h - i;
    let p = v * (1.0 - s);
    let q = v * (1.0 - s * f);
    let t = v * (1.0 - s * (1.0 - f));
    match i as i32 {
        0 => [v, t, p],
        1 => [q, v, p],
        2 => [p, v, t],
        3 => [p, q, v],
        4 => [t, p, v],
        _ => [v, p, q],
    }
}

pub fn rgb_to_hsv(c: [f32; 3]) -> (f32, f32, f32) {
    let max = c[0].max(c[1]).max(c[2]);
    let min = c[0].min(c[1]).min(c[2]);
    let d = max - min;
    let v = max;
    let s = if max > 1e-6 { d / max } else { 0.0 };
    if d < 1e-6 {
        return (0.0, s, v);
    }
    let h = if max == c[0] {
        60.0 * ((c[1] - c[2]) / d).rem_euclid(6.0)
    } else if max == c[1] {
        60.0 * ((c[2] - c[0]) / d + 2.0)
    } else {
        60.0 * ((c[0] - c[1]) / d + 4.0)
    };
    (h, s, v)
}

/// Dirección de color de una rueda: (x, y) en -100..100, rojo a la derecha,
/// los tonos avanzan en sentido antihorario (y hacia arriba).
/// Devuelve un desplazamiento RGB que no cambia la luminancia.
pub fn wheel_chroma(w: &Wheel) -> [f32; 3] {
    let x = w.x / 100.0;
    let y = w.y / 100.0;
    let r = (x * x + y * y).sqrt().min(1.0);
    if r < 1e-5 {
        return [0.0; 3];
    }
    let hue = y.atan2(x).to_degrees();
    let c = hsv_to_rgb(hue, 1.0, 1.0);
    let l = luma(c);
    [(c[0] - l) * r, (c[1] - l) * r, (c[2] - l) * r]
}

pub struct Pipeline {
    s: Settings,
    cam: Option<Arc<CubeLut>>,
    cre: Option<Arc<CubeLut>>,
    exposure_gain: f32,
    wb_gain: [f32; 3],
    lift: [f32; 3],
    gain: [f32; 3],
    inv_gamma: [f32; 3],
    curves: [Curve; 4],
    curves_identity: [bool; 4],
    hsl_active: bool,
}

impl Pipeline {
    pub fn new(s: &Settings, cam: Option<Arc<CubeLut>>, cre: Option<Arc<CubeLut>>) -> Self {
        let exposure_gain = 2f32.powf(s.exposure / 100.0 * 2.0);

        let t = s.temperature / 100.0;
        let m = s.tint / 100.0;
        let mut wb = [(1.0 + 0.30 * t) * (1.0 + 0.10 * m), 1.0 - 0.25 * m, (1.0 - 0.30 * t) * (1.0 + 0.10 * m)];
        let k = luma(wb).max(1e-3);
        for g in wb.iter_mut() {
            *g /= k;
        }

        let csh = wheel_chroma(&s.shadows);
        let cmid = wheel_chroma(&s.mids);
        let chi = wheel_chroma(&s.highs);
        let mut lift = [0.0; 3];
        let mut gain = [1.0; 3];
        let mut inv_gamma = [1.0; 3];
        for i in 0..3 {
            lift[i] = csh[i] * 0.15 + s.shadows.l / 100.0 * 0.15;
            gain[i] = (1.0 + chi[i] * 0.35 + s.highs.l / 100.0 * 0.5).max(0.0);
            let g = (1.0 + cmid[i] * 0.35 + s.mids.l / 100.0 * 0.5).max(0.2);
            inv_gamma[i] = 1.0 / g;
        }

        let make = |pts: &[f32; 5]| {
            let ys: Vec<f32> = pts.iter().map(|y| y / 100.0).collect();
            Curve::new(&CURVE_XS, &ys)
        };
        let curves = [make(&s.curves[0]), make(&s.curves[1]), make(&s.curves[2]), make(&s.curves[3])];
        let curves_identity = [
            curves[0].is_identity(),
            curves[1].is_identity(),
            curves[2].is_identity(),
            curves[3].is_identity(),
        ];
        let hsl_active = s.hsl.iter().any(|b| b.hue != 0.0 || b.sat != 0.0 || b.lum != 0.0);

        Pipeline {
            s: s.clone(),
            cam,
            cre,
            exposure_gain,
            wb_gain: wb,
            lift,
            gain,
            inv_gamma,
            curves,
            curves_identity,
            hsl_active,
        }
    }

    /// true si con estos ajustes la imagen no cambia.
    pub fn is_identity(&self) -> bool {
        self.s == Settings { strength: self.s.strength, ..Settings::default() } && self.cam.is_none() && self.cre.is_none()
            || self.s.strength <= 0.0
    }

    pub fn eval(&self, input: [f32; 3]) -> [f32; 3] {
        let s = &self.s;
        let mut c = input;

        if let Some(cam) = &self.cam {
            c = mix3(c, cam.apply(c), s.cam_mix / 100.0);
        }

        // Exposición y balance en lineal (aprox. gamma 2.2).
        if self.exposure_gain != 1.0 || self.wb_gain != [1.0; 3] {
            for i in 0..3 {
                let lin = c[i].max(0.0).powf(2.2) * self.exposure_gain * self.wb_gain[i];
                c[i] = lin.powf(1.0 / 2.2);
            }
        }

        // 3 vías: lift / gamma / gain.
        for i in 0..3 {
            let mut v = c[i] * self.gain[i] + self.lift[i] * (1.0 - c[i]);
            if v > 0.0 && self.inv_gamma[i] != 1.0 {
                v = v.powf(self.inv_gamma[i]);
            }
            c[i] = v;
        }

        // Contraste alrededor del pivote.
        if s.contrast != 0.0 {
            let p = s.pivot / 100.0;
            let k = 1.0 + s.contrast / 100.0;
            for v in c.iter_mut() {
                *v = p + (*v - p) * k;
            }
        }

        // Regiones de altas y sombras.
        if s.hi_region != 0.0 || s.sh_region != 0.0 {
            let l = luma(c);
            let wh = smoothstep(0.45, 1.0, l);
            let ws = 1.0 - smoothstep(0.0, 0.5, l);
            let fh = 1.0 + s.hi_region / 100.0 * 0.4 * wh;
            for v in c.iter_mut() {
                *v *= fh;
                if s.sh_region > 0.0 {
                    *v += s.sh_region / 100.0 * 0.15 * ws;
                } else {
                    *v *= 1.0 + s.sh_region / 100.0 * 0.6 * ws;
                }
            }
        }

        // Curvas: luma (maestra) y luego por canal.
        if !self.curves_identity[0] {
            for v in c.iter_mut() {
                *v = self.curves[0].eval(*v);
            }
        }
        for i in 0..3 {
            if !self.curves_identity[i + 1] {
                c[i] = self.curves[i + 1].eval(c[i]);
            }
        }

        // HSL por rangos de color.
        if self.hsl_active {
            c = self.apply_hsl(c);
        }

        // Saturación y vibrance.
        if s.saturation != 0.0 || s.vibrance != 0.0 {
            let l = luma(c);
            let max = c[0].max(c[1]).max(c[2]);
            let min = c[0].min(c[1]).min(c[2]);
            let cur = if max > 1e-6 { ((max - min) / max).clamp(0.0, 1.0) } else { 0.0 };
            let mut f = (1.0 + s.saturation / 100.0) * (1.0 + s.vibrance / 100.0 * (1.0 - cur));
            if s.skin_protect && s.vibrance > 0.0 {
                f = 1.0 + (f - 1.0) * (1.0 - 0.7 * self.skin_mask(c));
            }
            for v in c.iter_mut() {
                *v = l + (*v - l) * f.max(0.0);
            }
        }

        if let Some(cre) = &self.cre {
            c = mix3(c, cre.apply(c), s.cre_mix / 100.0);
        }

        if s.fade > 0.0 {
            let f = s.fade / 100.0 * 0.12;
            for v in c.iter_mut() {
                *v = f + *v * (1.0 - f);
            }
        }

        if s.strength < 100.0 {
            c = mix3(input, c, (s.strength / 100.0).max(0.0));
        }
        c
    }

    /// Qué tanto parece piel un color (tonos naranjas con saturación media).
    fn skin_mask(&self, c: [f32; 3]) -> f32 {
        let (h, sat, v) = rgb_to_hsv(c);
        let dh = ((h - 22.0 + 180.0).rem_euclid(360.0) - 180.0).abs();
        let hue_w = 1.0 - smoothstep(10.0, 28.0, dh);
        let sat_w = smoothstep(0.08, 0.2, sat) * (1.0 - smoothstep(0.6, 0.8, sat));
        let v_w = smoothstep(0.1, 0.3, v);
        hue_w * sat_w * v_w
    }

    fn apply_hsl(&self, c: [f32; 3]) -> [f32; 3] {
        let (h, s, v) = rgb_to_hsv(c);
        let amount0 = smoothstep(0.03, 0.25, s);
        if amount0 <= 0.0 {
            return c;
        }
        // Mezcla suave entre las dos bandas vecinas (suman 1).
        let n = HSL_CENTERS.len();
        let mut i0 = n - 1;
        for i in 0..n {
            let a = HSL_CENTERS[i];
            let b = if i + 1 < n { HSL_CENTERS[i + 1] } else { HSL_CENTERS[0] + 360.0 };
            let hh = if h < HSL_CENTERS[0] { h + 360.0 } else { h };
            if hh >= a && hh < b {
                i0 = i;
                break;
            }
        }
        let i1 = (i0 + 1) % n;
        let a = HSL_CENTERS[i0];
        let b = if i1 == 0 { HSL_CENTERS[0] + 360.0 } else { HSL_CENTERS[i1] };
        let hh = if h < a { h + 360.0 } else { h };
        let t = smoothstep(0.0, 1.0, (hh - a) / (b - a));
        let b0 = self.s.hsl[i0];
        let b1 = self.s.hsl[i1];
        let dh = b0.hue * (1.0 - t) + b1.hue * t;
        let ds = b0.sat * (1.0 - t) + b1.sat * t;
        let dl = b0.lum * (1.0 - t) + b1.lum * t;
        let mut amount = amount0;
        if self.s.skin_protect {
            amount *= 1.0 - 0.85 * self.skin_mask(c);
        }
        let nh = h + dh * amount;
        let ns = (s * (1.0 + ds / 100.0 * amount)).clamp(0.0, 1.0);
        let nv = v * (1.0 + dl / 100.0 * 0.5 * amount);
        hsv_to_rgb(nh, ns, nv)
    }
}

/// Hornea todo el proceso en un LUT 3D del tamaño indicado.
pub fn bake(settings: &Settings, cam: Option<Arc<CubeLut>>, cre: Option<Arc<CubeLut>>, size: usize) -> Lut3D {
    let p = Pipeline::new(settings, cam, cre);
    let mut lut = Lut3D::identity(size);
    for px in lut.data.iter_mut() {
        *px = p.eval(*px);
    }
    lut
}
