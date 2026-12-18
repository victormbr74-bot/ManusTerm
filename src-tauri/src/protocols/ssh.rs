use std::{
    future::Future,
    io::Read,
    path::Path,
    sync::{Arc, Mutex, Weak},
    time::Duration,
};

use russh::{
    AlgorithmKind, Channel, ChannelMsg, Disconnect, MethodKind, cipher, client,
    client::{AuthResult, KeyboardInteractiveAuthResponse as Interactive},
    kex,
    keys::{Algorithm, HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate},
    mac,
};
use serde::Serialize;
use zeroize::Zeroizing;

use crate::{
    database::Database,
    domain::{AppResult, Auth, Dimensions, Endpoint, TerminalType, validate_username},
    session::{Control, Input, Output, Prompt, Transport},
};

type Handle = client::Handle<HostVerification>;
type HostDecision = Arc<Mutex<Result<Option<String>, &'static str>>>;

pub struct Connection {
    handle: Handle,
    term: TerminalType,
}

impl Connection {
    pub async fn sftp(&self) -> AppResult<russh_sftp::client::SftpSession> {
        tokio::time::timeout(Duration::from_secs(20), async {
            let mut channel = self
                .handle
                .channel_open_session()
                .await
                .map_err(|_| "sftp")?;
            channel
                .request_subsystem(true, "sftp")
                .await
                .map_err(|_| "sftp")?;
            loop {
                match channel.wait().await {
                    Some(ChannelMsg::Success) => break,
                    Some(ChannelMsg::WindowAdjusted { .. }) => {}
                    _ => return Err("sftp".into()),
                }
            }
            russh_sftp::client::SftpSession::new(channel.into_stream())
                .await
                .map_err(|_| "sftp".into())
        })
        .await
        .map_err(|_| "connectionTimeout")?
    }
}

pub struct PtyRequest {
    pub term: TerminalType,
    pub dimensions: Dimensions,
}

struct HostVerification {
    pin: Option<String>,
    legacy: bool,
    decision: HostDecision,
    output: Weak<Output>,
    stop: tokio::sync::watch::Receiver<bool>,
}

impl client::Handler for HostVerification {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        identity: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = identity else {
            return Ok(false);
        };
        let fingerprint = key.fingerprint(HashAlg::Sha256).to_string();
        let decision = if let Some(pin) = &self.pin {
            if pin != &fingerprint {
                Err("hostChanged")
            } else {
                Ok(())
            }
        } else {
            let Some(output) = self.output.upgrade() else {
                return Ok(false);
            };
            tokio::select! {
                _ = self.stop.changed() => Err("sessionClosed"),
                answer = output.request(Control::Trust { fingerprint: fingerprint.clone(), legacy: self.legacy }, 0) =>
                    answer.map(|_| ()).map_err(|_| "sshPromptTimeout"),
            }
        };
        let accepted = decision.is_ok();
        if accepted {
            self.pin = Some(fingerprint.clone());
        }
        *self.decision.lock().expect("SSH fingerprint lock") = decision.map(|()| Some(fingerprint));
        Ok(accepted)
    }

    async fn auth_banner(
        &mut self,
        banner: &str,
        _: &mut client::Session,
    ) -> Result<(), Self::Error> {
        let banner = plain(banner, 16384).replace('\n', "\r\n");
        if !banner.is_empty()
            && let Some(output) = self.output.upgrade()
        {
            let _ = output.send(format!("{banner}\r\n").into_bytes()).await;
        }
        Ok(())
    }
}

fn plain(text: &str, limit: usize) -> String {
    text.replace("\r\n", "\n")
        .chars()
        .filter(|ch| !ch.is_control() || matches!(ch, '\n' | '\t'))
        .take(limit)
        .collect()
}

