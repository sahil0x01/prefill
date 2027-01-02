use super::*;

#[tokio::test]
pub(super) async fn updated_at_of_a_share_moves_only_with_its_snapshot() {
    let Some(h) = Harness::new(100_000, 0).await else { return };
    let item = Uuid::new_v4();
    assert_eq!(h.put(item, 0, 1000).await.0, StatusCode::OK);
    let send = |req: reqwest::RequestBuilder, body: Value| async move {
        let res = req.header("cookie", cookie()).json(&body).send().await.unwrap();
        (res.status(), res.json::<Value>().await.unwrap())
    };
    let snapshot = |bytes: usize| crate::util::b64_encode(&vec![7u8; bytes]);
    let (s, made) = send(
        h.http.post(format!("{}/api/shares", h.api)),
        json!({ "token": "0123456789abcdef", "item_id": item, "public": true, "owner_key": snapshot(48), "ciphertext": snapshot(500), "expires_at": null }),
    )
    .await;
    assert_eq!(s, StatusCode::OK, "{made}");
    assert_eq!(h.app_in_ledger(), 1500);

    let url = format!("{}/api/shares/{}", h.api, made["id"].as_str().unwrap());
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    let (s, expiring) = send(h.http.put(&url), json!({ "expires_at": 4_102_444_800_000i64 })).await;
    assert_eq!(s, StatusCode::OK, "{expiring}");
    assert_eq!(expiring["revision"].as_i64(), made["revision"].as_i64().map(|r| r + 1));
    assert_eq!(expiring["updated_at"], made["updated_at"], "a new expiry date is not a new snapshot");

    let (s, updated) = send(h.http.put(&url), json!({ "ciphertext": snapshot(700), "expected_revision": expiring["revision"] })).await;
    assert_eq!(s, StatusCode::OK, "{updated}");
    assert!(updated["updated_at"].as_i64() > made["updated_at"].as_i64(), "{updated}");
    assert_eq!(h.app_in_ledger(), 1700, "the larger snapshot counts against the plan");
}
