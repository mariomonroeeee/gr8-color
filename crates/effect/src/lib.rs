//! Efecto "GR8 Color" para Premiere Pro (y After Effects).
//!
//! Todos los controles son números simples para que el panel GR8 Color los
//! pueda leer y escribir. Cada vez que cambian, el proceso de color completo se
//! hornea en un LUT 3D y el render solo hace una búsqueda por pixel.

use std::sync::Arc;

use after_effects as ae;
use gr8_color_core::{bake, Lut3D, ParamKind, ParamTable, Settings, BAKE_SIZE};

mod luts;

#[derive(Eq, PartialEq, Hash, Clone, Copy, Debug)]
struct Pid(u16);

#[derive(Default)]
struct Cache {
    baked: std::collections::HashMap<u64, Arc<Lut3D>>,
    luts: luts::LutStore,
}

#[derive(Default)]
struct Plugin {
    cache: ::parking_lot::Mutex<Cache>,
}

ae::define_effect!(Plugin, (), Pid);

#[repr(C)]
#[derive(Clone, Copy)]
struct Bgra8 {
    b: u8,
    g: u8,
    r: u8,
    a: u8,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct Bgra32 {
    b: f32,
    g: f32,
    r: f32,
    a: f32,
}

impl Plugin {
    fn read_settings(params: &mut ae::Parameters<Pid>) -> Result<Settings, ae::Error> {
        let mut values = std::collections::HashMap::new();
        for spec in ParamTable::get().all() {
            let v = match spec.kind {
                ParamKind::Slider => params.get(Pid(spec.id))?.as_float_slider()?.value(),
                ParamKind::Checkbox => {
                    if params.get(Pid(spec.id))?.as_checkbox()?.value() {
                        1.0
                    } else {
                        0.0
                    }
                }
            };
            values.insert(spec.key.clone(), v);
        }
        Ok(Settings::from_map(&values))
    }

    /// LUT horneado para estos ajustes (o None si la imagen no cambia).
    fn baked(&self, s: &Settings) -> Option<Arc<Lut3D>> {
        if s.strength <= 0.0 {
            return None;
        }
        let mut cache = self.cache.lock();
        let (cam, cam_stamp) = cache.luts.get(s.cam_lut);
        let (cre, cre_stamp) = cache.luts.get(s.cre_lut);
        let identity = cam.is_none() && cre.is_none() && *s == Settings { strength: s.strength, cam_lut: s.cam_lut, cre_lut: s.cre_lut, ..Settings::default() };
        if identity {
            return None;
        }
        let key = s.fingerprint() ^ cam_stamp.rotate_left(17) ^ cre_stamp.rotate_left(31);
        if let Some(l) = cache.baked.get(&key) {
            return Some(l.clone());
        }
        let lut = Arc::new(bake(s, cam, cre, BAKE_SIZE));
        if cache.baked.len() >= 16 {
            cache.baked.clear();
        }
        cache.baked.insert(key, lut.clone());
        Some(lut)
    }