fn config(legacy_sha1: bool) -> client::Config {
    let mut config = client::Config {
        keepalive_interval: Some(Duration::from_secs(30)),
        keepalive_max: 3,
        maximum_packet_size: 16384,
        window_size: 262144,
        gex: client::GexParams::new(2048, 3072, 8192).expect("supported SSH group sizes"),
        ..Default::default()
    };
    let algorithms = config.preferred.kex.to_mut();
    // Offer ECDH ahead of finite-field groups while keeping Russh's modern defaults.
    let before_dh = algorithms
        .iter()
        .position(|name| *name == kex::DH_GEX_SHA256)
        .unwrap_or(algorithms.len());
    algorithms.splice(
        before_dh..before_dh,
        [
            kex::ECDH_SHA2_NISTP256,
            kex::ECDH_SHA2_NISTP384,
            kex::ECDH_SHA2_NISTP521,
        ],
    );
    let ciphers = config.preferred.cipher.to_mut();
    if !ciphers.contains(&cipher::AES_128_GCM) {
        let after_gcm = ciphers
            .iter()
            .position(|name| *name == cipher::AES_256_GCM)
            .map_or(ciphers.len(), |index| index + 1);
        ciphers.insert(after_gcm, cipher::AES_128_GCM);
    }
    const LEGACY_RSA: Algorithm = Algorithm::Rsa { hash: None };
    let keys = config.preferred.key.to_mut();
    keys.retain(|key| *key != LEGACY_RSA);
    if legacy_sha1 {
        keys.push(LEGACY_RSA);
        config.preferred.mac.to_mut().push(mac::HMAC_SHA1);
    }
    config
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Algorithms {
    ciphers: Vec<String>,
    macs: Vec<String>,
    host_keys: Vec<String>,
    key_exchange: Vec<String>,
    compression: Vec<String>,
}

pub fn algorithms() -> Algorithms {
    let preferred = config(false).preferred;
    Algorithms {
        ciphers: preferred
            .cipher
            .iter()
            .map(|name| name.as_ref().to_owned())
            .collect(),
        macs: preferred
            .mac
            .iter()
            .map(|name| name.as_ref().to_owned())
            .collect(),
        host_keys: preferred.key.iter().map(ToString::to_string).collect(),
        key_exchange: preferred
            .kex
            .iter()
            .map(AsRef::<str>::as_ref)
            .filter(|name| !name.starts_with("ext-info-") && !name.starts_with("kex-strict-"))
            .map(str::to_owned)
            .collect(),
        compression: preferred
            .compression
            .iter()
            .map(|name| name.as_ref().to_owned())
            .collect(),
    }
}

pub fn start(
    database: Arc<Database>,
    endpoint: Endpoint,
    username: String,
    auth: Auth,
    pty: PtyRequest,
    mut transport: Transport,
) -> AppResult<()> {
    let endpoint = endpoint.normalized()?;
    validate_username(&username)?;
    tokio::spawn(async move {
        let output = Arc::new(transport.output.clone());
        let stop = transport.stop.clone();
        let result = tokio::select! {
            _ = transport.stop.changed() => return,
            result = open(&database, endpoint, username, auth, pty, &output, &stop) => result,
        };
        match result {
            Ok((connection, channel)) => run(connection, channel, transport).await,
            Err(code) => output.fail(code),
        }
    });
    Ok(())
}

enum HandshakeError {
    LegacyOffered,
    Failed(&'static str),
}

impl From<&'static str> for HandshakeError {
    fn from(code: &'static str) -> Self {
        Self::Failed(code)
    }
}

impl HandshakeError {
    fn code(self) -> &'static str {
        match self {
            Self::LegacyOffered => "sshConnect",
            Self::Failed(code) => code,
        }
    }
}

fn offers_sha1_for_missing_algorithm(error: &russh::Error) -> bool {
    let russh::Error::NoCommonAlgo { kind, theirs, .. } = error else {
        return false;
    };
    let name = match kind {
        AlgorithmKind::Key => "ssh-rsa",
        AlgorithmKind::Mac => "hmac-sha1",
        _ => return false,
    };
    theirs.iter().any(|offered| offered == name)
}

async fn negotiate(
    endpoint: &Endpoint,
    pin: Option<&str>,
    output: &Arc<Output>,
    stop: &tokio::sync::watch::Receiver<bool>,
    legacy_sha1: bool,
) -> Result<(Handle, String), HandshakeError> {
    let decision: HostDecision = Arc::new(Mutex::new(Ok(None)));
    let handler = HostVerification {
        pin: pin.map(str::to_owned),
        legacy: legacy_sha1,
        decision: decision.clone(),
        output: Arc::downgrade(output),
        stop: stop.clone(),
    };
    let socket = tokio::time::timeout(
        Duration::from_secs(15),
        tokio::net::TcpStream::connect((endpoint.host.as_str(), endpoint.port)),
    )
    .await
    .map_err(|_| "connectionTimeout")?
    .map_err(|_| "sshNetwork")?;
    // A first-use host can be awaiting manual fingerprint confirmation.
    let deadline = Duration::from_secs(if pin.is_some() { 20 } else { 140 });
    let connection = tokio::time::timeout(
        deadline,
        client::connect_stream(Arc::new(config(legacy_sha1)), socket, handler),
    )
    .await
    .map_err(|_| "connectionTimeout")?;
    let verified = decision.lock().expect("SSH fingerprint lock").clone()?;
    let handle = connection.map_err(|error| {
        if !legacy_sha1 && offers_sha1_for_missing_algorithm(&error) {
            HandshakeError::LegacyOffered
        } else {
            HandshakeError::Failed(connect_error(error))
        }
    })?;
    Ok((handle, verified.ok_or("sshConnect")?))
}

