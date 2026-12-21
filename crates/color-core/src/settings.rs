//! Valores de todos los controles, en las unidades del panel (-100..100, etc.).

use std::collections::HashMap;

use crate::params::ParamTable;

pub const HSL_KEYS: [&str; 8] = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "magenta"];
/// Centro de cada rango de color en grados (rueda HSV).
pub const HSL_CENTERS: [f32; 8] = [0.0, 30.0, 60.0, 120.0, 180.0, 220.0, 270.0, 315.0];
pub const CURVE_XS: [f32; 5] = [0.0, 0.25, 0.5, 0.75, 1.0];

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Wheel {
    pub x: f32,
    pub y: f32,
    pub l: f32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HslBand {
    pub hue: f32,
    pub sat: f32,
    pub lum: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Settings {
    pub strength: f32,
    pub cam_lut: u32,
    pub cam_mix: f32,
    pub exposure: f32,
    pub temperature: f32,
    pub tint: f32,
    pub contrast: f32,
    pub pivot: f32,
    pub hi_region: f32,
    pub sh_region: f32,
    pub saturation: f32,
    pub vibrance: f32,
    pub fade: f32,
    pub shadows: Wheel,
    pub mids: Wheel,
    pub highs: Wheel,
    /// Curvas: [luma, rojo, verde, azul] × 5 puntos (0..100).
    pub curves: [[f32; 5]; 4],
    pub hsl: [HslBand; 8],
    pub skin_protect: bool,
    pub cre_lut: u32,
    pub cre_mix: f32,
}

impl Default for Settings {
    fn default() -> Self {
        Self::from_map(&HashMap::new())
    }
}

impl Settings {
    /// Construye los ajustes desde un mapa clave → valor. Lo que falte toma su valor
    /// por defecto de panel/params.json.
    pub fn from_map(values: &HashMap<String, f64>) -> Self {
        let table = ParamTable::get();
        let mut v: HashMap<&str, f32> = HashMap::new();
        for p in table.all() {
            let val = values.get(&p.key).copied().unwrap_or(p.default);
            v.insert(p.key.as_str(), val as f32);
        }
        let g = |k: &str| *v.get(k).unwrap_or(&0.0);
        let wheel = |p: &str| Wheel { x: g(&format!("{p}_x")), y: g(&format!("{p}_y")), l: g(&format!("{p}_l")) };
        let mut curves = [[0.0; 5]; 4];
        for (ci, c) in ["l", "r", "g", "b"].iter().enumerate() {
            for (pi, x) in [0, 25, 50, 75, 100].iter().enumerate() {
                curves[ci][pi] = g(&format!("curve_{c}_{x}"));
            }
        }
        let mut hsl = [HslBand { hue: 0.0, sat: 0.0, lum: 0.0 }; 8];
        for (i, k) in HSL_KEYS.iter().enumerate() {
            hsl[i] = HslBand {
                hue: g(&format!("hsl_{k}_h")),
                sat: g(&format!("hsl_{k}_s")),
                lum: g(&format!("hsl_{k}_l")),
            };
        }
        Settings {
            strength: g("strength"),
            cam_lut: g("cam_lut").round().max(0.0) as u32,
            cam_mix: g("cam_mix"),
            exposure: g("exposure"),
            temperature: g("temperature"),
            tint: g("tint"),
            contrast: g("contrast"),
            pivot: g("pivot"),
            hi_region: g("hi_region"),
            sh_region: g("sh_region"),
            saturation: g("saturation"),
            vibrance: g("vibrance"),
            fade: g("fade"),
            shadows: wheel("sh"),
            mids: wheel("mid"),
            highs: wheel("hi"),
            curves,
            hsl,
            skin_protect: g("skin_protect") > 0.5,
            cre_lut: g("cre_lut").round().max(0.0) as u32,
            cre_mix: g("cre_mix"),
        }
    }

    /// Huella estable de los ajustes, para la caché del LUT horneado.
    pub fn fingerprint(&self) -> u64 {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        let mut feed = |x: f32| {
            for b in x.to_bits().to_le_bytes() {
                h ^= b as u64;
                h = h.wrapping_mul(0x0100_0000_01b3);
            }
        };
        let s = self;
        for x in [
            s.strength, s.cam_lut as f32, s.cam_mix, s.exposure, s.temperature, s.tint, s.contrast, s.pivot,
            s.hi_region, s.sh_region, s.saturation, s.vibrance, s.fade, s.cre_lut as f32, s.cre_mix,
            if s.skin_protect { 1.0 } else { 0.0 },
        ] {
            feed(x);
        }
        for w in [s.shadows, s.mids, s.highs] {
            feed(w.x);
            feed(w.y);
            feed(w.l);
        }
        for c in s.curves.iter() {
            for x in c {
                feed(*x);
            }
        }
        for b in s.hsl.iter() {
            feed(b.hue);
            feed(b.sat);
            feed(b.lum);
        }
        h
    }
}
