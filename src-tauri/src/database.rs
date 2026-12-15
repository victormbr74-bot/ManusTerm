use std::{path::Path, sync::Mutex, time::Duration};

use rusqlite::{Connection, OptionalExtension, params};

use crate::domain::{AppResult, Endpoint, Profile};

pub struct Database(Mutex<Connection>);

impl Database {
    pub fn open(path: &Path) -> AppResult<Self> {
        let mut connection = Connection::open(path).map_err(|_| "databaseOpen")?;
        connection
            .busy_timeout(Duration::from_secs(1))
            .map_err(|_| "databaseOpen")?;
        connection
            .pragma_update(None, "foreign_keys", "ON")
            .map_err(|_| "databaseOpen")?;
        let tx = connection
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|_| "databaseOpen")?;
        let version = tx
            .pragma_query_value(None, "user_version", |row| row.get::<_, u32>(0))
            .map_err(|_| "databaseMigration")?;
        match version {
            0 => {
                tx.execute_batch(include_str!("../migrations/001_profiles.sql"))
                    .map_err(|_| "databaseMigration")?;
            }
            1 | 2 => {}
            _ => return Err("databaseVersion".into()),
        }
        if version < 2 {
            tx.execute_batch(include_str!("../migrations/002_terminal_settings.sql"))
                .map_err(|_| "databaseMigration")?;
            tx.pragma_update(None, "user_version", 2)
                .map_err(|_| "databaseMigration")?;
        }
        tx.commit().map_err(|_| "databaseMigration")?;
        Ok(Self(Mutex::new(connection)))
    }

    pub fn profiles(&self) -> AppResult<Vec<Profile>> {
        let conn = self.0.lock().map_err(|_| "databaseRead")?;
        let mut query = conn.prepare("SELECT id,name,coalesce(folder,''),protocol,host,port,username,terminal_settings FROM profiles ORDER BY folder,name COLLATE NOCASE,id")
            .map_err(|_| "databaseRead")?;
        let profiles = query
            .query_map([], |row| {
                let terminal: String = row.get(7)?;
                let terminal = serde_json::from_str(&terminal).map_err(|error| {
                    rusqlite::Error::FromSqlConversionFailure(
                        7,
                        rusqlite::types::Type::Text,
                        Box::new(error),
                    )
                })?;
                Ok(Profile {
                    id: Some(row.get(0)?),
                    name: row.get(1)?,
                    folder: row.get(2)?,
                    protocol: row.get(3)?,
                    endpoint: Endpoint {
                        host: row.get(4)?,
                        port: row.get(5)?,
                    },
                    username: row.get(6)?,
                    terminal,
                })
            })
            .map_err(|_| "databaseRead")?;
        profiles
            .collect::<Result<_, _>>()
            .map_err(|_| "databaseRead".into())
    }

    pub fn save(&self, profile: Profile) -> AppResult<Profile> {
        let mut profile = profile.normalized()?;
        let terminal = serde_json::to_string(&profile.terminal).map_err(|_| "databaseWrite")?;
        let mut conn = self.0.lock().map_err(|_| "databaseWrite")?;
        let tx = conn.transaction().map_err(|_| "databaseWrite")?;
        let folder = (!profile.folder.is_empty()).then_some(profile.folder.as_str());
        if let Some(folder) = folder {
            tx.execute("INSERT OR IGNORE INTO folders(path) VALUES (?)", [folder])
                .map_err(|_| "databaseWrite")?;
        }
        let values = params![
            profile.name,
            folder,
            profile.protocol,
            profile.endpoint.host,
            profile.endpoint.port,
            profile.username,
            terminal
        ];
        if let Some(id) = profile.id {
            let affected = tx.execute("UPDATE profiles SET name=?1,folder=?2,protocol=?3,host=?4,port=?5,username=?6,terminal_settings=?7 WHERE id=?8",
                params![profile.name, folder, profile.protocol, profile.endpoint.host, profile.endpoint.port, profile.username, terminal, id])
                .map_err(|_| "databaseWrite")?;
            if affected == 0 {
                return Err("profileMissing".into());
            }
        } else {
            tx.execute("INSERT INTO profiles(name,folder,protocol,host,port,username,terminal_settings) VALUES (?,?,?,?,?,?,?)", values).map_err(|_| "databaseWrite")?;
            profile.id = Some(
                tx.last_insert_rowid()
                    .try_into()
                    .map_err(|_| "databaseWrite")?,
            );
        }
        tx.commit().map_err(|_| "databaseWrite")?;
        Ok(profile)
    }

    pub fn delete(&self, id: u32) -> AppResult<()> {
        let conn = self.0.lock().map_err(|_| "databaseWrite")?;
        conn.execute("DELETE FROM profiles WHERE id=?", [id])
            .map_err(|_| "databaseWrite")?;
        Ok(())
    }

    pub fn fingerprint(&self, endpoint: &Endpoint) -> AppResult<Option<String>> {
        let conn = self.0.lock().map_err(|_| "databaseRead")?;
        conn.query_row(
            "SELECT fingerprint FROM known_hosts WHERE host=? AND port=?",
            params![endpoint.host, endpoint.port],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| "databaseRead".into())
    }

    pub fn pin(&self, endpoint: &Endpoint, fingerprint: &str) -> AppResult<()> {
        let mut conn = self.0.lock().map_err(|_| "databaseWrite")?;
        let tx = conn
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|_| "databaseWrite")?;
        tx.execute(
            "INSERT OR IGNORE INTO known_hosts(host,port,fingerprint) VALUES (?,?,?)",
            params![endpoint.host, endpoint.port, fingerprint],
        )
        .map_err(|_| "databaseWrite")?;
        let stored: String = tx
            .query_row(
                "SELECT fingerprint FROM known_hosts WHERE host=? AND port=?",
                params![endpoint.host, endpoint.port],
                |row| row.get(0),
            )
            .map_err(|_| "databaseRead")?;
        if stored != fingerprint {
            return Err("hostChanged".into());
        }
        tx.commit().map_err(|_| "databaseWrite".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_profiles_and_never_overwrites_a_pin() {
        let db = Database::open(Path::new(":memory:")).unwrap();
        let endpoint = Endpoint {
            host: "localhost".into(),
            port: 2222,
        };
        let profile = db
            .save(Profile {
                id: None,
                name: " Lab ".into(),
                folder: "Lab / Switches".into(),
                protocol: "ssh".into(),
                endpoint: endpoint.clone(),
                username: "admin".into(),
                terminal: crate::domain::TerminalSettings {
                    term: crate::domain::TerminalType::Vt100,
                    cols: 132,
                    rows: 30,
                    scrollback: 800,
                },
            })
            .unwrap();
        assert_eq!(profile.folder, "Lab/Switches");
        assert_eq!(db.profiles().unwrap(), vec![profile.clone()]);
        db.delete(profile.id.unwrap()).unwrap();
        assert!(db.profiles().unwrap().is_empty());
        db.pin(&endpoint, "first").unwrap();
        assert_eq!(db.pin(&endpoint, "second"), Err("hostChanged".into()));
        assert_eq!(db.fingerprint(&endpoint).unwrap().as_deref(), Some("first"));
    }

    #[test]
    fn migrates_saved_v1_terminal_defaults_and_host_fingerprints() {
        let file = tempfile::NamedTempFile::new().unwrap();
        {
            let db = Connection::open(file.path()).unwrap();
            db.execute_batch(include_str!("../migrations/001_profiles.sql"))
                .unwrap();
            db.execute_batch(
                "INSERT INTO profiles(name,protocol,host,port,username) VALUES ('Gateway','ssh','localhost',22,'admin');
                 INSERT INTO known_hosts(host,port,fingerprint) VALUES ('localhost',22,'SHA256:fixture');
                 PRAGMA user_version = 1;",
            ).unwrap();
        }
        let db = Database::open(file.path()).unwrap();
        let mut profile = db.profiles().unwrap().pop().unwrap();
        assert_eq!(
            profile.terminal,
            crate::domain::TerminalSettings {
                scrollback: 4000,
                ..Default::default()
            }
        );
        assert_eq!(
            db.fingerprint(&profile.endpoint).unwrap().as_deref(),
            Some("SHA256:fixture")
        );
        profile.terminal.scrollback = 500;
        assert_eq!(db.save(profile.clone()).unwrap(), profile);
        assert_eq!(db.profiles().unwrap(), vec![profile]);
    }
}
