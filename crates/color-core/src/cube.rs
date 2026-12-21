//! Lector de archivos .cube (formato Adobe/Resolve), 3D y 1D.

use crate::lut3d::Lut3D;

#[derive(Debug, Clone)]
pub enum CubeLut {
    ThreeD { lut: Lut3D, domain_min: [f32; 3], domain_max: [f32; 3] },
    OneD { table: Vec<[f32; 3]>, domain_min: [f32; 3], domain_max: [f32; 3] },
}

impl CubeLut {
    pub fn apply(&self, rgb: [f32; 3]) -> [f32; 3] {
        match self {
            CubeLut::ThreeD { lut, domain_min, domain_max } => {
                let n = norm(rgb, domain_min, domain_max);
                lut.sample(n)
            }
            CubeLut::OneD { table, domain_min, domain_max } => {
                let n = norm(rgb, domain_min, domain_max);
                let s = (table.len() - 1) as f32;
                let mut out = [0.0; 3];
                for i in 0..3 {
                    let x = n[i].clamp(0.0, 1.0) * s;
                    let i0 = (x as usize).min(table.len() - 2);
                    let t = x - i0 as f32;
                    out[i] = table[i0][i] + (table[i0 + 1][i] - table[i0][i]) * t;
                }
                out
            }
        }
    }
}

fn norm(rgb: [f32; 3], lo: &[f32; 3], hi: &[f32; 3]) -> [f32; 3] {
    let mut o = [0.0; 3];
    for i in 0..3 {
        let span = (hi[i] - lo[i]).max(1e-6);
        o[i] = (rgb[i] - lo[i]) / span;
    }
    o
}

pub fn parse_cube(text: &str) -> Result<CubeLut, String> {
    let mut size3 = 0usize;
    let mut size1 = 0usize;
    let mut dmin = [0.0f32; 3];
    let mut dmax = [1.0f32; 3];
    let mut data: Vec<[f32; 3]> = Vec::new();
    for raw in text.lines() {
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let first = line.as_bytes()[0];
        if first.is_ascii_alphabetic() {
            let mut it = line.split_whitespace();
            let key = it.next().unwrap_or("").to_ascii_uppercase();
            let nums: Vec<f32> = it.filter_map(|t| t.parse().ok()).collect();
            match key.as_str() {
                "LUT_3D_SIZE" => size3 = nums.first().copied().unwrap_or(0.0) as usize,
                "LUT_1D_SIZE" => size1 = nums.first().copied().unwrap_or(0.0) as usize,
                "DOMAIN_MIN" if nums.len() == 3 => dmin = [nums[0], nums[1], nums[2]],
                "DOMAIN_MAX" if nums.len() == 3 => dmax = [nums[0], nums[1], nums[2]],
                _ => {}
            }
            continue;
        }
        let mut it = line.split_whitespace().map(|t| t.parse::<f32>());
        match (it.next(), it.next(), it.next()) {
            (Some(Ok(r)), Some(Ok(g)), Some(Ok(b))) => data.push([r, g, b]),
            _ => return Err(format!("línea inválida: {line}")),
        }
    }
    if size3 >= 2 {
        if data.len() != size3 * size3 * size3 {
            return Err(format!("se esperaban {} valores y hay {}", size3 * size3 * size3, data.len()));
        }
        return Ok(CubeLut::ThreeD { lut: Lut3D { size: size3, data }, domain_min: dmin, domain_max: dmax });
    }
    if size1 >= 2 {
        if data.len() != size1 {
            return Err(format!("se esperaban {size1} valores y hay {}", data.len()));
        }
        return Ok(CubeLut::OneD { table: data, domain_min: dmin, domain_max: dmax });
    }
    Err("no se encontró LUT_3D_SIZE ni LUT_1D_SIZE".into())
}
