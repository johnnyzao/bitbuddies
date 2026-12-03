use crate::{
    office::{hash, str_at},
    sources::clean,
};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap, VecDeque};

const STEP: u64 = 15_000;
const AGENTS: [(&str, &str, &str, usize); 4] = [
    ("Clara", "/demo/studio", "claude", 0),
    ("Rafael", "/demo/catalog", "codex", 5),
    ("Sofia", "/demo/studio", "claude", 2),
    ("Mateus", "/demo/dashboard", "claude", 3),
];
const SUBAGENT_NAMES: [[&str; 2]; 4] = [
    ["Bia", "Hugo"],
    ["Alice", "George"],
    ["Lia", "Andrew"],
    ["Rita", "Vasco"],
];
const PHASES: [(&str, &str, &str, &str); 13] = [
    ("working", "run", "⚙️", "Running tests"),
    ("working", "edit", "📝", "Adjusting the project page"),
    ("waiting", "wait", "🔐", "Permission requested"),
    ("working", "delegate", "👥", "Delegating review and testing"),
    ("working", "think", "📥", "Reading the notes from each desk"),
    (
        "shell",
        "wait",
        "⏳",
        "Workspace checks are still running",
    ),
    (
        "working",
        "run",
        "✅",
        "Workspace checks returned a result",
    ),
    ("working", "run", "❌", "Command failed: check the build"),
    ("working", "read", "📖", "Reading the test report"),
    ("idle", "done", "✅", "Turn completed"),
    ("offline", "done", "🚪", "Session ended"),
    ("working", "prompt", "💬", "Review the project delivery"),
    ("working", "search", "🔎", "Searching project files"),
];
const GITHUB: [(usize, &str, &str, &str, &str); 6] = [
    (1, "pr_opened", "🎉", "Opened PR #42", "PR #42"),
    (3, "push", "🚀", "Pushed commits to main", "main"),
    (5, "ci_failed", "🚨", "CI failed: main", "main"),
    (7, "ci_passed", "✅", "CI passed: main", "main"),
    (9, "pr_merged", "🎉", "Merged PR #42", "PR #42"),
    (11, "release", "🎉", "Published version v1.0.3", "v1.0.3"),
];

