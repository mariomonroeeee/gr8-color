//! Lista de parámetros compartida con el panel (panel/params.json).
//! El efecto y el panel leen el mismo archivo para que nombres, rangos y
//! valores por defecto nunca se desincronicen.

use serde::Deserialize;

pub const PARAMS_JSON: &str = include_str!("../../../panel/params.json");

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ParamKind {
    Slider,
    Checkbox,
}

#[derive(Debug, Clone, Deserialize)]
struct RawParam {
    id: u16,
    key: String,
    name: String,
    min: f64,
    max: f64,
    def: f64,
    prec: i16,
    #[serde(rename = "type", default)]
    kind: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawGroup {
    start: u16,
    end: u16,
    name: String,
    collapsed: bool,
    params: Vec<RawParam>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawTable {
    #[serde(rename = "matchName")]
    match_name: String,
    groups: Vec<RawGroup>,
}

#[derive(Debug, Clone)]
pub struct ParamSpec {
    pub id: u16,
    pub key: String,
    pub name: String,
    pub min: f64,
    pub max: f64,
    pub default: f64,
    pub precision: i16,
    pub kind: ParamKind,
}

#[derive(Debug, Clone)]
pub struct GroupSpec {
    pub start_id: u16,
    pub end_id: u16,
    pub name: String,
    pub collapsed: bool,
    pub params: Vec<ParamSpec>,
}

#[derive(Debug, Clone)]
pub struct ParamTable {
    pub match_name: String,
    pub groups: Vec<GroupSpec>,
}

impl ParamTable {
    /// Tabla cargada una sola vez.
    pub fn get() -> &'static ParamTable {
        static T: std::sync::OnceLock<ParamTable> = std::sync::OnceLock::new();
        T.get_or_init(ParamTable::load)
    }

    pub fn load() -> Self {
        let raw: RawTable = serde_json::from_str(PARAMS_JSON).expect("panel/params.json inválido");
        ParamTable {
            match_name: raw.match_name,
            groups: raw
                .groups
                .into_iter()
                .map(|g| GroupSpec {
                    start_id: g.start,
                    end_id: g.end,
                    name: g.name,
                    collapsed: g.collapsed,
                    params: g
                        .params
                        .into_iter()
                        .map(|p| ParamSpec {
                            id: p.id,
                            key: p.key,
                            name: p.name,
                            min: p.min,
                            max: p.max,
                            default: p.def,
                            precision: p.prec,
                            kind: match p.kind.as_deref() {
                                Some("checkbox") => ParamKind::Checkbox,
                                _ => ParamKind::Slider,
                            },
                        })
                        .collect(),
                })
                .collect(),
        }
    }

    pub fn all(&self) -> impl Iterator<Item = &ParamSpec> {
        self.groups.iter().flat_map(|g| g.params.iter())
    }
}
