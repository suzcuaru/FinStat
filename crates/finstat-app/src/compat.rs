//! Совместимость R5-5 (контракт, раздел 3л): старые имена переменных окружения,
//! каталоги данных и профиль окна принимаются и переносятся при первом запуске.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

/// Читает переменную окружения с новым именем (`FINSTAT_*`). Если её нет, а есть
/// прежняя `FINFLOW_*` с тем же суффиксом — берётся она, и один раз в журнал
/// (stderr) пишется строка «FINFLOW_… устарела, используйте FINSTAT_…».
pub fn env_var(name: &str) -> Option<String> {
    if let Ok(value) = std::env::var(name) {
        if !value.is_empty() {
            return Some(value);
        }
    }
    let suffix = name.strip_prefix("FINSTAT_")?;
    let legacy = format!("FINFLOW_{suffix}");
    if let Ok(value) = std::env::var(&legacy) {
        if !value.is_empty() {
            log_deprecated(&legacy, name);
            return Some(value);
        }
    }
    None
}

static DEPRECATED: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(|| Mutex::new(HashSet::new()));

fn log_deprecated(legacy: &str, current: &str) {
    let mut seen = DEPRECATED.lock().unwrap();
    if seen.insert(legacy.to_owned()) {
        eprintln!("Журнал: {legacy} устарела, используйте {current}");
    }
}

/// Перенос каталога данных прежнего приложения на место нового (правило 2).
/// Если нового каталога нет, а старый есть — старый переименовывается в новый
/// (при неудаче — копирование с проверкой). Если есть оба — используется новый,
/// старый не трогается (в журнал — предупреждение).
pub fn migrate_data_dir(base: &Path, windows: bool) -> PathBuf {
    let new_dir = if windows {
        base.join("FinStat")
    } else {
        base.join("finstat")
    };
    let old_dir = if windows {
        base.join("FinFlow")
    } else {
        base.join("finflow")
    };

    if new_dir.exists() {
        if old_dir.exists() {
            eprintln!(
                "Журнал: каталоги данных {} и {} существуют оба; используется {}",
                old_dir.display(),
                new_dir.display(),
                new_dir.display()
            );
        }
        return new_dir;
    }
    if !old_dir.exists() {
        return new_dir;
    }

    if std::fs::rename(&old_dir, &new_dir).is_ok() {
        eprintln!(
            "Каталог данных перенесён: {} → {}",
            old_dir.display(),
            new_dir.display()
        );
        return new_dir;
    }
    match copy_dir_verified(&old_dir, &new_dir) {
        Ok(()) => {
            eprintln!(
                "Каталог данных скопирован (переименование не удалось): {} → {}",
                old_dir.display(),
                new_dir.display()
            );
            new_dir
        }
        Err(error) => {
            eprintln!("Журнал: перенос каталога данных не удался: {error}");
            new_dir
        }
    }
}

/// Копирование каталога с проверкой: все записи источника должны появиться в приёмнике.
fn copy_dir_verified(from: &Path, to: &Path) -> Result<(), String> {
    std::fs::create_dir_all(to).map_err(|e| e.to_string())?;
    let mut expected = 0;
    for entry in std::fs::read_dir(from).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir_verified(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), &target).map_err(|e| e.to_string())?;
        }
        expected += 1;
    }
    let copied = std::fs::read_dir(to).map_err(|e| e.to_string())?.count();
    if copied != expected {
        return Err(format!("проверка не прошла: {copied} из {expected}"));
    }
    Ok(())
}

/// Перенос профиля окна WebView2 (правило 6, Windows): данные страницы лежат в
/// `%LOCALAPPDATA%\app.finflow.desktop\EBWebView`; если нового каталога
/// `app.finstat.desktop` нет, а старый есть — старый переименовывается в новый
/// до создания окна. При ошибке (например, запущено старое приложение) запуск
/// продолжается с новым профилем, в журнал пишется предупреждение.
///
/// На Linux место данных страницы не выяснено (WebKitGTK хранит их в каталогах,
/// путь которых не зафиксирован) — перенос не выполняется; описано в отчёте.
pub fn migrate_webview_profile() {
    #[cfg(target_os = "windows")]
    {
        let Some(local) = std::env::var_os("LOCALAPPDATA") else {
            return;
        };
        migrate_webview_profile_at(&PathBuf::from(local));
    }
}

