fn main() {
    for file in ["../.build/page.pack", "../.build/page.index"] {
        println!("cargo:rerun-if-changed={file}");
        if !std::path::Path::new(file).exists() {
            panic!("The page is not built. Run: node desktop/scripts/build.mjs");
        }
    }
}
