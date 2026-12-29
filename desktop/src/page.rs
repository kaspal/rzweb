//! The page inside the program. `scripts/pack-page.mjs` writes the pack and its index.
//!
//! Tauri can embed a folder itself, but compresses it again, on one thread, for every build.

use std::{borrow::Cow, collections::HashMap};

use tauri::{
    Assets, Runtime,
    utils::assets::{AssetKey, AssetsIter, CspHash},
};

struct Entry {
    data: &'static [u8],
    size: usize,
    compressed: bool,
}

pub struct Page(HashMap<&'static str, Entry>);

impl Page {
    pub fn embedded() -> Self {
        Self::read(rzweb_page::PACK, rzweb_page::INDEX)
            .expect("the page inside the program is damaged")
    }

    /// Reads lines of offset, length, size, encoding and name.
    fn read(pack: &'static [u8], index: &'static str) -> Option<Self> {
        let entry = |line: &'static str| {
            let mut parts = line.splitn(5, ' ');
            let mut number = || parts.next()?.parse::<usize>().ok();
            let (offset, length, size) = (number()?, number()?, number()?);
            let compressed = parts.next()? == "br";
            let data = pack.get(offset..offset.checked_add(length)?)?;
            Some((
                parts.next()?,
                Entry {
                    data,
                    size,
                    compressed,
                },
            ))
        };
        index.lines().map(entry).collect::<Option<_>>().map(Self)
    }

    fn content(&self, name: &str) -> Option<Cow<'static, [u8]>> {
        let entry = self.0.get(name.trim_start_matches('/'))?;
        if !entry.compressed {
            return Some(Cow::Borrowed(entry.data));
        }
        let mut data = Vec::with_capacity(entry.size);
        brotli::BrotliDecompress(&mut &*entry.data, &mut data).ok()?;
        Some(Cow::Owned(data))
    }
}

impl<R: Runtime> Assets<R> for Page {
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        self.content(key.as_ref())
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        Box::new(self.0.keys().filter_map(|name| {
            let content = self.content(name)?;
            Some((Cow::Borrowed(*name), content))
        }))
    }

    // The page brings its own content policy, and Tauri's stays unset.
    fn csp_hashes(&self, _: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        Box::new(std::iter::empty())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_embedded_file_has_its_size() {
        let page = Page::embedded();
        assert!(page.0.len() > 400, "only {} files", page.0.len());
        for (name, entry) in &page.0 {
            assert_eq!(page.content(name).expect(name).len(), entry.size, "{name}");
        }
    }

    #[test]
    fn the_page_has_no_service_worker() {
        let page = Page::embedded();
        let index = String::from_utf8(page.content("/index.html").unwrap().into_owned()).unwrap();
        assert!(!index.contains("register-offline"));
        assert!(!index.contains("coi-serviceworker"));
        for name in ["offline.js", "register-offline.js", "share.js"] {
            assert!(page.content(name).is_none(), "{name}");
        }
    }

    #[test]
    fn a_damaged_index_is_refused() {
        assert!(Page::read(b"abc", "0 3 3 raw a.txt").is_some());
        assert!(Page::read(b"abc", "0 4 4 raw a.txt").is_none());
        assert!(Page::read(b"abc", "0 x 3 raw a.txt").is_none());
    }
}
