#[cfg(target_os = "android")]
use tauri::{plugin::PluginHandle, Manager, State, Wry};

#[cfg(target_os = "android")]
#[tauri::command]
async fn take_markdown(plugin: State<'_, PluginHandle<Wry>>) -> Result<Vec<String>, String> {
    plugin
        .run_mobile_plugin_async("takeDocument", ())
        .await
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "android")]
#[tauri::mobile_entry_point]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri::plugin::Builder::<Wry>::new("markdown")
                .setup(|app, api| {
                    let handle = api.register_android_plugin(
                        "ir.markdownreader.openwith",
                        "MarkdownPlugin",
                    )?;
                    app.manage(handle);
                    Ok(())
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![take_markdown])
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .run(tauri::generate_context!())
        .expect("error while running Shahsavar");
}