async fn open(
    database: &Database,
    endpoint: Endpoint,
    username: String,
    auth: Auth,
    pty: PtyRequest,
    output: &Arc<Output>,
    stop: &tokio::sync::watch::Receiver<bool>,
) -> Result<(Arc<Connection>, Channel<client::Msg>), &'static str> {
    let pin = database
        .fingerprint(&endpoint)
        .map_err(|_| "databaseRead")?;
    let (mut handle, verified) =
        match negotiate(&endpoint, pin.as_deref(), output, stop, false).await {
            Ok(session) => session,
            Err(HandshakeError::LegacyOffered) => {
                negotiate(&endpoint, pin.as_deref(), output, stop, true)
                    .await
                    .map_err(HandshakeError::code)?
            }
            Err(error) => return Err(error.code()),
        };
    database.pin(&endpoint, &verified).map_err(|code| {
        if code == "hostChanged" {
            "hostChanged"
        } else {
            "databaseWrite"
        }
    })?;
    authenticate(&mut handle, &username, &auth, output).await?;
    drop(auth);

    let connection = Arc::new(Connection {
        handle,
        term: pty.term,
    });
    let channel = open_channel(&connection, pty.dimensions, output).await?;
    Ok((connection, channel))
}

async fn open_channel(
    connection: &Connection,
    dimensions: Dimensions,
    output: &Output,
) -> Result<Channel<client::Msg>, &'static str> {
    tokio::time::timeout(Duration::from_secs(20), async {
        let mut channel = connection
            .handle
            .channel_open_session()
            .await
            .map_err(|_| "sshChannel")?;
        channel
            .request_pty(
                true,
                connection.term.ssh_name(),
                dimensions.cols.into(),
                dimensions.rows.into(),
                0,
                0,
                &[],
            )
            .await
            .map_err(|_| "sshChannel")?;
        wait_for_request(&mut channel, output).await?;
        channel
            .request_shell(true)
            .await
            .map_err(|_| "sshChannel")?;
        wait_for_request(&mut channel, output).await?;
        Ok::<_, &'static str>(channel)
    })
    .await
    .map_err(|_| "connectionTimeout")?
}

pub fn clone_shell(connection: Arc<Connection>, dimensions: Dimensions, mut transport: Transport) {
    tokio::spawn(async move {
        let channel = tokio::select! {
            _ = transport.stop.changed() => return,
            result = open_channel(&connection, dimensions, &transport.output) => result,
        };
        match channel {
            Ok(channel) => run(connection, channel, transport).await,
            Err("sshChannel") => transport.output.fail("sshCloneChannel"),
            Err(code) => transport.output.fail(code),
        }
    });
}

fn connect_error(error: russh::Error) -> &'static str {
    match error {
        russh::Error::NoCommonAlgo { kind, .. } => match kind {
            AlgorithmKind::Kex => "sshKex",
            AlgorithmKind::Key => "sshHostAlgorithm",
            AlgorithmKind::Cipher => "sshCipher",
            AlgorithmKind::Mac => "sshMac",
            AlgorithmKind::Compression => "sshCompression",
        },
        russh::Error::Version => "sshVersion",
        _ => "sshConnect",
    }
}

async fn auth_reply<T>(
    request: impl Future<Output = Result<T, russh::Error>>,
) -> Result<T, &'static str> {
    tokio::time::timeout(Duration::from_secs(20), request)
        .await
        .map_err(|_| "connectionTimeout")?
        .map_err(|_| "sshAuth")
}

