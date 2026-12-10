use crate::tests::{Fixture, json_body, request};
use crate::remote::Access;
use axum::Extension;
use axum::http::{Method, StatusCode};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::json;

#[tokio::test]
async fn bridge_claims_audio_once_and_returns_the_right_transcript() {
    let mut fixture = Fixture::new();
    fixture.config.docker = true;
    let (_, app) = fixture.app();
    let audio = json!({"type":"audio/ogg;codecs=opus","data":STANDARD.encode([99; 640])});
    let poll = || {
        request(
            &app,
            Method::POST,
            "/api/host/dictation/poll?limit=1",
            Some(json!({})),
        )
    };
    let create = || request(&app, Method::POST, "/api/dictation", Some(audio.clone()));
    assert_eq!(create().await.status(), StatusCode::CONFLICT);
    assert_eq!(json_body(poll().await).await["dictations"], json!([]));
    let first = json_body(create().await).await;
    let second = json_body(create().await).await;
    let ack = |value| {
        request(
            &app,
            Method::POST,
            "/api/host/dictation/ack",
            Some(json!({"results":[value]})),
        )
    };
    let get = |id: &str| {
        let path = format!("/api/dictation/{id}");
        let app = &app;
        async move { json_body(request(app, Method::GET, &path, None).await).await }
    };
    assert_eq!(
        ack(json!({"id":second["id"],"ok":true,"text":"premature"}))
            .await
            .status(),
        200
    );
    for (ticket, label) in [(first, "first transcript"), (second, "second transcript")] {
        let id = ticket["id"].as_str().unwrap();
        assert_eq!(get(id).await["status"], "queued");
        let pending = json_body(poll().await).await;
        assert_eq!(
            pending["dictations"],
            json!([{"id":id,"data":audio["data"],"type":audio["type"]}])
        );
        assert_eq!(get(id).await["status"], "sent");
        assert_eq!(
            ack(json!({"id":id,"ok":true,"text":label,"lang":"pt"}))
                .await
                .status(),
            200
        );
        assert_eq!(
            get(id).await,
            json!({"id":id,"status":"done","text":label,"lang":"pt"})
        );
    }
    assert_eq!(json_body(poll().await).await["dictations"], json!([]));
}

#[tokio::test]
async fn launch_redeems_only_valid_batches_in_the_order_selected() {
    let mut fixture = Fixture::new();
    fixture.config.spawn = true;
    fixture.config.docker = true;
    let (_, app) = fixture.app();
    let post = |path, value| request(&app, Method::POST, path, Some(value));
    let first = json_body(
        post(
            "/api/spawn/attachments",
            json!({"name":"notes.txt","data":"MQ=="}),
        )
        .await,
    )
    .await;
    let second = json_body(
        post(
            "/api/spawn/attachments",
            json!({"name":"other.txt","data":"Mg=="}),
        )
        .await,
    )
    .await;
    let start = |ids| {
        post(
            "/api/spawn",
            json!({"folder":"C:/synthetic/project","prompt":"Demo","attachments":ids}),
        )
    };
    assert_eq!(
        start(json!([first["id"], second["id"]])).await.status(),
        409
    );
    let poll = || post("/api/host/spawn/poll", json!({}));
    assert_eq!(poll().await.status(), 200);
    assert_eq!(start(json!([first["id"], "unknown"])).await.status(), 400);
    assert_eq!(start(json!([first["id"], first["id"]])).await.status(), 400);
    let queued = start(json!([second["id"], first["id"]])).await;
    assert_eq!(queued.status(), 201);
    let ticket = json_body(queued).await;
    assert_eq!(start(json!([first["id"]])).await.status(), 400);
    assert_eq!(
        json_body(poll().await).await["spawns"],
        json!([{
            "id":ticket["id"],"folder":"C:/synthetic/project","prompt":"Demo","inOffice":false,"files":[
                {"name":"other.txt","data":"Mg=="},{"name":"notes.txt","data":"MQ=="}
            ]
        }])
    );
}

#[tokio::test]
async fn remote_claude_starts_require_background_launch_even_when_the_client_disables_it() {
    let mut fixture = Fixture::new();
    fixture.config.spawn = true;
    fixture.config.docker = true;
    let (_, local) = fixture.app();
    let poll = |path| request(&local, Method::POST, path, Some(json!({})));
    let old = "/api/host/spawn/poll";
    let supported = "/api/host/spawn/poll?claude_office=1";
    poll(old).await;

    for (full, in_office, helper) in [(true, None, old), (false, Some(false), supported)] {
        let remote = local.clone().layer(Extension(Access {
            permissions: false, messages: false, terminal: false, spawn: true, full,
        }));
        let mut body = json!({"folder":"C:/synthetic/project","prompt":"Demo"});
        if let Some(in_office) = in_office { body["inOffice"] = json!(in_office); }
        let queued = request(&remote, Method::POST, "/api/spawn", Some(body)).await;
        assert_eq!(queued.status(), StatusCode::CREATED);
        let ticket = json_body(queued).await;
        let claims = json_body(poll(helper).await).await;
        if helper == old {
            assert_eq!(claims["spawns"], json!([]));
            let path = format!("/api/spawn/{}", ticket["id"].as_str().unwrap());
            let status = json_body(request(&remote, Method::GET, &path, None).await).await;
            assert_eq!(status["error"], "claude office host helper unavailable");
        } else {
            assert_eq!(claims["spawns"][0]["id"], ticket["id"]);
            assert_eq!(claims["spawns"][0]["inOffice"], true);
        }
    }
}

#[tokio::test]
async fn office_claude_starts_only_reach_helpers_that_preserve_the_office() {
    let mut fixture = Fixture::new();
    fixture.config.spawn = true;
    fixture.config.docker = true;
    let (_, app) = fixture.app();
    let poll = |path| request(&app, Method::POST, path, Some(json!({})));
    let queue = || request(
        &app, Method::POST, "/api/spawn",
        Some(json!({"folder":"C:/synthetic/project","prompt":"Keep this draft","inOffice":true})),
    );
    let old = "/api/host/spawn/poll";
    let supported = "/api/host/spawn/poll?claude_office=1";
    poll(old).await;
    let legacy = json_body(queue().await).await;
    assert_eq!(json_body(poll(old).await).await["spawns"], json!([]));
    let path = format!("/api/spawn/{}", legacy["id"].as_str().unwrap());
    let failed = json_body(request(&app, Method::GET, &path, None).await).await;
    assert_eq!(failed["status"], "failed");
    assert_eq!(failed["error"], "claude office host helper unavailable");

    let ticket = json_body(queue().await).await;
    let job = json_body(poll(supported).await).await;
    assert_eq!(job["spawns"][0]["id"], ticket["id"]);
    assert_eq!(job["spawns"][0]["inOffice"], true);
    request(&app, Method::POST, "/api/host/spawn/ack",
        Some(json!({"results":[{"id":ticket["id"],"ok":true,"how":"cli","jobId":"claude-job"}]})),
    ).await;
    let path = format!("/api/spawn/{}", ticket["id"].as_str().unwrap());
    let started = json_body(request(&app, Method::GET, &path, None).await).await;
    assert_eq!(started["status"], "opened");
    assert_eq!(started["jobId"], "claude-job");
}
