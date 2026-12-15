use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex, OnceLock, Weak,
        atomic::{AtomicU32, Ordering},
    },
    time::Duration,
};

use serde::Serialize;
use tokio::sync::{Mutex as AsyncMutex, OwnedSemaphorePermit, Semaphore, mpsc, oneshot, watch};
use zeroize::Zeroizing;

use crate::domain::{AppResult, Dimensions};
use crate::protocols::ssh::Connection;

pub enum Input {
    Data(Vec<u8>),
    TelnetErase,
    Resize(Dimensions),
}

pub struct Transport {
    pub input: mpsc::Receiver<Input>,
    pub stop: watch::Receiver<bool>,
    pub output: Output,
    pub ssh: Arc<OnceLock<Weak<Connection>>>,
}

#[derive(Clone)]
pub struct Output {
    frames: mpsc::Sender<Frame>,
    error: Arc<Mutex<Option<&'static str>>>,
    request: Arc<Mutex<Option<Pending>>>,
    next_request: Arc<AtomicU32>,
}

enum Frame {
    Bytes(Vec<u8>),
    Control(Vec<u8>),
}

struct Reader {
    frames: mpsc::Receiver<Frame>,
    pending: Option<Frame>,
}

#[derive(Serialize)]
pub struct Prompt {
    pub label: String,
    pub echo: bool,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Control {
    LegacyCompatibility,
    Trust {
        fingerprint: String,
    },
    Challenge {
        password: bool,
        name: String,
        instructions: String,
        prompts: Vec<Prompt>,
    },
    Ready,
}

type Answers = Zeroizing<Vec<String>>;
struct Pending {
    round: u32,
    count: usize,
    reply: oneshot::Sender<Answers>,
}

impl Output {
    pub async fn send(&self, bytes: Vec<u8>) -> bool {
        self.frames.send(Frame::Bytes(bytes)).await.is_ok()
    }

    pub fn send_blocking(&self, bytes: Vec<u8>) -> bool {
        self.frames.blocking_send(Frame::Bytes(bytes)).is_ok()
    }

    async fn control(&self, round: u32, message: Control) -> AppResult<()> {
        #[derive(Serialize)]
        struct Packet {
            round: u32,
            #[serde(flatten)]
            message: Control,
        }
        let mut bytes = vec![4];
        serde_json::to_writer(&mut bytes, &Packet { round, message }).map_err(|_| "terminalIo")?;
        self.frames
            .send(Frame::Control(bytes))
            .await
            .map_err(|_| "sessionClosed".into())
    }

    pub async fn ready(&self) -> AppResult<()> {
        self.control(0, Control::Ready).await
    }

    pub async fn request(&self, message: Control, count: usize) -> AppResult<Answers> {
        let round = self.next_request.fetch_add(1, Ordering::Relaxed);
        let (reply, receiver) = oneshot::channel();
        *self.request.lock().expect("session request lock") = Some(Pending {
            round,
            count,
            reply,
        });
        let result = async {
            self.control(round, message).await?;
            tokio::time::timeout(Duration::from_secs(120), receiver)
                .await
                .map_err(|_| "sshPromptTimeout")?
                .map_err(|_| "sessionClosed".into())
        }
        .await;
        self.request.lock().expect("session request lock").take();
        result
    }

    pub fn fail(&self, code: &'static str) {
        *self.error.lock().expect("terminal error lock") = Some(code);
    }
}

pub struct Live {
    input: mpsc::Sender<Input>,
    stop: watch::Sender<bool>,
    output: AsyncMutex<Reader>,
    error: Arc<Mutex<Option<&'static str>>>,
    request: Arc<Mutex<Option<Pending>>>,
    ssh: Arc<OnceLock<Weak<Connection>>>,
    _slot: OwnedSemaphorePermit,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Start {
    Opened { id: u32 },
}

pub struct Sessions {
    inner: Mutex<HashMap<u32, Arc<Live>>>,
    next: AtomicU32,
    slots: Arc<Semaphore>,
}

impl Default for Sessions {
    fn default() -> Self {
        Self {
            inner: Mutex::default(),
            next: AtomicU32::new(1),
            slots: Arc::new(Semaphore::new(32)),
        }
    }
}

impl Sessions {
    pub fn prepare(&self) -> AppResult<(Live, Transport)> {
        let slot = self
            .slots
            .clone()
            .try_acquire_owned()
            .map_err(|_| "sessionLimit")?;
        let (input_tx, input_rx) = mpsc::channel(16);
        let (output_tx, output_rx) = mpsc::channel(16);
        let (stop_tx, stop_rx) = watch::channel(false);
        let error = Arc::new(Mutex::new(None));
        let request = Arc::new(Mutex::new(None));
        let ssh = Arc::new(OnceLock::new());
        let live = Live {
            input: input_tx,
            stop: stop_tx,
            output: AsyncMutex::new(Reader {
                frames: output_rx,
                pending: None,
            }),
            error: error.clone(),
            request: request.clone(),
            ssh: ssh.clone(),
            _slot: slot,
        };
        let transport = Transport {
            input: input_rx,
            stop: stop_rx,
            output: Output {
                frames: output_tx,
                error,
                request,
                next_request: Arc::new(AtomicU32::new(1)),
            },
            ssh,
        };
        Ok((live, transport))
    }