async fn authenticate(
    handle: &mut Handle,
    user: &str,
    auth: &Auth,
    output: &Output,
) -> Result<(), &'static str> {
    let first = auth_reply(handle.authenticate_none(user)).await?;
    if first.success() {
        return Ok(());
    }

    let mut result = first;
    if matches!(auth, Auth::Key { .. }) {
        let (path, passphrase) = auth.key_parameters().map_err(|_| "invalidKey")?;
        let key = tokio::task::spawn_blocking(move || read_key(Path::new(&path), passphrase))
            .await
            .map_err(|_| "invalidKey")?
            .map_err(|_| "invalidKey")?;
        let hash = auth_reply(handle.best_supported_rsa_hash())
            .await?
            .flatten();
        result = auth_reply(handle.authenticate_publickey(
            user,
            PrivateKeyWithHashAlg::new(Arc::new(key), hash.or(Some(HashAlg::Sha256))),
        ))
        .await?;
        if matches!(
            result,
            AuthResult::Failure {
                partial_success: false,
                ..
            }
        ) {
            return Err("sshAuth");
        }
    }

    let mut interactive_available = true;
    let mut password_available = true;
    while let AuthResult::Failure {
        remaining_methods, ..
    } = result
    {
        if interactive_available && remaining_methods.contains(&MethodKind::KeyboardInteractive) {
            interactive_available = false;
            result = authenticate_interactive(handle, user, output).await?;
        } else if password_available && remaining_methods.contains(&MethodKind::Password) {
            password_available = false;
            let answers = output
                .request(
                    Control::Challenge {
                        password: true,
                        name: String::new(),
                        instructions: String::new(),
                        prompts: vec![Prompt {
                            label: String::new(),
                            echo: false,
                        }],
                    },
                    1,
                )
                .await
                .map_err(|_| "sshPromptTimeout")?;
            result = auth_reply(handle.authenticate_password(user, answers[0].as_str())).await?;
            if matches!(
                result,
                AuthResult::Failure {
                    partial_success: false,
                    ..
                }
            ) {
                return Err("sshAuth");
            }
        } else {
            return Err("sshAuthMethods");
        }
    }
    Ok(())
}

async fn authenticate_interactive(
    handle: &mut Handle,
    user: &str,
    output: &Output,
) -> Result<AuthResult, &'static str> {
    let mut reply = auth_reply(handle.authenticate_keyboard_interactive_start(user, None)).await?;
    let mut had_prompt = false;
    for _ in 0..32 {
        match reply {
            Interactive::Success => return Ok(AuthResult::Success),
            Interactive::Failure {
                remaining_methods,
                partial_success,
            } => {
                if had_prompt && !partial_success {
                    return Err("sshAuth");
                }
                return Ok(AuthResult::Failure {
                    remaining_methods,
                    partial_success,
                });
            }
            Interactive::InfoRequest {
                name,
                instructions,
                prompts,
            } => {
                if prompts.len() > 32 {
                    return Err("sshAuth");
                }
                let name = plain(&name, 512);
                let instructions = plain(&instructions, 8192);
                let answers = if prompts.is_empty() {
                    if !instructions.is_empty() {
                        let lines = format!("{instructions}\n").replace('\n', "\r\n");
                        if !output.send(lines.into_bytes()).await {
                            return Err("sessionClosed");
                        }
                    }
                    Vec::new()
                } else {
                    had_prompt = true;
                    let prompts: Vec<Prompt> = prompts
                        .into_iter()
                        .map(|p| Prompt {
                            label: plain(&p.prompt, 1024),
                            echo: p.echo,
                        })
                        .collect();
                    let count = prompts.len();
                    output
                        .request(
                            Control::Challenge {
                                password: false,
                                name,
                                instructions,
                                prompts,
                            },
                            count,
                        )
                        .await
                        .map_err(|_| "sshPromptTimeout")?
                        .to_vec()
                };
                reply =
                    auth_reply(handle.authenticate_keyboard_interactive_respond(answers)).await?;
            }
        }
    }
    Err("sshAuth")
}

fn read_key(path: &Path, passphrase: Zeroizing<String>) -> AppResult<russh::keys::PrivateKey> {
    let file = std::fs::File::open(path).map_err(|_| "invalidKey")?;
    if !file.metadata().map_err(|_| "invalidKey")?.is_file() {
        return Err("invalidKey".into());
    }
    let mut key = Zeroizing::new(String::new());
    file.take(65537)
        .read_to_string(&mut key)
        .map_err(|_| "invalidKey")?;
    if key.len() > 65536 {
        return Err("invalidKey".into());
    }
    russh::keys::decode_secret_key(
        &key,
        (!passphrase.is_empty()).then_some(passphrase.as_str()),
    )
    .map_err(|_| "invalidKey".into())
}

async fn wait_for_request(
    channel: &mut Channel<client::Msg>,
    output: &Output,
) -> Result<(), &'static str> {
    while let Some(message) = channel.wait().await {
        match message {
            ChannelMsg::Success => return Ok(()),
            ChannelMsg::Failure | ChannelMsg::Eof | ChannelMsg::Close => break,
            ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. }
                if !output.send(data.to_vec()).await =>
            {
                return Err("sessionClosed");
            }
            _ => {}
        }
    }
    Err("sshChannel")
}

