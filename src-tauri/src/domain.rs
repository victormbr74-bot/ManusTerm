use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use zeroize::Zeroizing;

pub type AppResult<T> = Result<T, String>;

#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Dimensions {
    pub cols: u16,
    pub rows: u16,
}

impl Dimensions {
    pub fn validate(self) -> AppResult<Self> {
        if (2..=1000).contains(&self.cols) && (2..=500).contains(&self.rows) {
            Ok(self)
        } else {
            Err("invalidDimensions".into())
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Endpoint {
    pub host: String,
    pub port: u16,
}

impl Endpoint {
    pub fn normalized(mut self) -> AppResult<Self> {
        self.host = self.host.trim().to_ascii_lowercase();
        if let Ok(address) = self.host.parse::<IpAddr>() {
            self.host = address.to_string();
        } else {
            self.host = self.host.strip_suffix('.').unwrap_or(&self.host).to_owned();
            if self.host.len() > 253
                || !self.host.split('.').all(|label| {
                    (1..=63).contains(&label.len())
                        && !label.starts_with('-')
                        && !label.ends_with('-')
                        && label
                            .bytes()
                            .all(|ch| ch.is_ascii_alphanumeric() || ch == b'-')
                })
            {
                return Err("invalidHost".into());
            }
        }
        if self.port == 0 {
            return Err("invalidPort".into());
        }
        Ok(self)
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Shell {
    Default,
    Cmd,
    Wsl,
    Bash,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TerminalType {
    #[default]
    #[serde(rename = "xterm-256color")]
    Xterm256,
    Xterm,
    Vt100,
}

impl TerminalType {
    pub fn ssh_name(self) -> &'static str {
        match self {
            Self::Xterm256 => "xterm-256color",
            Self::Xterm => "xterm",
            Self::Vt100 => "vt100",
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(default, deny_unknown_fields)]
pub struct TerminalSettings {
    pub term: TerminalType,
    pub cols: u16,
    pub rows: u16,
    pub scrollback: u32,
}

impl Default for TerminalSettings {
    fn default() -> Self {
        Self {
            term: TerminalType::default(),
            cols: 80,
            rows: 24,
            scrollback: DEFAULT_SCROLLBACK,
        }
    }
}

/// Scrollback limits in lines, matching `MAX_SCROLLBACK` and `DEFAULT_SCROLLBACK` in the web view.
pub const MAX_SCROLLBACK: u32 = 200_000;
pub const DEFAULT_SCROLLBACK: u32 = 100_000;

impl TerminalSettings {
    fn validate(self) -> AppResult<()> {
        Dimensions {
            cols: self.cols,
            rows: self.rows,
        }
        .validate()?;
        if self.scrollback > MAX_SCROLLBACK {
            return Err("invalidScrollback".into());
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(tag = "method", rename_all = "camelCase", deny_unknown_fields)]
pub enum Auth {
    Auto,
    Key { path: String, passphrase: String },
}

impl Drop for Auth {
    fn drop(&mut self) {
        use zeroize::Zeroize;
        match self {
            Self::Auto => {}
            Self::Key { passphrase, .. } => passphrase.zeroize(),
        }
    }
}

impl Auth {
    pub fn key_parameters(&self) -> AppResult<(String, Zeroizing<String>)> {
        let Self::Key { path, passphrase } = self else {
            return Err("invalidKey".into());
        };
        if path.len() > 4096 || !std::path::Path::new(path).is_absolute() || passphrase.len() > 4096
        {
            return Err("invalidKey".into());
        }
        Ok((path.clone(), Zeroizing::new(passphrase.clone())))
    }
}

#[derive(Deserialize)]
#[serde(tag = "protocol", rename_all = "lowercase", deny_unknown_fields)]
pub enum Connect {
    Local {
        shell: Shell,
    },
    Serial {
        settings: crate::protocols::serial::Settings,
    },
    Ssh {
        endpoint: Endpoint,
        username: String,
        auth: Auth,
        #[serde(default)]
        term: TerminalType,
    },
    Telnet {
        endpoint: Endpoint,
        acknowledged: bool,
    },
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Profile {
    pub id: Option<u32>,
    pub name: String,
    pub folder: String,
    pub protocol: String,
    pub endpoint: Endpoint,
    pub username: String,
    #[serde(default)]
    pub terminal: TerminalSettings,
}

impl Profile {
    pub fn normalized(mut self) -> AppResult<Self> {
        self.name = self.name.trim().to_owned();
        self.folder = self
            .folder
            .split('/')
            .map(str::trim)
            .collect::<Vec<_>>()
            .join("/");
        self.username = self.username.trim().to_owned();
        self.endpoint = self.endpoint.normalized()?;
        self.terminal.validate()?;
        if self.name.is_empty() || self.name.len() > 120 || self.name.chars().any(char::is_control)
        {
            return Err("invalidName".into());
        }
        if self.folder.len() > 240
            || (!self.folder.is_empty()
                && self.folder.split('/').any(|part| {
                    part.is_empty()
                        || part == "."
                        || part == ".."
                        || part.chars().any(char::is_control)
                }))
        {
            return Err("invalidFolder".into());
        }
        match self.protocol.as_str() {
            "ssh" => validate_username(&self.username)?,
            "telnet" => self.username.clear(),
            _ => return Err("invalidProtocol".into()),
        }
        Ok(self)
    }
}

pub fn validate_username(username: &str) -> AppResult<()> {
    if username.trim().is_empty() || username.len() > 128 || username.chars().any(char::is_control)
    {
        Err("invalidUsername".into())
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_hosts_and_normalizes_ip_and_dns() {
        for (host, expected) in [("LAB.Example.", "lab.example"), ("::0:1", "::1")] {
            let endpoint = Endpoint {
                host: host.into(),
                port: 22,
            }
            .normalized()
            .unwrap();
            assert_eq!(endpoint.host, expected);
        }
        for host in ["-flag", "a/b", "user@host", "a..b", "a\n port"] {
            assert!(
                Endpoint {
                    host: host.into(),
                    port: 22
                }
                .normalized()
                .is_err()
            );
        }
    }
}