    fn render_premiere(lut: Option<&Lut3D>, in_layer: &ae::Layer, out_layer: &mut ae::Layer) -> Result<(), ae::Error> {
        use rayon::prelude::*;

        let format = out_layer.pr_pixel_format()?;
        let bpp = match format {
            ae::pr::PixelFormat::Bgra4444_8u => std::mem::size_of::<Bgra8>(),
            ae::pr::PixelFormat::Bgra4444_32f => std::mem::size_of::<Bgra32>(),
            _ => return Err(ae::Error::BadCallbackParameter),
        };
        let width = out_layer.width().min(in_layer.width());
        let height = out_layer.height().min(in_layer.height());
        let in_stride = in_layer.buffer_stride();
        let out_stride = out_layer.buffer_stride();
        let src = in_layer.buffer();
        let dst = out_layer.buffer_mut();

        dst.par_chunks_mut(out_stride).take(height).enumerate().for_each(|(y, row)| {
            let src_row = &src[y * in_stride..y * in_stride + width * bpp];
            let dst_row = &mut row[..width * bpp];
            let Some(lut) = lut else {
                dst_row.copy_from_slice(src_row);
                return;
            };
            match format {
                ae::pr::PixelFormat::Bgra4444_8u => {
                    for x in 0..width {
                        let i = x * 4;
                        let rgb = [src_row[i + 2] as f32 / 255.0, src_row[i + 1] as f32 / 255.0, src_row[i] as f32 / 255.0];
                        let o = lut.sample(rgb);
                        dst_row[i] = (o[2] * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
                        dst_row[i + 1] = (o[1] * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
                        dst_row[i + 2] = (o[0] * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
                        dst_row[i + 3] = src_row[i + 3];
                    }
                }
                _ => {
                    for x in 0..width {
                        let i = x * 16;
                        let px = unsafe { std::ptr::read_unaligned(src_row.as_ptr().add(i) as *const Bgra32) };
                        let o = lut.sample([px.r, px.g, px.b]);
                        let out = Bgra32 { b: o[2], g: o[1], r: o[0], a: px.a };
                        unsafe { std::ptr::write_unaligned(dst_row.as_mut_ptr().add(i) as *mut Bgra32, out) };
                    }
                }
            }
        });
        Ok(())
    }

    fn render_ae(lut: Option<&Lut3D>, in_data: &ae::InData, in_layer: &ae::Layer, out_layer: &mut ae::Layer) -> Result<(), ae::Error> {
        let Some(lut) = lut else {
            return out_layer.copy_from(in_layer, None, None);
        };
        let extent = in_data.extent_hint();
        in_layer.iterate_with(out_layer, 0, extent.height(), Some(extent), |_x, _y, pixel, out_pixel| {
            match (pixel, out_pixel) {
                (ae::GenericPixel::Pixel8(p), ae::GenericPixelMut::Pixel8(o)) => {
                    let c = lut.sample([p.red as f32 / 255.0, p.green as f32 / 255.0, p.blue as f32 / 255.0]);
                    o.alpha = p.alpha;
                    o.red = (c[0] * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
                    o.green = (c[1] * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
                    o.blue = (c[2] * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
                }
                (ae::GenericPixel::Pixel16(p), ae::GenericPixelMut::Pixel16(o)) => {
                    const M: f32 = 32768.0;
                    let c = lut.sample([p.red as f32 / M, p.green as f32 / M, p.blue as f32 / M]);
                    o.alpha = p.alpha;
                    o.red = (c[0] * M + 0.5).clamp(0.0, M) as u16;
                    o.green = (c[1] * M + 0.5).clamp(0.0, M) as u16;
                    o.blue = (c[2] * M + 0.5).clamp(0.0, M) as u16;
                }
                _ => return Err(ae::Error::BadCallbackParameter),
            }
            Ok(())
        })
    }
}

impl AdobePluginGlobal for Plugin {
    fn params_setup(&self, params: &mut ae::Parameters<Pid>, _: ae::InData, _: ae::OutData) -> Result<(), ae::Error> {
        for group in &ParamTable::get().groups {
            params.add_group(Pid(group.start_id), Pid(group.end_id), &group.name, group.collapsed, |params| {
                for spec in &group.params {
                    match spec.kind {
                        ParamKind::Slider => params.add(
                            Pid(spec.id),
                            &spec.name,
                            ae::FloatSliderDef::setup(|f| {
                                f.set_valid_min(spec.min as f32);
                                f.set_valid_max(spec.max as f32);
                                f.set_slider_min(spec.min as f32);
                                f.set_slider_max(spec.max as f32);
                                f.set_default(spec.default);
                                f.set_value(spec.default);
                                f.set_precision(spec.precision);
                            }),
                        )?,
                        ParamKind::Checkbox => params.add(
                            Pid(spec.id),
                            &spec.name,
                            ae::CheckBoxDef::setup(|c| {
                                c.set_default(spec.default > 0.5);
                                c.set_value(spec.default > 0.5);
                                c.set_label("Activado");
                            }),
                        )?,
                    }
                }
                Ok(())
            })?;
        }
        Ok(())
    }

    fn handle_command(&self, cmd: ae::Command, in_data: ae::InData, mut out_data: ae::OutData, params: &mut ae::Parameters<Pid>) -> Result<(), ae::Error> {
        match cmd {
            ae::Command::About => {
                out_data.set_return_msg("GR8 Color v1.0\rCorrección de color estilo Colorista para GR8.\rSe controla desde el panel GR8 Color.");
            }
            ae::Command::GlobalSetup => {
                if in_data.is_premiere() {
                    let suite = ae::pf::suites::PixelFormat::new()?;
                    suite.clear_supported_pixel_formats(in_data.effect_ref())?;
                    suite.add_supported_pixel_format(in_data.effect_ref(), ae::pr::PixelFormat::Bgra4444_32f)?;
                    suite.add_supported_pixel_format(in_data.effect_ref(), ae::pr::PixelFormat::Bgra4444_8u)?;
                }
            }
            ae::Command::Render { in_layer, mut out_layer } => {
                let settings = Self::read_settings(params)?;
                let lut = self.baked(&settings);
                if in_data.is_premiere() {
                    Self::render_premiere(lut.as_deref(), &in_layer, &mut out_layer)?;
                } else {
                    Self::render_ae(lut.as_deref(), &in_data, &in_layer, &mut out_layer)?;
                }
            }
            _ => {}
        }
        Ok(())
    }
}