async fn run(connection: Arc<Connection>, mut channel: Channel<client::Msg>, transport: Transport) {
    let Transport {
        mut input,
        mut stop,
        output,
        ssh,
    } = transport;
    let _ = ssh.set(Arc::downgrade(&connection));
    let exchange = async {
        if output.ready().await.is_err() {
            return Ok(());
        }
        loop {
            tokio::select! {
                operation = input.recv() => match operation {
                    Some(Input::Data(data)) => channel.data_bytes(data).await?,
                    Some(Input::TelnetErase) => {},
                    Some(Input::Resize(size)) => channel.window_change(size.cols.into(), size.rows.into(), 0, 0).await?,
                    None => break,
                },
                message = channel.wait() => match message {
                    Some(ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. }) => {
                        for chunk in data.chunks(16384) {
                            if !output.send(chunk.to_vec()).await { return Ok(()); }
                        }
                    },
                    Some(ChannelMsg::Eof | ChannelMsg::Close) | None => break,
                    _ => {},
                }
            }
        }
        Ok::<(), russh::Error>(())
    };
    tokio::select! {
        _ = stop.changed() => {},
        result = exchange => { if result.is_err() { output.fail("terminalIo"); } },
    }
    let _ = tokio::time::timeout(Duration::from_secs(2), async {
        let _ = channel.close().await;
        if let Some(connection) = Arc::into_inner(connection) {
            let _ = connection
                .handle
                .disconnect(Disconnect::ByApplication, "", "")
                .await;
        }
    })
    .await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::{Sessions, Start};
    use russh::{
        ChannelId, Pty,
        keys::{Algorithm, PrivateKey, PublicKey, key::safe_rng, ssh_key::LineEnding},
        server,
    };
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn offers_aes_and_sha2_without_rsa_sha1() {
        let algorithms = algorithms();
        for name in [
            "aes128-gcm@openssh.com",
            "aes256-gcm@openssh.com",
            "aes128-ctr",
            "aes192-ctr",
            "aes256-ctr",
        ] {
            assert!(algorithms.ciphers.iter().any(|value| value == name));
        }
        assert_eq!(
            algorithms.macs,
            [
                "hmac-sha2-512-etm@openssh.com",
                "hmac-sha2-256-etm@openssh.com",
                "hmac-sha2-512",
                "hmac-sha2-256"
            ]
        );
        assert!(
            algorithms
                .host_keys
                .iter()
                .any(|value| value == "rsa-sha2-256")
        );
        assert!(
            algorithms
                .host_keys
                .iter()
                .any(|value| value == "rsa-sha2-512")
        );
        assert!(!algorithms.host_keys.iter().any(|value| value == "ssh-rsa"));
        let legacy = config(true).preferred;
        let modern = config(false).preferred;
        assert_eq!(legacy.cipher, modern.cipher);
        assert_eq!(legacy.kex, modern.kex);
        assert_eq!(legacy.key.last(), Some(&Algorithm::Rsa { hash: None }));
        assert_eq!(legacy.mac.last(), Some(&mac::HMAC_SHA1));
    }

    struct Fixture {
        attempts: Arc<AtomicUsize>,
        user_key: PublicKey,
        password: String,
        round: u8,
    }

    impl server::Handler for Fixture {
        type Error = russh::Error;

        async fn authentication_banner(&mut self) -> Result<Option<String>, Self::Error> {
            Ok(Some("Servidor de teste\r\nAutenticação necessária".into()))
        }

        async fn auth_none(&mut self, user: &str) -> Result<server::Auth, Self::Error> {
            Ok(if user == "guest" {
                server::Auth::Accept
            } else {
                server::Auth::reject()
            })
        }

        async fn auth_keyboard_interactive<'a>(
            &'a mut self,
            user: &str,
            _: &str,
            mut response: Option<server::Response<'a>>,
        ) -> Result<server::Auth, Self::Error> {
            if user != "interactive" {
                return Ok(server::Auth::Reject {
                    proceed_with_methods: Some(
                        [MethodKind::Password, MethodKind::PublicKey]
                            .as_slice()
                            .into(),
                    ),
                    partial_success: false,
                });
            }
            let (label, instructions) = match self.round {
                0 => ("Senha do servidor: ", "Primeira etapa"),
                1 if response.as_mut().and_then(Iterator::next).as_deref()
                    == Some(self.password.as_bytes()) =>
                {
                    ("Código OTP: ", "Segunda etapa")
                }
                2 if response.as_mut().and_then(Iterator::next).as_deref() == Some(b"123456") => {
                    self.attempts.fetch_add(1, Ordering::Relaxed);
                    return Ok(server::Auth::Accept);
                }
                _ => return Ok(server::Auth::reject()),
            };
            self.round += 1;
            Ok(server::Auth::Partial {
                name: "Teste".into(),
                instructions: instructions.into(),
                prompts: vec![(label.into(), false)].into(),
            })
        }

        async fn auth_password(
            &mut self,
            user: &str,
            password: &str,
        ) -> Result<server::Auth, Self::Error> {
            self.attempts.fetch_add(1, Ordering::Relaxed);
            Ok(if user == "fixture" && password == self.password {
                server::Auth::Accept
            } else {
                server::Auth::reject()
            })
        }

        async fn auth_publickey(
            &mut self,
            user: &str,
            key: server::VerifiedPublicKey<'_>,
        ) -> Result<server::Auth, Self::Error> {
            self.attempts.fetch_add(1, Ordering::Relaxed);
            Ok(if user == "fixture" && key.public_key == &self.user_key {
                server::Auth::Accept
            } else {
                server::Auth::reject()
            })
        }

        async fn channel_open_session(
            &mut self,
            _: Channel<server::Msg>,
            reply: server::ChannelOpenHandle,
            _: &mut server::Session,
        ) -> Result<(), Self::Error> {
            reply.accept().await;
            Ok(())
        }

        async fn pty_request(
            &mut self,
            channel: ChannelId,
            term: &str,
            cols: u32,
            rows: u32,
            _: u32,
            _: u32,
            _: &[(Pty, u32)],
            session: &mut server::Session,
        ) -> Result<(), Self::Error> {
            assert_eq!((term, cols, rows), ("vt100", 132, 30));
            session.channel_success(channel)?;
            Ok(())
        }

        async fn shell_request(
            &mut self,
            channel: ChannelId,
            session: &mut server::Session,
        ) -> Result<(), Self::Error> {
            session.channel_success(channel)?;
            Ok(())
        }

        async fn window_change_request(
            &mut self,
            channel: ChannelId,
            cols: u32,
            rows: u32,
            _: u32,
            _: u32,
            session: &mut server::Session,
        ) -> Result<(), Self::Error> {
            session.data(channel, format!("{cols}x{rows}").into_bytes())?;
            Ok(())
        }

        async fn data(
            &mut self,
            channel: ChannelId,
            data: &[u8],
            session: &mut server::Session,
        ) -> Result<(), Self::Error> {
            session.data(channel, data.to_vec())?;
            Ok(())
        }
    }

    async fn control(sessions: &Sessions, id: u32, kind: &str) -> serde_json::Value {
        let response = sessions.read(id).await.unwrap();
        assert_eq!(response[0], 4, "{}", String::from_utf8_lossy(&response));
        let decoded: serde_json::Value = serde_json::from_slice(&response[1..]).unwrap();
        assert_eq!(decoded["kind"], kind);
        decoded
    }

    fn round(control: &serde_json::Value) -> u32 {
        control["round"].as_u64().unwrap() as u32
    }

    async fn banner(sessions: &Sessions, id: u32) {
        let response = sessions.read(id).await.unwrap();
        assert_eq!(response[0], 0);
        assert!(String::from_utf8_lossy(&response[1..]).contains("Servidor de teste"));
    }

    #[tokio::test]
    async fn legacy_ssh_uses_one_trust_prompt_and_verifies_before_authentication() {
        // RSA key generation in debug builds takes from seconds to tens of seconds on CI runners; this limit only guards against hangs.
        tokio::time::timeout(Duration::from_secs(180), async {
            let database = Arc::new(Database::open(Path::new(":memory:")).unwrap());
            let sessions = Sessions::default();
            let rsa = Algorithm::Rsa { hash: None };
            let host_key = PrivateKey::random(&mut safe_rng(), rsa.clone()).unwrap();
            let fingerprint = host_key
                .public_key()
                .fingerprint(HashAlg::Sha256)
                .to_string();
            let user_key = PrivateKey::random(&mut safe_rng(), Algorithm::Ed25519).unwrap();
            let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
                .await
                .unwrap();
            let endpoint = Endpoint {
                host: "127.0.0.1".into(),
                port: listener.local_addr().unwrap().port(),
            };
            let mut config = server::Config {
                keys: vec![host_key],
                auth_rejection_time: Duration::ZERO,
                ..Default::default()
            };
            config.preferred.key = vec![rsa].into();
            config.preferred.mac = vec![mac::HMAC_SHA1].into();
            config.preferred.cipher = vec![cipher::AES_128_CTR].into();
            let attempts = Arc::new(AtomicUsize::new(0));
            let server_task = tokio::spawn({
                let config = Arc::new(config);
                let attempts = attempts.clone();
                async move {
                    while let Ok((socket, _)) = listener.accept().await {
                        let config = config.clone();
                        let handler = Fixture {
                            attempts: attempts.clone(),
                            user_key: user_key.public_key().clone(),
                            password: "legacy-test-password".into(),
                            round: 0,
                        };
                        tokio::spawn(async move {
                            if let Ok(session) = server::run_stream(config, socket, handler).await {
                                let _ = session.await;
                            }
                        });
                    }
                }
            });
            let connect = |database| {
                let (live, transport) = sessions.prepare().unwrap();
                start(
                    database,
                    endpoint.clone(),
                    "fixture".into(),
                    Auth::Auto,
                    PtyRequest {
                        term: TerminalType::Vt100,
                        dimensions: Dimensions {
                            cols: 132,
                            rows: 30,
                        },
                    },
                    transport,
                )
                .unwrap();
                let Start::Opened { id } = sessions.register(live).unwrap();
                id
            };

            let cancelled = connect(database.clone());
            let trust = control(&sessions, cancelled, "trust").await;
            assert_eq!(trust["legacy"], true);
            sessions.close(cancelled);
            assert_eq!(sessions.read(cancelled).await.unwrap(), vec![1]);
            assert_eq!(database.fingerprint(&endpoint).unwrap(), None);

            let id = connect(database.clone());
            let trust = control(&sessions, id, "trust").await;
            assert_eq!(trust["fingerprint"], fingerprint);
            assert_eq!(trust["legacy"], true);
            assert_eq!(attempts.load(Ordering::Relaxed), 0);
            sessions.respond(id, round(&trust), Vec::new()).unwrap();
            banner(&sessions, id).await;
            let secret = control(&sessions, id, "challenge").await;
            sessions
                .respond(id, round(&secret), vec!["legacy-test-password".into()])
                .unwrap();
            control(&sessions, id, "ready").await;
            assert_eq!(database.fingerprint(&endpoint).unwrap(), Some(fingerprint));
            sessions.close(id);

            let id = connect(database.clone());
            banner(&sessions, id).await;
            control(&sessions, id, "challenge").await;
            sessions.close(id);

            let previously_pinned = Arc::new(Database::open(Path::new(":memory:")).unwrap());
            previously_pinned
                .pin(&endpoint, "SHA256:different-host")
                .unwrap();
            let id = connect(previously_pinned.clone());
            assert_eq!(sessions.read(id).await.unwrap(), b"\x02hostChanged");
            assert_eq!(attempts.load(Ordering::Relaxed), 1);
            assert_eq!(
                previously_pinned.fingerprint(&endpoint).unwrap().as_deref(),
                Some("SHA256:different-host")
            );
            server_task.abort();
        })
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn ssh_loopback_delivers_banner_and_authenticates_on_verified_connections() {
        tokio::time::timeout(Duration::from_secs(25), async {
            let database = Arc::new(Database::open(Path::new(":memory:")).unwrap());
            let sessions = Sessions::default();
            let host_key = PrivateKey::random(&mut safe_rng(), Algorithm::Ed25519).unwrap();
            let expected = host_key
                .public_key()
                .fingerprint(HashAlg::Sha256)
                .to_string();
            let host_key = Arc::new(Mutex::new(host_key));
            let user_key = PrivateKey::random(&mut safe_rng(), Algorithm::Ed25519).unwrap();
            let password = "temporary-loopback-secret";
            let attempts = Arc::new(AtomicUsize::new(0));
            let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
                .await
                .unwrap();
            let endpoint = Endpoint {
                host: "127.0.0.1".into(),
                port: listener.local_addr().unwrap().port(),
            };
            let server_task = tokio::spawn({
                let host_key = host_key.clone();
                let attempts = attempts.clone();
                let user_key = user_key.public_key().clone();
                async move {
                    while let Ok((socket, _)) = listener.accept().await {
                        let mut config = server::Config {
                            keys: vec![host_key.lock().unwrap().clone()],
                            auth_rejection_time: Duration::ZERO,
                            ..Default::default()
                        };
                        config.preferred.kex = vec![kex::ECDH_SHA2_NISTP256].into();
                        config.preferred.cipher = vec![russh::cipher::AES_128_CTR].into();
                        let handler = Fixture {
                            attempts: attempts.clone(),
                            user_key: user_key.clone(),
                            password: password.into(),
                            round: 0,
                        };
                        tokio::spawn(async move {
                            if let Ok(session) =
                                server::run_stream(Arc::new(config), socket, handler).await
                            {
                                let _ = session.await;
                            }
                        });
                    }
                }
            });

            let connect = |username: &str, auth| {
                let (live, transport) = sessions.prepare().unwrap();
                start(
                    database.clone(),
                    endpoint.clone(),
                    username.into(),
                    auth,
                    PtyRequest {
                        term: TerminalType::Vt100,
                        dimensions: Dimensions {
                            cols: 132,
                            rows: 30,
                        },
                    },
                    transport,
                )
                .unwrap();
                let Start::Opened { id } = sessions.register(live).unwrap();
                id
            };

            let id = connect("fixture", Auth::Auto);
            let trust_request = control(&sessions, id, "trust").await;
            assert_eq!(trust_request["fingerprint"], expected);
            assert_eq!(attempts.load(Ordering::Relaxed), 0);
            assert_eq!(database.fingerprint(&endpoint).unwrap(), None);
            assert!(
                sessions
                    .respond(id, round(&trust_request) + 1, Vec::new())
                    .is_err()
            );
            sessions
                .respond(id, round(&trust_request), Vec::new())
                .unwrap();

            banner(&sessions, id).await;
            let secret = control(&sessions, id, "challenge").await;
            assert_eq!(secret["password"], true);
            assert!(sessions.respond(id, round(&secret), Vec::new()).is_err());
            sessions
                .respond(id, round(&secret), vec![password.into()])
                .unwrap();
            control(&sessions, id, "ready").await;
            sessions
                .input(
                    id,
                    Input::Resize(Dimensions {
                        cols: 100,
                        rows: 36,
                    }),
                )
                .unwrap();
            assert_eq!(sessions.read(id).await.unwrap(), b"\x00100x36");
            sessions
                .input(id, Input::Data(b"over SSH".to_vec()))
                .unwrap();
            assert_eq!(sessions.read(id).await.unwrap(), b"\x00over SSH");
            let connection = sessions.ssh_connection(id).unwrap();
            let (cloned, transport) = sessions.prepare().unwrap();
            clone_shell(
                connection,
                Dimensions {
                    cols: 132,
                    rows: 30,
                },
                transport,
            );
            let Start::Opened { id: clone_id } = sessions.register(cloned).unwrap();
            control(&sessions, clone_id, "ready").await;
            assert_eq!(attempts.load(Ordering::Relaxed), 1);
            sessions
                .input(clone_id, Input::Data(b"separate channel".to_vec()))
                .unwrap();
            assert_eq!(
                sessions.read(clone_id).await.unwrap(),
                b"\x00separate channel"
            );
            sessions.close(id);
            sessions
                .input(clone_id, Input::Data(b"clone stays open".to_vec()))
                .unwrap();
            assert_eq!(
                sessions.read(clone_id).await.unwrap(),
                b"\x00clone stays open"
            );
            sessions.close(clone_id);

            let id = connect("interactive", Auth::Auto);
            banner(&sessions, id).await;
            for (label, answer) in [
                ("Senha do servidor: ", password),
                ("Código OTP: ", "123456"),
            ] {
                let request = control(&sessions, id, "challenge").await;
                assert_eq!(request["prompts"][0]["label"], label);
                assert_eq!(request["prompts"][0]["echo"], false);
                sessions
                    .respond(id, round(&request), vec![answer.into()])
                    .unwrap();
            }
            control(&sessions, id, "ready").await;
            sessions.close(id);

            let path = tempfile::NamedTempFile::new().unwrap();
            std::fs::write(
                path.path(),
                user_key.to_openssh(LineEnding::LF).unwrap().as_bytes(),
            )
            .unwrap();
            let id = connect(
                "fixture",
                Auth::Key {
                    path: path.path().to_str().unwrap().into(),
                    passphrase: String::new(),
                },
            );
            banner(&sessions, id).await;
            control(&sessions, id, "ready").await;
            sessions.close(id);

            let id = connect("guest", Auth::Auto);
            banner(&sessions, id).await;
            control(&sessions, id, "ready").await;
            sessions.close(id);
            assert_eq!(attempts.load(Ordering::Relaxed), 3);

            *host_key.lock().unwrap() =
                PrivateKey::random(&mut safe_rng(), Algorithm::Ed25519).unwrap();
            let id = connect("fixture", Auth::Auto);
            assert_eq!(sessions.read(id).await.unwrap(), b"\x02hostChanged");
            assert_eq!(attempts.load(Ordering::Relaxed), 3);
            assert_eq!(database.fingerprint(&endpoint).unwrap(), Some(expected));
            server_task.abort();
        })
        .await
        .unwrap();
    }
}