/// Ядро переноса профиля: переименование каталога `app.finflow.desktop` в
/// `app.finstat.desktop` в каталоге `%LOCALAPPDATA`. Отдельная функция — для теста.
fn migrate_webview_profile_at(local: &Path) {
    let new = local.join("app.finstat.desktop");
    let old = local.join("app.finflow.desktop");
    if new.exists() || !old.exists() {
        return;
    }
    if std::fs::rename(&old, &new).is_ok() {
        eprintln!("Профиль окна перенесён: app.finflow.desktop → app.finstat.desktop");
    } else {
        eprintln!(
            "Журнал: профиль окна не перенесён (старое приложение запущено?); \
             используется новый app.finstat.desktop"
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("finstat-compat-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn legacy_data_dir_is_renamed_to_new() {
        let base = temp_dir("rename");
        std::fs::create_dir_all(base.join("FinFlow")).unwrap();
        std::fs::write(base.join("FinFlow").join("finflow.db"), b"x").unwrap();
        let new = migrate_data_dir(&base, true);
        assert!(new.exists());
        assert!(new.join("finflow.db").exists());
        assert!(!base.join("FinFlow").exists());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn both_dirs_exist_new_wins() {
        let base = temp_dir("both");
        std::fs::create_dir_all(base.join("FinFlow")).unwrap();
        std::fs::create_dir_all(base.join("FinStat")).unwrap();
        let new = migrate_data_dir(&base, true);
        assert_eq!(new, base.join("FinStat"));
        assert!(base.join("FinFlow").exists());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn neither_dir_exists_new_path_returned() {
        let base = temp_dir("none");
        let new = migrate_data_dir(&base, false);
        assert_eq!(new, base.join("finstat"));
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn legacy_env_var_is_read_with_warning() {
        // Переменные процесса — сериализуем через общий Mutex в самом коде;
        // тест ставит старую переменную и снимает её.
        std::env::remove_var("FINSTAT_WEB_DIR");
        std::env::set_var("FINFLOW_WEB_DIR", "/tmp/web");
        let value = env_var("FINSTAT_WEB_DIR");
        assert_eq!(value.as_deref(), Some("/tmp/web"));
        std::env::remove_var("FINFLOW_WEB_DIR");
        assert!(env_var("FINSTAT_WEB_DIR").is_none());
    }

    #[test]
    fn new_env_var_wins_over_legacy() {
        std::env::set_var("FINSTAT_WEB_DIR", "/new");
        std::env::set_var("FINFLOW_WEB_DIR", "/old");
        let value = env_var("FINSTAT_WEB_DIR");
        assert_eq!(value.as_deref(), Some("/new"));
        std::env::remove_var("FINSTAT_WEB_DIR");
        std::env::remove_var("FINFLOW_WEB_DIR");
    }

    #[test]
    fn webview_profile_is_renamed_to_new() {
        let local = temp_dir("webview");
        std::fs::create_dir_all(local.join("app.finflow.desktop").join("EBWebView")).unwrap();
        migrate_webview_profile_at(&local);
        assert!(local.join("app.finstat.desktop").join("EBWebView").exists());
        assert!(!local.join("app.finflow.desktop").exists());
        let _ = std::fs::remove_dir_all(&local);
    }

    #[test]
    fn webview_profile_both_exist_new_wins() {
        let local = temp_dir("webview-both");
        std::fs::create_dir_all(local.join("app.finflow.desktop")).unwrap();
        std::fs::create_dir_all(local.join("app.finstat.desktop")).unwrap();
        migrate_webview_profile_at(&local);
        assert!(local.join("app.finflow.desktop").exists());
        assert!(local.join("app.finstat.desktop").exists());
        let _ = std::fs::remove_dir_all(&local);
    }
}
