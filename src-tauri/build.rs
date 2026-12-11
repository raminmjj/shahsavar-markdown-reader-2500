fn main() {
    let compiler = std::env::var_os("RUSTC").expect("Cargo must provide RUSTC");
    let output = std::process::Command::new(compiler)
        .arg("--version")
        .output()
        .expect("could not read Rust compiler version");
    assert!(output.status.success(), "rustc --version failed");
    let version = String::from_utf8(output.stdout).expect("rustc version is not UTF-8");
    println!("cargo:rerun-if-env-changed=RUSTC");
    println!("cargo:rustc-env=SHAHSAVAR_RUSTC_VERSION={}", version.trim());
    tauri_build::build();
}
