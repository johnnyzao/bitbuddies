// Test shim only. Make the same local executable contract work on Windows and Unix.
fn main() {
    let node = std::env::var_os("FIXTURE_NODE").expect("synthetic engine needs Node");
    let script = std::env::var_os("FIXTURE_ENGINE").expect("synthetic engine script");
    let status = std::process::Command::new(node)
        .arg(script)
        .args(std::env::args_os().skip(1))
        .status()
        .expect("could not start synthetic engine");
    std::process::exit(status.code().unwrap_or(1));
}
