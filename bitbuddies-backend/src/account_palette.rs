use serde::Deserialize;
use std::sync::LazyLock;

#[derive(Deserialize)]
struct AccountPalette {
    office: [String; 5],
    lioz: String,
    slate: String,
    antigravity: String,
}

static PALETTE: LazyLock<AccountPalette> = LazyLock::new(|| {
    serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../shared/bitbuddies-account-palette.json"
    )))
    .expect("BitBuddies account palette")
});

pub fn account(configured: Option<&str>, slot: usize) -> &str {
    configured.unwrap_or_else(|| PALETTE.office[slot % PALETTE.office.len()].as_str())
}

pub fn demo_claude() -> &'static str { &PALETTE.lioz }
pub fn demo_codex() -> &'static str { &PALETTE.slate }
pub fn antigravity() -> &'static str { &PALETTE.antigravity }

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    #[test]
    fn cycles_the_default_colours_without_replacing_a_configured_accent() {
        let folded = (0..5).map(|slot| account(None, slot)).collect::<BTreeSet<_>>();
        assert_eq!(folded.len(), 5);
        assert!(folded.iter().all(|hex| hex.len() == 7 && hex.starts_with('#') && hex[1..].bytes().all(|n| n.is_ascii_hexdigit())));
        assert_eq!(account(None, 0), account(None, 5));
        assert_eq!(account(Some("#a37bc5"), 0), "#a37bc5");
        assert_eq!(account(Some("#a37bc5"), usize::MAX), "#a37bc5");
        assert_ne!(demo_claude(), demo_codex());
        assert_ne!(antigravity(), demo_codex());
    }
}
