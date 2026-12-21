use std::collections::HashMap;
use std::sync::Arc;

use gr8_color_core::*;

fn settings(pairs: &[(&str, f64)]) -> Settings {
    let m: HashMap<String, f64> = pairs.iter().map(|(k, v)| (k.to_string(), *v)).collect();
    Settings::from_map(&m)
}

fn close(a: [f32; 3], b: [f32; 3], tol: f32) -> bool {
    (0..3).all(|i| (a[i] - b[i]).abs() <= tol)
}

#[test]
fn tabla_de_parametros_completa() {
    let t = ParamTable::get();
    assert_eq!(t.match_name, "GR8 Color");
    let n = t.all().count();
    assert_eq!(n, 69);
    let mut ids: Vec<u16> = t.all().map(|p| p.id).collect();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), n, "ids repetidos");
}

#[test]
fn valores_por_defecto_no_cambian_la_imagen() {
    let s = Settings::default();
    let p = Pipeline::new(&s, None, None);
    assert!(p.is_identity());
    for c in [[0.0, 0.0, 0.0], [0.2, 0.5, 0.8], [1.0, 1.0, 1.0], [0.9, 0.1, 0.3]] {
        assert!(close(p.eval(c), c, 1e-4), "{c:?} -> {:?}", p.eval(c));
    }
}

#[test]
fn exposicion_aclara() {
    let s = settings(&[("exposure", 50.0)]);
    let out = Pipeline::new(&s, None, None).eval([0.4, 0.4, 0.4]);
    assert!(out[0] > 0.5 && (out[0] - out[2]).abs() < 1e-4);
}

#[test]
fn rueda_de_altas_hacia_azul_enfria() {
    // Azul está a 240°: x = cos(240°), y = sin(240°).
    let s = settings(&[("hi_x", -50.0), ("hi_y", -86.6)]);
    let out = Pipeline::new(&s, None, None).eval([0.8, 0.8, 0.8]);
    assert!(out[2] > out[0] + 0.05, "{out:?}");
}

#[test]
fn temperatura_calienta() {
    let s = settings(&[("temperature", 60.0)]);
    let out = Pipeline::new(&s, None, None).eval([0.5, 0.5, 0.5]);
    assert!(out[0] > out[2]);
}

#[test]
fn saturacion_cero_es_gris() {
    let s = settings(&[("saturation", -100.0)]);
    let out = Pipeline::new(&s, None, None).eval([0.9, 0.2, 0.1]);
    assert!((out[0] - out[1]).abs() < 1e-4 && (out[1] - out[2]).abs() < 1e-4);
}

#[test]
fn curva_luma_en_s_sube_contraste() {
    let s = settings(&[("curve_l_25", 18.0), ("curve_l_75", 82.0)]);
    let p = Pipeline::new(&s, None, None);
    assert!(p.eval([0.25, 0.25, 0.25])[0] < 0.2);
    assert!(p.eval([0.75, 0.75, 0.75])[0] > 0.8);
    assert!((p.eval([0.5, 0.5, 0.5])[0] - 0.5).abs() < 1e-3);
}

#[test]
fn hsl_verdes_a_cero_desatura_verde_y_no_rojo() {
    let s = settings(&[("hsl_green_s", -100.0)]);
    let p = Pipeline::new(&s, None, None);
    let g = p.eval([0.2, 0.8, 0.2]);
    assert!((g[0] - g[1]).abs() < 0.05, "{g:?}");
    let r = p.eval([0.8, 0.1, 0.1]);
    assert!(close(r, [0.8, 0.1, 0.1], 1e-3), "{r:?}");
}

#[test]
fn fuerza_cero_devuelve_original() {
    let s = settings(&[("strength", 0.0), ("exposure", 80.0), ("saturation", 50.0)]);
    let p = Pipeline::new(&s, None, None);
    assert!(close(p.eval([0.3, 0.6, 0.1]), [0.3, 0.6, 0.1], 1e-5));
}

#[test]
fn horneado_coincide_con_el_proceso() {
    let s = settings(&[("contrast", 30.0), ("mid_x", 20.0), ("mid_y", 10.0), ("hsl_orange_h", -10.0), ("vibrance", 25.0)]);
    let p = Pipeline::new(&s, None, None);
    let lut = bake(&s, None, None, BAKE_SIZE);
    let mut worst = 0.0f32;
    for c in [[0.13, 0.57, 0.91], [0.5, 0.42, 0.3], [0.85, 0.6, 0.45], [0.05, 0.05, 0.1]] {
        let a = p.eval(c);
        let b = lut.sample(c);
        for i in 0..3 {
            worst = worst.max((a[i] - b[i]).abs());
        }
    }
    assert!(worst < 0.01, "error máximo {worst}");
}

#[test]
fn super_blancos_no_se_recortan() {
    let lut = Lut3D::identity(17);
    let out = lut.sample([1.5, 0.5, -0.2]);
    assert!(close(out, [1.5, 0.5, -0.2], 1e-5), "{out:?}");
}

#[test]
fn lector_cube_3d_y_mezcla() {
    // LUT que invierte la imagen.
    let mut text = String::from("TITLE \"invertir\"\nLUT_3D_SIZE 2\n");
    for b in 0..2 {
        for g in 0..2 {
            for r in 0..2 {
                text += &format!("{} {} {}\n", 1 - r, 1 - g, 1 - b);
            }
        }
    }
    let cube = Arc::new(parse_cube(&text).unwrap());
    let s = settings(&[("cre_lut", 1.0), ("cre_mix", 100.0)]);
    let out = Pipeline::new(&s, None, Some(cube.clone())).eval([0.2, 0.3, 0.9]);
    assert!(close(out, [0.8, 0.7, 0.1], 1e-4), "{out:?}");
    let s = settings(&[("cre_lut", 1.0), ("cre_mix", 50.0)]);
    let out = Pipeline::new(&s, None, Some(cube)).eval([0.2, 0.3, 0.9]);
    assert!(close(out, [0.5, 0.5, 0.5], 1e-4), "{out:?}");
}

#[test]
fn lector_cube_1d() {
    let text = "LUT_1D_SIZE 3\n0 0 0\n0.25 0.25 0.25\n1 1 1\n";
    let cube = parse_cube(text).unwrap();
    let out = cube.apply([0.5, 0.5, 0.5]);
    assert!(close(out, [0.25, 0.25, 0.25], 1e-5));
}

#[test]
fn cube_invalido_da_error() {
    assert!(parse_cube("LUT_3D_SIZE 2\n0 0 0\n").is_err());
}
