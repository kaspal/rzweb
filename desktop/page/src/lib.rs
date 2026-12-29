//! `scripts/pack-page.mjs` writes both files.

pub static PACK: &[u8] = include_bytes!("../../.build/page.pack");
pub static INDEX: &str = include_str!("../../.build/page.index");
