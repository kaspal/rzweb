//! Where the app keeps its data.

use std::path::{Path, PathBuf};

/// This file beside the program turns on portable mode.
const MARKER: &str = "portable.txt";
const PORTABLE_FOLDER: &str = "RzWebDesktop-data";

pub struct Data {
    pub folder: PathBuf,
    pub portable: bool,
}

/// The data of a program in `beside`, given the user's own data folder.
pub fn locate(beside: &Path, local: &Path, identifier: &str) -> Data {
    let portable = beside.join(MARKER).is_file();
    let folder = if portable {
        beside.join(PORTABLE_FOLDER)
    } else {
        local.join(identifier)
    };
    Data { folder, portable }
}

impl Data {
    /// Creates the folder and writes to it once. WebView2 would only fail later, without saying why.
    pub fn prepare(&self) -> std::io::Result<()> {
        std::fs::create_dir_all(&self.folder)?;
        let probe = self.folder.join(format!("write-{}", std::process::id()));
        std::fs::write(&probe, "")?;
        std::fs::remove_file(probe)
    }

    /// The name under which a second launch finds the first. Each data folder is an app of its own.
    pub fn instance(&self, identifier: &str) -> String {
        // FNV-1a, which stays the same in every build.
        let path = self.folder.to_string_lossy().to_lowercase();
        let hash = path.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
        });
        format!("{identifier}.{hash:016x}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_marker_beside_the_program_moves_the_data_there() {
        let beside = std::env::temp_dir().join(format!("rzweb-data-{}", std::process::id()));
        std::fs::create_dir_all(&beside).unwrap();
        let local = Path::new("C:/local");

        let usual = locate(&beside, local, "an.app");
        assert_eq!(usual.folder, local.join("an.app"));

        std::fs::write(beside.join(MARKER), "").unwrap();
        let portable = locate(&beside, local, "an.app");
        assert_eq!(portable.folder, beside.join(PORTABLE_FOLDER));
        assert_ne!(portable.instance("an.app"), usual.instance("an.app"));
        let same = locate(&beside.join("elsewhere"), Path::new("C:/LOCAL"), "an.app");
        assert_eq!(same.instance("an.app"), usual.instance("an.app"));
        portable.prepare().unwrap();
        assert_eq!(std::fs::read_dir(&portable.folder).unwrap().count(), 0);
        std::fs::remove_dir_all(&beside).unwrap();
    }

    #[test]
    fn a_folder_that_cannot_exist_is_an_error() {
        let file = std::env::temp_dir().join(format!("rzweb-file-{}", std::process::id()));
        std::fs::write(&file, "").unwrap();
        let data = Data {
            folder: file.join("inside"),
            portable: true,
        };
        assert!(data.prepare().is_err());
        std::fs::remove_file(file).unwrap();
    }
}
