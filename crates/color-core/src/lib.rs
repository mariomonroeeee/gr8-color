//! Motor de color de GR8 Color.
//!
//! Todo el proceso de color es independiente por pixel, así que se "hornea" en un
//! LUT 3D cada vez que cambian los ajustes. En el render solo se hace una búsqueda
//! trilineal por pixel, que es muy rápida.

pub mod cube;
pub mod curve;
pub mod lut3d;
pub mod params;
pub mod pipeline;
pub mod settings;

pub use cube::{parse_cube, CubeLut};
pub use lut3d::Lut3D;
pub use params::{ParamKind, ParamSpec, ParamTable};
pub use pipeline::{bake, Pipeline};
pub use settings::Settings;

/// Tamaño del LUT horneado (49³ ≈ 117 mil puntos).
pub const BAKE_SIZE: usize = 49;