fn phase(index: usize, tick: u64) -> usize {
    (tick as usize + AGENTS[index].3) % PHASES.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cycle_covers_shells_subagents_reopening_quotas_and_github_recovery() {
        let started_at = 10 * 3_600_000;
        let mut demo = Demo::new(started_at);
        let mut kinds = std::collections::HashSet::new();
        let mut calls = std::collections::HashSet::new();
        let mut sub_statuses = std::collections::HashSet::new();
        let mut session = String::new();
        let mut effects = crate::github::RoomEffects::default();
        for tick in 0..PHASES.len() as u64 {
            let at = started_at + tick * STEP;
            let mut agents = BTreeMap::new();
            let mut paths = BTreeMap::new();
            demo.project(at, true, &mut agents, &mut paths);
            let mut names = std::collections::HashSet::new();
            for agent in agents.values() {
                assert!(names.insert(str_at(agent, "name")));
                assert!(agent["tasks"].is_array());
                assert!(agent["recent"].is_array());
                if agent["kind"] == "sub" {
                    assert!(agents.contains_key(str_at(agent, "parentId")));
                    sub_statuses.insert(str_at(agent, "status").to_owned());
                }
                calls.extend(
                    agent["recent"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .filter_map(|item| item["tool"].as_str().map(str::to_owned)),
                );
                kinds.extend(
                    agent["recent"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .filter_map(|item| item["github"]["kind"].as_str().map(str::to_owned)),
                );
            }
            let main = &agents["demo:0"];
            let current_effects = effects.sample(agents.values(), at);
            let effect = current_effects.get(str_at(main, "roomId"));
            match tick {
                0 => {
                    session = str_at(main, "sessionId").to_owned();
                    assert_eq!(main["shells"][0]["background"], false);
                }
                5 => assert_eq!(effect.unwrap()["kind"], "alarm"),
                7 => assert_eq!(effect.unwrap()["text"], "CI recovered. Lights back on."),
                8 => assert_eq!(demo.accounts(at)[1]["usage"]["noQuota"], true),
                9 => assert_eq!(demo.accounts(at)[1]["usageStatus"], "stale"),
                10 => assert_eq!(main["canMessage"], false),
                11 => assert_ne!(main["sessionId"], session),
                _ => {}
            }
        }
        assert_eq!(kinds.len(), GITHUB.len());
        assert!(calls.contains("ShellWait") && calls.contains("ShellDone"));
        assert_eq!(
            sub_statuses,
            [
                "working".to_owned(),
                "done".to_owned(),
                "offline".to_owned()
            ]
            .into()
        );
    }
}

pub struct Demo {
    started_at: u64,
    completed: HashMap<String, u64>,
    inbox: HashMap<String, VecDeque<Value>>,
}

impl Demo {
    pub fn new(started_at: u64) -> Self {
        Self {
            started_at,
            completed: HashMap::new(),
            inbox: HashMap::new(),
        }
    }

    fn tick(&self, at: u64) -> u64 {
        at.saturating_sub(self.started_at) / STEP
    }

    fn since(&self, tick: u64) -> u64 {
        self.started_at + tick * STEP
    }

    fn session(&self, id: &str, index: usize, tick: u64) -> String {
        let generation = (tick as usize + AGENTS[index].3 + 2) / PHASES.len();
        format!("{id}:{}:{generation}", self.started_at)
    }

    pub fn accounts(&self, at: u64) -> [Value; 2] {
        let tick = self.tick(at);
        let no_quota = (tick as usize % PHASES.len()) == 8;
        let stale = (tick as usize % PHASES.len()) == 9;
        let codex_usage = if no_quota {
            json!({"source":"codex","fetchedAt":self.since(tick),"noQuota":true})
        } else {
            json!({"source":"codex","fetchedAt":if stale {at.saturating_sub(31*60_000)} else {self.since(tick)},
                "fiveHour":{"utilization":29+tick%35,"resetsAt":self.since(tick)+3_600_000},
                "sevenDay":{"utilization":42+tick%28,"resetsAt":self.since(tick)+86_400_000}})
        };
        let sessions = |provider| {
            AGENTS
                .iter()
                .enumerate()
                .filter(|(index, agent)| agent.2 == provider && phase(*index, tick) != 10)
                .count()
        };
        [
            json!({"id":"demo:claude","provider":"claude","short":"C","name":"Claude Code",
                "plan":"Pro","configDir":"(demo)","color":crate::account_palette::demo_claude(),"sessions":sessions("claude"),
                "usageStatus":"ok","usage":{"source":"statusline","via":"tap","fetchedAt":self.since(tick),
                "fiveHour":{"utilization":31+tick%25,"resetsAt":self.since(tick)+5*3_600_000},
                "sevenDay":{"utilization":57+tick%33,"resetsAt":self.since(tick)+7*86_400_000}}}),
            json!({"id":"demo:codex","provider":"codex","short":"X","name":"Codex",
                "plan":"Team","configDir":"(demo)","color":crate::account_palette::demo_codex(),"sessions":sessions("codex"),
                "usageStatus":if stale {"stale"} else {"ok"},"usage":codex_usage}),
        ]
    }

    pub fn project(
        &mut self,
        at: u64,
        messages: bool,
        agents: &mut BTreeMap<String, Value>,
        paths: &mut BTreeMap<String, String>,
    ) {
        let tick = self.tick(at);
        self.completed.retain(|_, expires| at < *expires);
        for (index, (name, path, provider, _)) in AGENTS.into_iter().enumerate() {
            let id = format!("demo:{index}");
            let room = format!("demo:{path}");
            let account = format!("demo:{provider}");
            let current = phase(index, tick);
            let since = self.since(tick);
            let history = if index == 0 { 40 } else { 7 };
            let mut recent: Vec<_> = (tick.saturating_sub(history)..=tick)
                .map(|step| self.activity(&id, index, step))
                .collect();
            if index == 0 {
                recent
                    .extend((tick.saturating_sub(40)..=tick).filter_map(|step| self.github(step)));
                recent.sort_by_key(|item| item["at"].as_u64());
            }
            if recent.len() > 30 {
                recent.drain(..recent.len() - 30);
            }
            if let Some(messages) = self.inbox.get(&id) {
                let floor = self.since(tick.saturating_sub(5));
                for message in messages
                    .iter()
                    .filter(|row| row["at"].as_u64().unwrap_or(0) >= floor)
                {
                    recent.push(
                        json!({"id":message["id"],"at":message["at"],"kind":"prompt",
                        "text":"Message from the office","icon":"✉️","tool":"BitBuddiesMessage"}),
                    );
                }
                recent.sort_by_key(|item| item["at"].as_u64());
            }
            let (status, _, _, _) = PHASES[current];
            let shell = if current == 5 {
                Some(
                    json!({"id":format!("{id}:tests:{tick}"),"label":"Run the test suite",
                    "kind":"shell","background":true,"command":"npm test","startedAt":since}),
                )
            } else if current == 0 {
                Some(
                    json!({"id":format!("{id}:build:{tick}"),"label":"Check build",
                    "kind":"shell","background":false,"command":"npm run build","startedAt":since}),
                )
            } else {
                None
            };
            let mut agent = json!({
                "id":id,"sessionId":self.session(&id, index, tick),"kind":"main","roomId":room,"account":account,
                "provider":provider,"status":status,"role":"Main agent","name":name,
                "look":if index == 1 {"m"} else {"f"},"startedAt":self.started_at,
                "lastEventAt":recent.last().map(|item| &item["at"]),"statusSince":since,"seed":hash(&id),
                "title":"Demonstration project","canMessage":messages && status != "offline",
                "model":if provider == "codex" {"gpt-5.3-codex"} else {"claude-sonnet-5-5"},"gitBranch":"main",
                "stats":{"toolCalls":4+tick,"tokensIn":360+96*tick,"tokensOut":240+48*tick,"subagents":2*((tick+10)/13)},
                "activity":recent.last(),"recent":recent,
                "tasks":[{"id":"1","title":"Review the implementation","status":if current >= 4 && current <= 10 {"completed"} else {"in_progress"}},
                         {"id":"2","title":"Validate changes","status":if current == 9 || current == 10 {"completed"} else if (4..9).contains(&current) {"in_progress"} else {"pending"}}]
            });
            if let Some(shell) = shell {
                agent["shells"] = json!([shell]);
            }
            if status == "waiting" {
                let permission = self.permission(&id, provider, tick);
                if self.completed.contains_key(str_at(&permission, "id")) {
                    agent["status"] = json!("working");
                } else {
                    agent["waitingFor"] = json!(if permission["questions"].is_array() {
                        "answer a question"
                    } else {
                        "approve a permission"
                    });
                    agent["permission"] = permission;
                }
            }
            if (3..=5).contains(&current) {
                let delegated_at = tick.saturating_sub((current - 3) as u64);
                for (child, role) in ["Explore", "test-runner"].into_iter().enumerate() {
                    let name = SUBAGENT_NAMES[index][child];
                    let child_id = format!("{id}:sub:{delegated_at}:{child}");
                    let status = match current {
                        3 => "working",
                        4 => "done",
                        _ => "offline",
                    };
                    let activity = json!({"id":format!("{child_id}:{tick}"),"at":since,
                        "kind":if current == 3 {"read"} else {"done"},"icon":if current == 3 {"📖"} else {"✅"},
                        "text":if current == 3 {"Reviewing files"} else {"Review completed"}});
                    agents.insert(child_id.clone(), json!({"id":child_id,"sessionId":self.session(&id,index,tick),
                        "kind":"sub","parentId":id,"roomId":room,"account":account,"provider":provider,"name":name,
                        "look":if child == 0 {"f"} else {"m"},"role":role,"status":status,"statusSince":since,
                        "startedAt":self.since(delegated_at),"lastEventAt":since,"seed":hash(&child_id),
                        "activity":activity,"recent":[activity],"tasks":[],
                        "stats":{"toolCalls":2,"tokensIn":94,"tokensOut":28,"subagents":0}}));
                }
            }
            paths.insert(room, path.to_owned());
            agents.insert(id, agent);
        }
    }

    pub fn decide(&mut self, permission: &Value) {
        self.completed.insert(
            str_at(permission, "id").to_owned(),
            permission["expiresAt"].as_u64().unwrap_or_default(),
        );
    }

    pub fn deliver(
        &mut self,
        agent: &str,
        session: &str,
        message: &str,
        text: &str,
        at: u64,
    ) -> bool {
        let Some(index) = agent
            .strip_prefix("demo:")
            .and_then(|id| id.parse::<usize>().ok())
            .filter(|index| *index < AGENTS.len())
        else {
            return false;
        };
        let tick = self.tick(at);
        if session != self.session(agent, index, tick) || phase(index, tick) == 10 {
            return false;
        }
        let inbox = self.inbox.entry(agent.to_owned()).or_default();
        inbox.push_back(json!({"id":message,"kind":"user","at":at,"text":clean(text,12_000)}));
        if inbox.len() > 24 {
            inbox.pop_front();
        }
        true
    }

    pub fn terminal(&self, agent: &Value, at: u64) -> Vec<Value> {
        let id = str_at(agent, "id");
        let index = id
            .strip_prefix("demo:")
            .and_then(|id| id.split(':').next()?.parse::<usize>().ok())
            .filter(|index| *index < AGENTS.len())
            .unwrap_or(0);
        let last = self.tick(at);
        let first = last.saturating_sub(5);
        let mut entries = Vec::new();
        for tick in first..=last {
            let at = self.since(tick);
            let event = format!("{id}:{tick}");
            match phase(index, tick) {
                0 | 5 => {
                    let tool = if agent["provider"] == "codex" {
                        "exec_command"
                    } else {
                        "Bash"
                    };
                    let cmd = if tick.is_multiple_of(2) {
                        "npm test"
                    } else {
                        "npm run build"
                    };
                    entries.push(json!({"kind":"tool","id":event,"at":at,"tool":tool,
                        "title":tool,"input":cmd,"inputKind":"command"}));
                    if tick < last {
                        entries.push(
                            json!({"kind":"result","id":format!("{event}:result"),"at":at+STEP-1,
                            "toolUseId":event,"text":"Process exited with code 0.","error":false}),
                        );
                    }
                }
                1 | 3 | 8 | 12 => {
                    let (tool, input) = match phase(index, tick) {
                        1 => ("Edit", "src/app.ts"),
                        3 => ("Agent", "Review the implementation"),
                        8 => ("Read", "tests/report.txt"),
                        _ => ("Grep", "test"),
                    };
                    entries.push(
                        json!({"kind":"tool","id":event,"at":at,"tool":tool,"title":tool,
                        "input":input,"inputKind":"text"}),
                    );
                }
                9 => entries
                    .push(json!({"kind":"assistant","id":event,"at":at,"text":"Turn completed."})),
                2 => entries.push(
                    json!({"kind":"system","id":event,"at":at,"text":"Permission requested"}),
                ),
                11 => entries.push(
                    json!({"kind":"user","id":event,"at":at,"text":"Review project delivery."}),
                ),
                _ => entries.push(
                    json!({"kind":"system","id":event,"at":at,"text":PHASES[phase(index,tick)].3}),
                ),
            }
        }
        if let Some(inbox) = self.inbox.get(id) {
            entries.extend(
                inbox
                    .iter()
                    .filter(|message| message["at"].as_u64().unwrap_or(0) >= self.since(first))
                    .cloned(),
            );
            entries.sort_by_key(|entry| entry["at"].as_u64());
        }
        entries
    }

    fn activity(&self, agent: &str, index: usize, tick: u64) -> Value {
        let current = phase(index, tick);
        let (_, kind, icon, text) = PHASES[current];
        let mut activity = json!({"id":format!("{agent}:{tick}"),"kind":kind,"icon":icon,"text":text,"at":self.since(tick)});
        if current == 5 {
            activity["tool"] = json!("ShellWait");
        }
        if matches!(current, 6 | 7) {
            activity["tool"] = json!("ShellDone");
        }
        if current == 7 {
            activity["error"] = json!(true);
        }
        activity
    }

    fn github(&self, tick: u64) -> Option<Value> {
        let (_, kind, icon, title, subject) = GITHUB.iter().find(|row| row.0 == phase(0, tick))?;
        let mut activity = json!({"id":format!("demo:github:{tick}"),"kind":"git","icon":icon,"text":title,
            "at":self.since(tick),"tool":"GitHub","github":{"kind":kind,"subject":subject}});
        if *kind == "ci_failed" {
            activity["error"] = json!(true);
        }
        Some(activity)
    }

    fn permission(&self, agent: &str, provider: &str, tick: u64) -> Value {
        let at = self.since(tick);
        let id = format!("demo:p:{}:{agent}:{tick}", self.started_at);
        if provider == "claude" && tick % 8 < 4 {
            return json!({"id":id,"tool":"AskUserQuestion","title":"Agent's question","text":"Agent's question",
                "icon":"❓","createdAt":at,"expiresAt":at+STEP,
                "questions":[{"index":0,"question":"Where should we start?","header":"Priority","multiSelect":false,
                    "options":[{"index":0,"label":"Tests","description":"Confirmar o comportamento"},
                               {"index":1,"label":"Documentation","description":"Review instructions"}]}]});
        }
        let tool = if provider == "codex" {
            "exec_command"
        } else {
            "Bash"
        };
        json!({"id":id,"provider":provider,"tool":tool,"title":"npm test","text":"Permission requested",
            "icon":"🔐","createdAt":at,"expiresAt":at+STEP,"input":"npm test","inputKind":"command"})
    }
}
