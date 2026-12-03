//! Десктоп FinFlow: окно Tauri и IPC-зеркало HTTP (`docs/04-api-contract.md`, раздел 5).
//! Логика запуска и команды — в библиотеке `finflow_desktop`, чтобы её можно было тестировать.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Err(error) = finflow_desktop::run() {
        eprintln!("Ошибка: {error}");
        std::process::exit(1);
    }
}
