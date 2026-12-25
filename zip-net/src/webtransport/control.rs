//! HTTP/3 control streams and the response head of the CONNECT stream.

use quinn::{RecvStream, SendStream};

use super::wire::{
    FRAME_HEADERS, FRAME_SETTINGS, MAX_FRAME, SETTING_CONNECT_PROTOCOL,
    SETTING_ENABLE_WEBTRANSPORT, SETTING_H3_DATAGRAM, SETTING_MAX_SESSIONS, STREAM_CONTROL,
    STREAM_QPACK_DECODER, STREAM_QPACK_ENCODER, decode_headers, encode_frame, encode_settings,
    read_varint,
};

/// Opens the control, QPACK encoder and QPACK decoder streams.
pub(super) async fn open_control(
    connection: &quinn::Connection,
) -> Result<(SendStream, SendStream, SendStream), String> {
    let mut control = connection.open_uni().await.map_err(|e| e.to_string())?;
    control
        .write_all(&[STREAM_CONTROL as u8])
        .await
        .map_err(|e| e.to_string())?;
    let settings = encode_settings(&[
        (SETTING_CONNECT_PROTOCOL, 1),
        (SETTING_H3_DATAGRAM, 1),
        (SETTING_ENABLE_WEBTRANSPORT, 1),
        (SETTING_MAX_SESSIONS, 1),
    ]);
    control
        .write_all(&encode_frame(FRAME_SETTINGS, &settings))
        .await
        .map_err(|e| e.to_string())?;
    let mut encoder = connection.open_uni().await.map_err(|e| e.to_string())?;
    encoder
        .write_all(&[STREAM_QPACK_ENCODER as u8])
        .await
        .map_err(|e| e.to_string())?;
    let mut decoder = connection.open_uni().await.map_err(|e| e.to_string())?;
    decoder
        .write_all(&[STREAM_QPACK_DECODER as u8])
        .await
        .map_err(|e| e.to_string())?;
    Ok((control, encoder, decoder))
}

/// Reads the HEADERS frame of the extended `CONNECT` response.
pub(super) async fn read_response_headers(
    recv: &mut RecvStream,
) -> Result<Vec<(String, String)>, String> {
    loop {
        let Some(kind) = read_varint(recv).await.map_err(|error| error.to_string())? else {
            return Err("the server closed the session stream".to_owned());
        };
        let Some(length) = read_varint(recv).await.map_err(|error| error.to_string())? else {
            return Err("the response headers are truncated".to_owned());
        };
        let length = usize::try_from(length).map_err(|_| "the frame is too large".to_owned())?;
        if length > MAX_FRAME {
            return Err("the response headers are too large".to_owned());
        }
        let mut payload = vec![0u8; length];
        recv.read_exact(&mut payload)
            .await
            .map_err(|error| error.to_string())?;
        if kind == FRAME_HEADERS {
            return decode_headers(&payload);
        }
    }
}
