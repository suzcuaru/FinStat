use std::path::Path;

fn main() {
    tauri_build::build();
    // Tauri вшивает значок и манифест только в bin (`cargo:rustc-link-arg-bins`).
    // Integration-тестам (tests/) манифест нужен тоже: tauri импортирует
    // TaskDialogIndirect из comctl32 v6, и без манифеста (зависимость
    // Common-Controls) тестовый exe даже не стартует — STATUS_ENTRYPOINT_NOT_FOUND.
    // Только Windows: на других платформах libresource.a не создаётся.
    let target = std::env::var("TARGET").unwrap_or_default();
    if target.contains("windows") {
        let resource =
            Path::new(&std::env::var("OUT_DIR").unwrap_or_default()).join("libresource.a");
        if resource.exists() {
            println!("cargo:rustc-link-arg-tests={}", resource.display());
        }
    }
}
