use std::path::Path;

fn main() {
    tauri_build::build();
    // Только windows-gnu: mingw вшивает в каждый exe свой default-manifest.o
    // (спека *endfile у gcc: %{!shared:%:if-exists(default-manifest.o%s)}),
    // а у Tauri свой манифест — зависимость Common-Controls v6 (её требует
    // импорт TaskDialogIndirect из comctl32). Два манифеста в .rsrc не
    // сливаются: ld пишет ".rsrc merge failure: multiple non-default
    // manifests", а какой манифест возьмёт загрузчик — дело случая
    // (STATUS_ENTRYPOINT_NOT_FOUND в R5-1a). Каталог из -B gcc ищет раньше
    // стандартных путей, поэтому пустой объект mingw-manifest/
    // default-manifest.o затеняет системный: в exe попадает только манифест
    // Tauri. Действие — только на линковку этого крейта, инструментарий
    // машины не трогается (решение R5-1b вместо переименования файла).
    let target = std::env::var("TARGET").unwrap_or_default();
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_default();
    if target.contains("windows") && target.contains("gnu") && !manifest_dir.is_empty() {
        let stub = Path::new(&manifest_dir)
            .join("mingw-manifest")
            .join("default-manifest.o");
        if let Some(dir) = stub.parent() {
            println!("cargo:rustc-link-arg-bins=-B{}", dir.display());
            println!("cargo:rustc-link-arg-tests=-B{}", dir.display());
        }
    }
    // Tauri вшивает значок и манифест только в bin (`cargo:rustc-link-arg-bins`).
    // Integration-тестам (tests/) манифест нужен тоже: tauri импортирует
    // TaskDialogIndirect из comctl32 v6, и без манифеста (зависимость
    // Common-Controls) тестовый exe даже не стартует — STATUS_ENTRYPOINT_NOT_FOUND.
    // Только Windows: на других платформах libresource.a не создаётся.
    if target.contains("windows") {
        let resource =
            Path::new(&std::env::var("OUT_DIR").unwrap_or_default()).join("libresource.a");
        if resource.exists() {
            println!("cargo:rustc-link-arg-tests={}", resource.display());
        }
    }
}
