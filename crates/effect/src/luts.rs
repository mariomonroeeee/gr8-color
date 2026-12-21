//! Índice de LUTs compartido con el panel.
//!
//! Los efectos de Adobe no pueden guardar rutas de archivo en parámetros que el
//! panel pueda escribir, así que el panel asigna un número a cada .cube y guarda
//! la relación número → ruta en un JSON:
//!   macOS:   ~/Library/Application Support/GR8Color/luts.json
//!   Windows: %APPDATA%\GR8Color\luts.json
//! Formato: {"version":1,"luts":{"12":"/ruta/a/Kodak 2383.cube"}}

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::SystemTime;

use gr8_color_core::{parse_cube, CubeLut};

pub fn index_path() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        std::env::var_os("APPDATA").map(|p| PathBuf::from(p).join("GR8Color").join("luts.json"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var_os("HOME")
            .map(|h| PathBuf::from(h).join("Library").join("Application Support").join("GR8Color").join("luts.json"))
    }
}

fn mtime(p: &PathBuf) -> Option<SystemTime> {
    std::fs::metadata(p).and_then(|m| m.modified()).ok()
}

#[derive(Default)]
pub struct LutStore {
    index_mtime: Option<SystemTime>,
    index: HashMap<u32, PathBuf>,
    loaded: HashMap<u32, (PathBuf, Option<SystemTime>, Option<Arc<CubeLut>>)>,
}

impl LutStore {
    fn refresh_index(&mut self) {
        let Some(path) = index_path() else { return };
        let m = mtime(&path);
        if m.is_some() && m == self.index_mtime {
            return;
        }
        self.index_mtime = m;
        self.index.clear();
        let Ok(text) = std::fs::read_to_string(&path) else { return };
        let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) else { return };
        if let Some(map) = json.get("luts").and_then(|v| v.as_object()) {
            for (k, v) in map {
                if let (Ok(id), Some(p)) = (k.parse::<u32>(), v.as_str()) {
                    self.index.insert(id, PathBuf::from(p));
                }
            }
        }
    }

    /// Devuelve el LUT del número indicado, y una marca que cambia si el
    /// archivo cambia (para invalidar la caché del horneado).
    pub fn get(&mut self, id: u32) -> (Option<Arc<CubeLut>>, u64) {
        if id == 0 {
            return (None, 0);
        }
        self.refresh_index();
        let Some(path) = self.index.get(&id).cloned() else { return (None, 0) };
        let m = mtime(&path);
        let stamp = m
            .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
            ^ (id as u64) << 48;
        if let Some((p, lm, lut)) = self.loaded.get(&id) {
            if *p == path && *lm == m {
                return (lut.clone(), stamp);
            }
        }
        let lut = std::fs::read_to_string(&path)
            .ok()
            .and_then(|t| parse_cube(&t).map_err(|e| log::warn!("LUT {id} inválido: {e}")).ok())
            .map(Arc::new);
        self.loaded.insert(id, (path, m, lut.clone()));
        (lut, stamp)
    }
}
