use crate::{
    config::{Config, Provider},
    office::path_key,
};
use serde_json::Value;
use std::path::Path;

pub(super) enum Route {
    Primary,
    Child,
    ParentForChild,
}

pub(super) struct Destination<'a> {
    pub model: &'a Value,
    pub route: Route,
}

pub(super) fn select<'a>(
    agents: &'a Value,
    config: &Config,
    input: &Value,
    provider: Provider,
    session: &str,
) -> Option<Destination<'a>> {
    let child = input["agent_id"]
        .as_str()
        .filter(|id| !id.is_empty() && (provider != Provider::Codex || *id != session));
    let claude_child = child
        .filter(|_| provider == Provider::Claude)
        .map(|child| format!("{session}:{child}"));
    let account = if provider == Provider::Codex {
        codex_account(config, &input["codexHome"])
    } else {
        None
    }
    .or_else(|| input["account"].as_str());

    agents
        .as_array()?
        .iter()
        .filter_map(|model| {
            let id = model["id"].as_str()?;
            if id.starts_with("demo:")
                || model["provider"] != provider.name()
                || matches!(model["status"].as_str(), Some("offline" | "done"))
            {
                return None;
            }
            let thread = model["sessionId"].as_str()?;
            let own_child = match provider {
                Provider::Codex => child == Some(thread),
                Provider::Claude => claude_child.as_deref() == Some(id) && thread == session,
                Provider::Antigravity => false,
            };
            let route = if own_child {
                Route::Child
            } else if thread != session || (provider == Provider::Claude && model["kind"] != "main")
            {
                return None;
            } else if child.is_some() {
                Route::ParentForChild
            } else {
                Route::Primary
            };
            let rank = (
                u8::from(!own_child),
                account.is_some_and(|account| model["account"] != account),
            );
            Some((rank, Destination { model, route }))
        })
        .min_by_key(|(rank, _)| *rank)
        .map(|(_, destination)| destination)
}

fn codex_account<'a>(config: &'a Config, home: &Value) -> Option<&'a str> {
    let home = home.as_str().filter(|path| path.len() <= 4_096)?;
    let path = Path::new(home);
    let canonical = path
        .is_absolute()
        .then(|| path.canonicalize().ok())
        .flatten();
    let host_key = path_key(home);
    config
        .profiles
        .iter()
        .find(|profile| {
            profile.provider == Provider::Codex
                && (canonical.as_ref() == Some(&profile.path)
                    || path_key(&profile.host_path()) == host_key)
        })
        .map(|profile| profile.id.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::Fixture;
    use serde_json::json;

    #[test]
    fn permission_destination_prefers_the_codex_child_thread_and_resolves_profile_ties() {
        let fixture = Fixture::new();
        let agents = json!([
            {"id":"first","provider":"codex","account":"other","sessionId":"child","status":"working"},
            {"id":"preferred","provider":"codex","account":".codex-fixture","sessionId":"child","status":"working"},
            {"id":"parent","provider":"codex","account":".codex-fixture","sessionId":"root","status":"working"},
            {"id":"offline","provider":"codex","account":".codex-fixture","sessionId":"absent","status":"offline"},
            {"id":"unrelated","provider":"antigravity","sessionId":"alien","kind":"main","status":"working"}
        ]);
        let input = |child| json!({"agent_id":child,"account":"other","codexHome":fixture.config.profiles[0].path});
        let resolve = |hook: &Value, provider, session| {
            select(&agents, &fixture.config, hook, provider, session)
        };
        let child = resolve(&input("child"), Provider::Codex, "root").unwrap();
        assert_eq!(child.model["id"], "preferred");
        assert!(matches!(child.route, Route::Child));
        let fallback = resolve(&input("absent"), Provider::Codex, "root").unwrap();
        assert_eq!(fallback.model["id"], "parent");
        assert!(matches!(fallback.route, Route::ParentForChild));
        assert!(matches!(
            resolve(&input("root"), Provider::Codex, "root")
                .unwrap()
                .route,
            Route::Primary
        ));
        assert!(resolve(&json!({}), Provider::Claude, "alien").is_none());
    }
}
