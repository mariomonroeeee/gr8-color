//! LUT 3D en memoria con búsqueda trilineal.

#[derive(Debug, Clone)]
pub struct Lut3D {
    pub size: usize,
    /// RGB, con rojo variando más rápido (mismo orden que .cube).
    pub data: Vec<[f32; 3]>,
}

impl Lut3D {
    pub fn identity(size: usize) -> Self {
        let mut data = Vec::with_capacity(size * size * size);
        let s = (size - 1) as f32;
        for b in 0..size {
            for g in 0..size {
                for r in 0..size {
                    data.push([r as f32 / s, g as f32 / s, b as f32 / s]);
                }
            }
        }
        Lut3D { size, data }
    }

    #[inline]
    fn at(&self, r: usize, g: usize, b: usize) -> [f32; 3] {
        self.data[(b * self.size + g) * self.size + r]
    }

    /// Búsqueda trilineal. Los valores fuera de 0..1 (súper blancos en 32 bits)
    /// se buscan en el borde y se les suma la diferencia, para no recortarlos.
    #[inline]
    pub fn sample(&self, rgb: [f32; 3]) -> [f32; 3] {
        let c = [rgb[0].clamp(0.0, 1.0), rgb[1].clamp(0.0, 1.0), rgb[2].clamp(0.0, 1.0)];
        let s = (self.size - 1) as f32;
        let fr = c[0] * s;
        let fg = c[1] * s;
        let fb = c[2] * s;
        let r0 = (fr as usize).min(self.size - 2);
        let g0 = (fg as usize).min(self.size - 2);
        let b0 = (fb as usize).min(self.size - 2);
        let dr = fr - r0 as f32;
        let dg = fg - g0 as f32;
        let db = fb - b0 as f32;
        let mut out = [0.0f32; 3];
        let c000 = self.at(r0, g0, b0);
        let c100 = self.at(r0 + 1, g0, b0);
        let c010 = self.at(r0, g0 + 1, b0);
        let c110 = self.at(r0 + 1, g0 + 1, b0);
        let c001 = self.at(r0, g0, b0 + 1);
        let c101 = self.at(r0 + 1, g0, b0 + 1);
        let c011 = self.at(r0, g0 + 1, b0 + 1);
        let c111 = self.at(r0 + 1, g0 + 1, b0 + 1);
        for i in 0..3 {
            let x00 = c000[i] + (c100[i] - c000[i]) * dr;
            let x10 = c010[i] + (c110[i] - c010[i]) * dr;
            let x01 = c001[i] + (c101[i] - c001[i]) * dr;
            let x11 = c011[i] + (c111[i] - c011[i]) * dr;
            let y0 = x00 + (x10 - x00) * dg;
            let y1 = x01 + (x11 - x01) * dg;
            out[i] = y0 + (y1 - y0) * db + (rgb[i] - c[i]);
        }
        out
    }
}
