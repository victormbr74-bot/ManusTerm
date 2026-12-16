use std::{io, time::Duration};

use serde::Deserialize;
use serial2::{CharSize, FlowControl, Parity, SerialPort, StopBits};

use crate::{
    domain::AppResult,
    session::{Input, Transport},
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    pub port: String,
    baud: u32,
    data_bits: u8,
    stop_bits: u8,
    parity: String,
    flow: String,
}

pub fn ports() -> Vec<String> {
    SerialPort::available_ports()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|port| port.into_os_string().into_string().ok())
        .collect()
}

pub async fn start(settings: Settings, transport: Transport) -> AppResult<()> {
    let port = tokio::task::spawn_blocking(move || open(settings))
        .await
        .map_err(|_| "serialOpen")??;
    tokio::task::spawn_blocking(move || run(port, transport));
    Ok(())
}

fn open(settings: Settings) -> Result<SerialPort, &'static str> {
    let path = settings.port.trim();
    let valid_port = if cfg!(windows) {
        path.to_ascii_uppercase()
            .strip_prefix("COM")
            .and_then(|number| number.parse::<u16>().ok())
            .is_some_and(|number| number > 0)
    } else {
        path.starts_with("/dev/") && !path.contains("..")
    };
    if !valid_port
        || path.len() > 240
        || path.chars().any(char::is_control)
        || !(50..=4_000_000).contains(&settings.baud)
    {
        return Err("serialSettings");
    }
    let data = match settings.data_bits {
        5 => CharSize::Bits5,
        6 => CharSize::Bits6,
        7 => CharSize::Bits7,
        8 => CharSize::Bits8,
        _ => return Err("serialSettings"),
    };
    let stop = match settings.stop_bits {
        1 => StopBits::One,
        2 => StopBits::Two,
        _ => return Err("serialSettings"),
    };
    let parity = match settings.parity.as_str() {
        "none" => Parity::None,
        "even" => Parity::Even,
        "odd" => Parity::Odd,
        _ => return Err("serialSettings"),
    };
    let flow = match settings.flow.as_str() {
        "none" => FlowControl::None,
        "hardware" => FlowControl::RtsCts,
        "software" => FlowControl::XonXoff,
        _ => return Err("serialSettings"),
    };
    let mut port = SerialPort::open(path, settings.baud).map_err(|_| "serialOpen")?;
    let mut config = port.get_configuration().map_err(|_| "serialOpen")?;
    config.set_raw();
    config.set_char_size(data);
    config.set_stop_bits(stop);
    config.set_parity(parity);
    config.set_flow_control(flow);
    port.set_configuration(&config)
        .map_err(|_| "serialSettings")?;
    port.set_read_timeout(Duration::from_millis(50))
        .map_err(|_| "serialOpen")?;
    port.set_write_timeout(Duration::from_millis(500))
        .map_err(|_| "serialOpen")?;
    Ok(port)
}

fn run(port: SerialPort, mut transport: Transport) {
    let mut buffer = [0; 4096];
    while !*transport.stop.borrow() {
        match transport.input.try_recv() {
            Ok(Input::Data(data)) => {
                if port.write_all(&data).is_err() {
                    transport.output.fail("serialIo");
                    return;
                }
            }
            Err(tokio::sync::mpsc::error::TryRecvError::Disconnected) => return,
            _ => {}
        }
        match port.read(&mut buffer) {
            Ok(0) => {}
            Ok(size) => {
                if !transport.output.send_blocking(buffer[..size].to_vec()) {
                    return;
                }
            }
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::TimedOut
                        | io::ErrorKind::WouldBlock
                        | io::ErrorKind::Interrupted
                ) => {}
            Err(_) => {
                transport.output.fail("serialIo");
                return;
            }
        }
    }
}