    pub fn register(&self, live: Live) -> AppResult<Start> {
        let mut sessions = self.inner.lock().expect("session map lock");
        if self.slots.is_closed() {
            live.stop.send_replace(true);
            return Err("sessionClosed".into());
        }
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        sessions.insert(id, Arc::new(live));
        Ok(Start::Opened { id })
    }

    pub fn close(&self, id: u32) {
        if let Some(session) = self.inner.lock().expect("session map lock").remove(&id) {
            session.stop.send_replace(true);
        }
    }

    pub fn close_all(&self) {
        let mut sessions = self.inner.lock().expect("session map lock");
        self.slots.close();
        for (_, session) in sessions.drain() {
            session.stop.send_replace(true);
        }
    }

    fn get(&self, id: u32) -> Option<Arc<Live>> {
        self.inner
            .lock()
            .expect("session map lock")
            .get(&id)
            .cloned()
    }

    pub fn ssh_connection(&self, id: u32) -> AppResult<Arc<Connection>> {
        let session = self.get(id).ok_or("sessionClosed")?;
        session
            .ssh
            .get()
            .and_then(Weak::upgrade)
            .ok_or_else(|| "sshCloneUnavailable".into())
    }

    pub fn contains(&self, id: u32) -> bool {
        self.get(id).is_some()
    }

    pub fn input(&self, id: u32, command: Input) -> AppResult<()> {
        let session = self.get(id).ok_or("sessionClosed")?;
        session
            .input
            .try_send(command)
            .map_err(|error| match error {
                mpsc::error::TrySendError::Full(_) => "terminalBusy".into(),
                mpsc::error::TrySendError::Closed(_) => "sessionClosed".into(),
            })
    }

    pub fn respond(&self, id: u32, round: u32, answers: Vec<String>) -> AppResult<()> {
        let answers = Zeroizing::new(answers);
        let session = self.get(id).ok_or("sessionClosed")?;
        let mut request = session.request.lock().expect("session request lock");
        if !request.as_ref().is_some_and(|pending| {
            pending.round == round
                && pending.count == answers.len()
                && answers.iter().all(|answer| answer.len() <= 4096)
        }) {
            return Err("sshResponse".into());
        }
        request
            .take()
            .expect("pending SSH request")
            .reply
            .send(answers)
            .map_err(|_| "sessionClosed".into())
    }

    pub async fn read(&self, id: u32) -> AppResult<Vec<u8>> {
        let Some(session) = self.get(id) else {
            return Ok(vec![1]);
        };
        let mut stop = session.stop.subscribe();
        if *stop.borrow() {
            return Ok(vec![1]);
        }
        let mut receiver = session.output.try_lock().map_err(|_| "readInProgress")?;
        let first = if let Some(first) = receiver.pending.take() {
            Some(first)
        } else {
            tokio::select! {
                _ = stop.changed() => return Ok(vec![1]),
                result = tokio::time::timeout(Duration::from_secs(10), receiver.frames.recv()) => {
                    match result { Ok(value) => value, Err(_) => return Ok(vec![3]) }
                },
            }
        };
        if let Some(frame) = first {
            let first = match frame {
                Frame::Control(packet) => return Ok(packet),
                Frame::Bytes(bytes) => bytes,
            };
            let mut packet = Vec::with_capacity(1 + first.len());
            packet.push(0);
            packet.extend(first);
            for _ in 0..3 {
                match receiver.frames.try_recv() {
                    Ok(Frame::Bytes(bytes)) => packet.extend(bytes),
                    Ok(control) => {
                        receiver.pending = Some(control);
                        break;
                    }
                    Err(_) => break,
                }
            }
            return Ok(packet);
        }
        self.close(id);
        let error = *session.error.lock().expect("terminal error lock");
        Ok(match error {
            Some(code) => [b"\x02", code.as_bytes()].concat(),
            None => vec![1],
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn merges_output_and_cancellation_releases_pending_read() {
        let sessions = Sessions::default();
        let (live, pipe) = sessions.prepare().unwrap();
        let Start::Opened { id } = sessions.register(live).unwrap();
        assert!(pipe.output.send(vec![255, 1]).await);
        assert!(pipe.output.send(vec![2]).await);
        assert_eq!(sessions.read(id).await.unwrap(), vec![0, 255, 1, 2]);
        let cancel = async {
            tokio::task::yield_now().await;
            sessions.close(id);
        };
        let (result, _) = tokio::join!(sessions.read(id), cancel);
        assert_eq!(result.unwrap(), vec![1]);
    }
}
