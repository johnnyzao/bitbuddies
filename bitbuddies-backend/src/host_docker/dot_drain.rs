use crate::{dot::maintenance::PATH, host_files::error};
use serde_json::{Value, json};
use std::{
    io,
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{
    process::Command,
    time::{Instant, sleep, timeout},
};

const WAIT: Duration = Duration::from_secs(90);

pub(super) struct Drain {
    docker: PathBuf,
    container: String,
    owner: String,
}

impl Drain {
    pub(super) async fn begin(docker: &Path) -> io::Result<Option<Self>> {
        let output = timeout(
            Duration::from_secs(5),
            Command::new(docker)
                .args([
                    "container",
                    "inspect",
                    "--format",
                    "{{.Id}} {{.State.Running}}",
                    super::SERVICE,
                ])
                .kill_on_drop(true)
                .output(),
        )
        .await
        .map_err(|_| error("Container inspection timed out."))??;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            if stderr.contains("No such container") || stderr.contains("No such object") {
                return Ok(None);
            }
            return Err(error(
                "Could not check the current BitBuddies container. Update deferred.",
            ));
        }
        let info = String::from_utf8_lossy(&output.stdout);
        let (container, running) = info
            .trim()
            .split_once(' ')
            .filter(|(id, running)| {
                super::valid_container_id(id) && matches!(*running, "true" | "false")
            })
            .ok_or_else(|| {
                error("Could not identify the current BitBuddies container. Update deferred.")
            })?;
        if running == "false" {
            return Ok(None);
        }
        let mut nonce = [0; 24];
        getrandom::fill(&mut nonce).map_err(|_| error("Could not identify this deployment."))?;
        let drain = Self {
            docker: docker.into(),
            container: container.into(),
            owner: nonce.iter().map(|byte| format!("{byte:02x}")).collect(),
        };
        match drain.wait(WAIT).await {
            Ok(true) => Ok(Some(drain)),
            Ok(false) => Ok(None),
            Err(reason) => {
                drain.release().await;
                Err(reason)
            }
        }
    }

    async fn request(&self, path: &str, body: Option<Value>) -> io::Result<(u16, Value)> {
        let mut command = Command::new(&self.docker);
        command.args([
            "exec",
            &self.container,
            "curl",
            "--silent",
            "--show-error",
            "--noproxy",
            "*",
            "--max-time",
            "4",
            "--write-out",
            "\n%{http_code}",
        ]);
        if let Some(body) = body {
            command.args([
                "--header",
                "Content-Type: application/json",
                "--data-binary",
                &body.to_string(),
            ]);
        }
        command
            .arg(format!("http://127.0.0.1:4747{path}"))
            .kill_on_drop(true);
        let output = timeout(Duration::from_secs(6), command.output())
            .await
            .map_err(|_| error("Timed out checking Dot requests."))??;
        if !output.status.success() {
            return Err(error("Could not check Dot requests in the running office."));
        }
        let output = String::from_utf8_lossy(&output.stdout);
        let (body, status) = output
            .rsplit_once('\n')
            .ok_or_else(|| error("Invalid response from the office."))?;
        let status = status
            .parse()
            .map_err(|_| error("Invalid status from the office."))?;
        Ok((status, serde_json::from_str(body).unwrap_or(Value::Null)))
    }

    async fn state(&self) -> io::Result<(u16, Value)> {
        self.request(PATH, Some(json!({"owner": self.owner}))).await
    }

    async fn check_legacy_chats(&self) -> io::Result<()> {
        let (status, office) = self.request("/api/snapshot", None).await?;
        if status != 200 || !office["agents"].is_array() || crate::dot::maintenance::busy_snapshot(&office) {
            return Err(error("Cannot confirm the office is idle. Update deferred."));
        }
        let (status, overview) = self.request("/api/bitbuddies/codex/overview", None).await?;
        if status != 200 || !overview["tabs"].as_array().is_some_and(|tabs|
            tabs.iter().all(|tab| matches!(tab["status"].as_str(), Some("idle" | "failed")))) {
            return Err(error("Cannot confirm chat sessions are idle. Update deferred."));
        }
        Ok(())
    }

    async fn wait(&self, wait: Duration) -> io::Result<bool> {
        let deadline = Instant::now() + wait;
        let mut announced = false;
        loop {
            let (status, data) = self.state().await?;
            if status == 404 && !announced {
                self.check_legacy_chats().await?;
                // First upgrade from a version that had no admission gate.
                let (status, reading) = self.request("/api/dot", None).await?;
                let safe = status == 404
                    || status == 200
                        && reading["requests"].as_array().is_some_and(|requests| {
                            requests.iter().all(|request| {
                                request["status"].as_str().is_some_and(|status| {
                                    matches!(
                                        status,
                                        "completed" | "failed" | "closed" | "interrupted"
                                    )
                                })
                            })
                        });
                return if safe {
                    Ok(false)
                } else {
                    Err(error(
                        "The older office cannot pause Dot requests. Wait for them to finish and try the update again.",
                    ))
                };
            }
            if status == 409 {
                return Err(error("Another update is already waiting for Dot requests."));
            }
            if status != 200
                || data["active"].as_u64().is_none()
                || data["saved"].as_bool().is_none()
            {
                return Err(error(
                    "Could not confirm Dot requests are safe. Update deferred.",
                ));
            }
            if data["chatActive"] == true {
                return Err(error("Chat sessions are still active. Update deferred. BitBuddies is still running."));
            }
            if data["active"] == 0 && data["saved"] == true {
                if data["chatActive"] != false { self.check_legacy_chats().await?; }
                return Ok(true);
            }
            if !announced {
                println!(
                    "Waiting up to {} seconds for BitBuddies Dot requests and their saved results.",
                    wait.as_secs()
                );
                announced = true;
            }
            if Instant::now() >= deadline {
                return Err(error(
                    "Dot requests did not finish and save in time. Update deferred. BitBuddies is still running.",
                ));
            }
            sleep(Duration::from_secs(1)).await;
        }
    }

    pub(super) async fn replace(
        &self,
        command: &mut Command,
    ) -> io::Result<std::process::ExitStatus> {
        let mut child = command.kill_on_drop(true).spawn()?;
        loop {
            tokio::select! {
                result = child.wait() => return result,
                _ = sleep(Duration::from_secs(7)) => {
                    // The old instance will stop answering during a successful swap.
                    if let Ok((409, _)) = self.state().await {
                        return Err(error("Lost the Dot maintenance lease. Update interrupted."));
                    }
                }
            }
        }
    }

    pub(super) async fn release(&self) {
        let _ = self
            .request(PATH, Some(json!({"owner": self.owner, "release": true})))
            .await;
    }
}
