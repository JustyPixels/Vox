use std::path::Path;

use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions},
};
use uuid::Uuid;
use vox_protocol::{MessageDto, NotificationPreferencesDto, OutboxMessageDto, WizardStepState};

#[derive(Debug, Clone)]
pub struct ServerProfileRecord {
    pub server_url: String,
    pub server_name: String,
    pub active_user_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ClientStorage {
    pool: SqlitePool,
}

impl ClientStorage {
    pub async fn open(db_path: &Path) -> Result<Self, sqlx::Error> {
        if let Some(parent) = db_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }

        let options = SqliteConnectOptions::new()
            .filename(db_path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal);

        let pool = SqlitePoolOptions::new()
            .max_connections(4)
            .connect_with(options)
            .await?;

        let storage = Self { pool };
        storage.init_schema().await?;
        Ok(storage)
    }

    async fn init_schema(&self) -> Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS wizard_state (
                id              INTEGER PRIMARY KEY CHECK (id = 1),
                step            INTEGER NOT NULL DEFAULT 1,
                completed       INTEGER NOT NULL DEFAULT 0,
                server_url      TEXT,
                pending_email   TEXT,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS server_profiles (
                server_url      TEXT PRIMARY KEY,
                server_name     TEXT NOT NULL,
                active_user_id  TEXT,
                is_active       INTEGER NOT NULL DEFAULT 1,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS cached_messages (
                id              TEXT PRIMARY KEY,
                channel_id      TEXT NOT NULL,
                payload_json    TEXT NOT NULL,
                created_at      TEXT NOT NULL
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            "CREATE INDEX IF NOT EXISTS idx_cached_messages_channel ON cached_messages (channel_id, id DESC)",
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS message_outbox (
                client_nonce    TEXT PRIMARY KEY,
                channel_id      TEXT NOT NULL,
                content         TEXT NOT NULL,
                reply_to_id     TEXT,
                status          TEXT NOT NULL DEFAULT 'pending',
                last_error      TEXT,
                created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS notification_preferences (
                id              INTEGER PRIMARY KEY CHECK (id = 1),
                payload_json    TEXT NOT NULL,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn load_wizard_state(&self) -> Result<WizardStepState, sqlx::Error> {
        let row: Option<(i64, i64, Option<String>, Option<String>)> = sqlx::query_as(
            "SELECT step, completed, server_url, pending_email FROM wizard_state WHERE id = 1",
        )
        .fetch_optional(&self.pool)
        .await?;

        Ok(match row {
            Some((step, completed, server_url, pending_email)) => WizardStepState {
                step: u8::try_from(step.clamp(1, 7)).unwrap_or(1),
                completed: completed != 0,
                server_url,
                pending_email,
            },
            None => WizardStepState {
                step: 1,
                completed: false,
                server_url: None,
                pending_email: None,
            },
        })
    }

    pub async fn save_wizard_state(&self, state: &WizardStepState) -> Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            INSERT INTO wizard_state (id, step, completed, server_url, pending_email, updated_at)
            VALUES (1, $1, $2, $3, $4, CURRENT_TIMESTAMP)
            ON CONFLICT (id)
            DO UPDATE SET
                step = EXCLUDED.step,
                completed = EXCLUDED.completed,
                server_url = EXCLUDED.server_url,
                pending_email = EXCLUDED.pending_email,
                updated_at = CURRENT_TIMESTAMP
            "#,
        )
        .bind(i64::from(state.step.clamp(1, 7)))
        .bind(if state.completed { 1_i64 } else { 0_i64 })
        .bind(&state.server_url)
        .bind(&state.pending_email)
        .execute(&self.pool)
        .await?;
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS notification_preferences (
                id              INTEGER PRIMARY KEY CHECK (id = 1),
                payload_json    TEXT NOT NULL,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn save_server_profile(
        &self,
        server_url: &str,
        server_name: &str,
        active_user_id: Option<&str>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query("UPDATE server_profiles SET is_active = 0")
            .execute(&self.pool)
            .await?;

        sqlx::query(
            r#"
            INSERT INTO server_profiles (server_url, server_name, active_user_id, is_active, updated_at)
            VALUES ($1, $2, $3, 1, CURRENT_TIMESTAMP)
            ON CONFLICT (server_url)
            DO UPDATE SET
                server_name = EXCLUDED.server_name,
                active_user_id = COALESCE(EXCLUDED.active_user_id, server_profiles.active_user_id),
                is_active = 1,
                updated_at = CURRENT_TIMESTAMP
            "#,
        )
        .bind(server_url)
        .bind(server_name)
        .bind(active_user_id)
        .execute(&self.pool)
        .await?;
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS notification_preferences (
                id              INTEGER PRIMARY KEY CHECK (id = 1),
                payload_json    TEXT NOT NULL,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn load_active_server_profile(
        &self,
    ) -> Result<Option<ServerProfileRecord>, sqlx::Error> {
        let row: Option<(String, String, Option<String>)> = sqlx::query_as(
            "SELECT server_url, server_name, active_user_id FROM server_profiles WHERE is_active = 1 LIMIT 1",
        )
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(
            |(server_url, server_name, active_user_id)| ServerProfileRecord {
                server_url,
                server_name,
                active_user_id,
            },
        ))
    }

    pub async fn cache_messages(&self, messages: &[MessageDto]) -> Result<(), sqlx::Error> {
        for msg in messages {
            let Ok(payload_json) = serde_json::to_string(msg) else {
                continue;
            };
            sqlx::query(
                r#"
                INSERT INTO cached_messages (id, channel_id, payload_json, created_at)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (id)
                DO UPDATE SET payload_json = EXCLUDED.payload_json
                "#,
            )
            .bind(msg.id.to_string())
            .bind(msg.channel_id.to_string())
            .bind(payload_json)
            .bind(&msg.created_at)
            .execute(&self.pool)
            .await?;
        }
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS notification_preferences (
                id              INTEGER PRIMARY KEY CHECK (id = 1),
                payload_json    TEXT NOT NULL,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn load_cached_messages(
        &self,
        channel_id: Uuid,
        limit: i64,
    ) -> Result<Vec<MessageDto>, sqlx::Error> {
        let rows: Vec<(String,)> = sqlx::query_as(
            "SELECT payload_json FROM cached_messages WHERE channel_id = $1 ORDER BY id DESC LIMIT $2",
        )
        .bind(channel_id.to_string())
        .bind(limit.clamp(1, 100))
        .fetch_all(&self.pool)
        .await?;

        let mut messages: Vec<MessageDto> = rows
            .into_iter()
            .filter_map(|(json_str,)| serde_json::from_str::<MessageDto>(&json_str).ok())
            .collect();
        messages.reverse();
        Ok(messages)
    }

    pub async fn enqueue_outbox(
        &self,
        client_nonce: Uuid,
        channel_id: Uuid,
        content: &str,
        reply_to_id: Option<Uuid>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            INSERT INTO message_outbox (client_nonce, channel_id, content, reply_to_id, status, last_error)
            VALUES ($1, $2, $3, $4, 'pending', NULL)
            ON CONFLICT (client_nonce)
            DO UPDATE SET status = 'pending', last_error = NULL
            "#,
        )
        .bind(client_nonce.to_string())
        .bind(channel_id.to_string())
        .bind(content)
        .bind(reply_to_id.map(|id| id.to_string()))
        .execute(&self.pool)
        .await?;
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS notification_preferences (
                id              INTEGER PRIMARY KEY CHECK (id = 1),
                payload_json    TEXT NOT NULL,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn mark_outbox_failed(
        &self,
        client_nonce: Uuid,
        error: &str,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "UPDATE message_outbox SET status = 'failed', last_error = $1 WHERE client_nonce = $2",
        )
        .bind(error)
        .bind(client_nonce.to_string())
        .execute(&self.pool)
        .await?;
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS notification_preferences (
                id              INTEGER PRIMARY KEY CHECK (id = 1),
                payload_json    TEXT NOT NULL,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn remove_outbox(&self, client_nonce: Uuid) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM message_outbox WHERE client_nonce = $1")
            .bind(client_nonce.to_string())
            .execute(&self.pool)
            .await?;
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS notification_preferences (
                id              INTEGER PRIMARY KEY CHECK (id = 1),
                payload_json    TEXT NOT NULL,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn list_outbox(
        &self,
        channel_id: Option<Uuid>,
    ) -> Result<Vec<OutboxMessageDto>, sqlx::Error> {
        type OutboxRow = (
            String,
            String,
            String,
            Option<String>,
            String,
            Option<String>,
            String,
        );
        let rows: Vec<OutboxRow> =
            match channel_id {
                Some(cid) => {
                    sqlx::query_as(
                        "SELECT client_nonce, channel_id, content, reply_to_id, status, last_error, created_at
                         FROM message_outbox
                         WHERE channel_id = $1
                         ORDER BY created_at ASC",
                    )
                    .bind(cid.to_string())
                    .fetch_all(&self.pool)
                    .await?
                }
                None => {
                    sqlx::query_as(
                        "SELECT client_nonce, channel_id, content, reply_to_id, status, last_error, created_at
                         FROM message_outbox
                         ORDER BY created_at ASC",
                    )
                    .fetch_all(&self.pool)
                    .await?
                }
            };

        Ok(rows
            .into_iter()
            .filter_map(
                |(nonce, ch_id, content, reply_to, status, last_error, created_at)| {
                    Some(OutboxMessageDto {
                        client_nonce: Uuid::parse_str(&nonce).ok()?,
                        channel_id: Uuid::parse_str(&ch_id).ok()?,
                        content,
                        reply_to_id: reply_to.and_then(|s| Uuid::parse_str(&s).ok()),
                        status,
                        last_error,
                        created_at,
                    })
                },
            )
            .collect())
    }

    pub async fn load_notification_preferences(
        &self,
    ) -> Result<NotificationPreferencesDto, sqlx::Error> {
        let row: Option<(String,)> =
            sqlx::query_as("SELECT payload_json FROM notification_preferences WHERE id = 1")
                .fetch_optional(&self.pool)
                .await?;
        Ok(row
            .and_then(|(json,)| serde_json::from_str(&json).ok())
            .unwrap_or_default())
    }

    pub async fn save_notification_preferences(
        &self,
        prefs: &NotificationPreferencesDto,
    ) -> Result<(), sqlx::Error> {
        let json = serde_json::to_string(prefs).unwrap_or_else(|_| String::from("{}"));
        sqlx::query(
            r#"
            INSERT INTO notification_preferences (id, payload_json, updated_at)
            VALUES (1, $1, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
                payload_json = excluded.payload_json,
                updated_at = CURRENT_TIMESTAMP
            "#,
        )
        .bind(json)
        .execute(&self.pool)
        .await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn persists_and_reloads_resumable_wizard_state() {
        let dir = std::env::temp_dir().join(format!("vox_test_{}", vox_protocol::new_id()));
        let db_path = dir.join("client.db");

        let storage = ClientStorage::open(&db_path)
            .await
            .expect("sqlite should open");
        let initial = storage.load_wizard_state().await.expect("load initial");
        assert_eq!(initial.step, 1);
        assert!(!initial.completed);

        let updated = WizardStepState {
            step: 3,
            completed: false,
            server_url: Some(String::from("https://vox.example.com")),
            pending_email: Some(String::from("alice@example.com")),
        };
        storage
            .save_wizard_state(&updated)
            .await
            .expect("save wizard");

        let reloaded = storage.load_wizard_state().await.expect("reload wizard");
        assert_eq!(reloaded, updated);

        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn persists_cached_messages_and_outbox_lifecycle() {
        let dir = std::env::temp_dir().join(format!("vox_msg_test_{}", vox_protocol::new_id()));
        let db_path = dir.join("client.db");
        let storage = ClientStorage::open(&db_path)
            .await
            .expect("sqlite should open");

        let channel_id = vox_protocol::new_id();
        let author_id = vox_protocol::new_id();
        let msg = MessageDto {
            id: vox_protocol::new_id(),
            channel_id,
            community_id: None,
            author_id,
            author_username: String::from("alice"),
            author_tag: String::from("0001"),
            author_display_name: String::from("Alice"),
            author_avatar_key: None,
            reply_to_id: None,
            reply_preview: None,
            client_nonce: None,
            content: String::from("Hello cached SQLite"),
            mentions_everyone: false,
            mentioned_user_ids: Vec::new(),
            reactions: Vec::new(),
            attachments: Vec::new(),
            edited_at: None,
            deleted_at: None,
            created_at: String::from("2026-12-04T00:00:00Z"),
        };

        storage
            .cache_messages(std::slice::from_ref(&msg))
            .await
            .expect("cache message");
        let loaded = storage
            .load_cached_messages(channel_id, 50)
            .await
            .expect("load cached");
        assert_eq!(loaded, vec![msg]);

        let nonce = vox_protocol::new_id();
        storage
            .enqueue_outbox(nonce, channel_id, "Offline queued msg", None)
            .await
            .expect("enqueue outbox");
        storage
            .mark_outbox_failed(nonce, "network timeout")
            .await
            .expect("mark failed");

        let outbox = storage
            .list_outbox(Some(channel_id))
            .await
            .expect("list outbox");
        assert_eq!(outbox.len(), 1);
        assert_eq!(outbox[0].status, "failed");
        assert_eq!(outbox[0].last_error.as_deref(), Some("network timeout"));

        storage.remove_outbox(nonce).await.expect("remove outbox");
        let outbox_after = storage
            .list_outbox(Some(channel_id))
            .await
            .expect("list outbox after");
        assert!(outbox_after.is_empty());

        let _ = std::fs::remove_dir_all(dir);
    }
}
