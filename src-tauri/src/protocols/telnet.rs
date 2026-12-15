use std::time::Duration;

use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
};

use crate::{
    domain::{AppResult, Dimensions, Endpoint},
    session::{Input, Transport},
};

const IAC: u8 = 255;
const DONT: u8 = 254;
const ERASE_CHARACTER: u8 = 247;
const DO: u8 = 253;
const WONT: u8 = 252;
const WILL: u8 = 251;
const SB: u8 = 250;
const SE: u8 = 240;
const ECHO: u8 = 1;
const SGA: u8 = 3;
const NAWS: u8 = 31;

#[derive(Default)]
enum Parse {
    #[default]
    Data,
    Command,
    Option(u8),
    Suboption,
    Subcommand,
}

#[derive(Default)]
struct Telnet {
    state: Parse,
    remote_echo: bool,
    remote_sga: bool,
    local_sga: bool,
    naws: bool,
    after_cr: bool,
}

impl Telnet {
    fn decode(&mut self, input: &[u8], dimensions: Dimensions) -> (Vec<u8>, Vec<u8>) {
        let mut output = Vec::with_capacity(input.len());
        let mut reply = Vec::new();
        for &byte in input {
            self.state = match std::mem::take(&mut self.state) {
                Parse::Data if byte == IAC => Parse::Command,
                Parse::Data => {
                    if !(self.after_cr && byte == 0) {
                        output.push(byte);
                    }
                    self.after_cr = byte == b'\r';
                    Parse::Data
                }
                Parse::Command if byte == IAC => {
                    output.push(IAC);
                    self.after_cr = false;
                    Parse::Data
                }
                Parse::Command if matches!(byte, DO | DONT | WILL | WONT) => Parse::Option(byte),
                Parse::Command if byte == SB => Parse::Suboption,
                Parse::Command => Parse::Data,
                Parse::Option(command) => {
                    self.negotiate(command, byte, dimensions, &mut reply);
                    Parse::Data
                }
                Parse::Suboption if byte == IAC => Parse::Subcommand,
                Parse::Subcommand if byte == SE => Parse::Data,
                Parse::Suboption | Parse::Subcommand => Parse::Suboption,
            };
        }
        (output, reply)
    }

    fn negotiate(&mut self, command: u8, option: u8, dimensions: Dimensions, reply: &mut Vec<u8>) {
        let (enabled, yes, no) = match (command, option) {
            (WILL | WONT, ECHO) => (&mut self.remote_echo, DO, DONT),
            (WILL | WONT, SGA) => (&mut self.remote_sga, DO, DONT),
            (DO | DONT, SGA) => (&mut self.local_sga, WILL, WONT),
            (DO | DONT, NAWS) => (&mut self.naws, WILL, WONT),
            (WILL, _) => {
                reply.extend([IAC, DONT, option]);
                return;
            }
            (DO, _) => {
                reply.extend([IAC, WONT, option]);
                return;
            }
            _ => return,
        };
        let requested = matches!(command, DO | WILL);
        if requested == *enabled {
            return;
        }
        *enabled = requested;
        reply.extend([IAC, if requested { yes } else { no }, option]);
        if requested && command == DO && option == NAWS {
            reply.extend(size_message(dimensions));
        }
    }
}

fn escape_iac(bytes: impl IntoIterator<Item = u8>, target: &mut Vec<u8>) {
    for byte in bytes {
        target.push(byte);
        if byte == IAC {
            target.push(IAC);
        }
    }
}

fn size_message(size: Dimensions) -> Vec<u8> {
    let mut bytes = vec![IAC, SB, NAWS];
    escape_iac(
        size.cols
            .to_be_bytes()
            .into_iter()
            .chain(size.rows.to_be_bytes()),
        &mut bytes,
    );
    bytes.extend([IAC, SE]);
    bytes
}

fn encode(input: &[u8]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(input.len());
    let mut input = input.iter().copied().peekable();
    while let Some(byte) = input.next() {
        escape_iac([byte], &mut bytes);
        if byte == b'\r' && input.peek() != Some(&b'\n') {
            bytes.push(b'\n');
        }
    }
    bytes
}

pub async fn start(
    endpoint: Endpoint,
    mut dimensions: Dimensions,
    transport: Transport,
) -> AppResult<()> {
    let endpoint = endpoint.normalized()?;
    let mut socket = tokio::time::timeout(
        Duration::from_secs(12),
        TcpStream::connect((endpoint.host.as_str(), endpoint.port)),
    )
    .await
    .map_err(|_| "connectionTimeout")?
    .map_err(|_| "telnetConnect")?;
    socket.set_nodelay(true).map_err(|_| "telnetConnect")?;
    let Transport {
        mut input,
        mut stop,
        output,
        ..
    } = transport;
    tokio::spawn(async move {
        let exchange = async {
            let mut telnet = Telnet::default();
            let mut buffer = [0; 8192];
            loop {
                tokio::select! {
                    operation = input.recv() => match operation {
                        Some(Input::Data(data)) => socket.write_all(&encode(&data)).await?,
                        Some(Input::TelnetErase) => socket.write_all(&[IAC, ERASE_CHARACTER]).await?,
                        Some(Input::Resize(size)) => {
                            dimensions = size;
                            if telnet.naws { socket.write_all(&size_message(size)).await?; }
                        },
                        None => break,
                    },
                    count = socket.read(&mut buffer) => {
                        let count = count?;
                        if count == 0 { break; }
                        let (data, reply) = telnet.decode(&buffer[..count], dimensions);
                        if !reply.is_empty() { socket.write_all(&reply).await?; }
                        if !data.is_empty() && !output.send(data).await { break; }
                    }
                }
            }
            Ok::<(), std::io::Error>(())
        };
        tokio::select! {
            _ = stop.changed() => {},
            result = exchange => { if result.is_err() { output.fail("terminalIo"); } },
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::{Sessions, Start};

    #[tokio::test]
    async fn negotiates_fragmented_telnet_over_real_loopback() {
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
            .await
            .unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            let (mut connection, _) = listener.accept().await.unwrap();
            connection.write_all(&[IAC, WILL]).await.unwrap();
            tokio::task::yield_now().await;
            connection
                .write_all(&[ECHO, b'O', b'K', IAC, IAC])
                .await
                .unwrap();
            let mut received = [0; 8];
            connection.read_exact(&mut received).await.unwrap();
            assert_eq!(
                received,
                [IAC, DO, ECHO, b'x', b'\r', b'\n', IAC, ERASE_CHARACTER]
            );
        });
        let sessions = Sessions::default();
        let (live, parts) = sessions.prepare().unwrap();
        start(
            Endpoint {
                host: "127.0.0.1".into(),
                port,
            },
            Dimensions { cols: 80, rows: 24 },
            parts,
        )
        .await
        .unwrap();
        let Start::Opened { id } = sessions.register(live).unwrap();
        tokio::time::timeout(Duration::from_secs(5), async {
            let output = sessions.read(id).await.unwrap();
            assert_eq!(output, [0, b'O', b'K', IAC]);
            sessions.input(id, Input::Data(b"x\r".to_vec())).unwrap();
            sessions.input(id, Input::TelnetErase).unwrap();
            server.await.unwrap();
            assert_eq!(sessions.read(id).await.unwrap(), [1]);
        })
        .await
        .unwrap();
    }
}
