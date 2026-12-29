//! The files that a launch names.

use std::{
    ffi::OsString,
    path::{Path, PathBuf},
};

/// Each file gets a window of its own.
pub const MOST: usize = 5;

#[derive(Debug, Default, PartialEq)]
pub struct Launch {
    pub files: Vec<PathBuf>,
    /// What to tell the user about the rest.
    pub problems: Vec<String>,
}

impl Launch {
    /// Reads the arguments after the program's own name. All of them are files, as the app has no options.
    pub fn read(arguments: impl IntoIterator<Item = OsString>, folder: &Path) -> Self {
        let mut launch = Self::default();
        let mut left = 0;
        for argument in arguments.into_iter().filter(|text| !text.is_empty()) {
            let path = folder.join(&argument);
            // WebView2 takes no path with dots or a leading \\?\.
            let path = std::path::absolute(&path).unwrap_or(path);
            match problem(&path) {
                Some(problem) => launch
                    .problems
                    .push(format!("{} {problem}", path.display())),
                None if launch.files.len() == MOST => left += 1,
                None => launch.files.push(path),
            }
        }
        if left > 0 {
            launch.problems.push(format!(
                "Up to {MOST} files open at once. {left} more were left out."
            ));
        }
        launch
    }
}

fn problem(path: &Path) -> Option<String> {
    match std::fs::metadata(path) {
        Ok(found) if found.is_dir() => Some("is a folder. Open the files in it one by one.".into()),
        Ok(_) => std::fs::File::open(path)
            .err()
            .map(|error| format!("could not be read. {error}")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Some("was not found.".into()),
        Err(error) => Some(format!("could not be read. {error}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("rzweb-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    fn read(names: &[&str], folder: &Path) -> Launch {
        Launch::read(names.iter().map(OsString::from), folder)
    }

    #[test]
    fn relative_names_belong_to_the_folder_of_the_launch() {
        let folder = folder("relative");
        let name = "größe 名前 a.bin";
        std::fs::write(folder.join(name), "x").unwrap();
        let whole = folder.join(name);
        for given in [name, whole.to_str().unwrap(), &format!("./{name}")] {
            let launch = read(&[given], &folder);
            assert_eq!(launch.files, std::slice::from_ref(&whole), "{given}");
            assert!(launch.problems.is_empty());
        }
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn missing_files_and_folders_are_named() {
        let folder = folder("missing");
        std::fs::create_dir_all(folder.join("inner")).unwrap();
        let launch = read(&["gone.bin", "inner", ""], &folder);
        assert!(launch.files.is_empty());
        assert_eq!(launch.problems.len(), 2);
        assert!(launch.problems[0].contains("gone.bin was not found"));
        assert!(launch.problems[1].contains("inner is a folder"));
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn only_so_many_files_open() {
        let folder = folder("many");
        let names: Vec<_> = (0..7).map(|i| format!("{i}.bin")).collect();
        for name in &names {
            std::fs::write(folder.join(name), "x").unwrap();
        }
        let launch = Launch::read(names.iter().map(OsString::from), &folder);
        assert_eq!(launch.files.len(), MOST);
        assert!(launch.problems[0].contains("2 more"));
        std::fs::remove_dir_all(folder).unwrap();
    }
}
