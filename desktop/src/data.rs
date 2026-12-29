//! Where the app keeps its data.

use std::path::{Path, PathBuf};

/// This file beside the program turns on portable mode.
const MARKER: &str = "portable.txt";
const PORTABLE_FOLDER: &str = "RzWebDesktop-data";

/// The folder of a program in `program_folder`, given the user's own data folder.
pub fn folder(program_folder: &Path, local_data: &Path, identifier: &str) -> PathBuf {
    if program_folder.join(MARKER).is_file() {
        program_folder.join(PORTABLE_FOLDER)
    } else {
        local_data.join(identifier)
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
        assert_eq!(folder(&beside, local, "an.app"), local.join("an.app"));
        std::fs::write(beside.join(MARKER), "").unwrap();
        assert_eq!(
            folder(&beside, local, "an.app"),
            beside.join(PORTABLE_FOLDER)
        );
        std::fs::remove_dir_all(&beside).unwrap();
    }
}
