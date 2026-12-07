use crate::api::{ApiError, error};
use axum::http::StatusCode;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

// Bytes the office can hold for a native image turn, not an engine or subscription limit.
pub(super) const MAX_BYTES: usize = crate::codex_workspace::MAX_SESSION_FILE_BYTES;
pub(crate) const BODY_LIMIT: usize = MAX_BYTES.div_ceil(3) * 4 + 256 * 1024;

pub(crate) struct Image {
    pub(crate) extension: &'static str,
    mime: &'static str,
    pub(crate) data: String,
}

impl Image {
    pub(crate) fn acp(self) -> Value {
        json!({"type":"image","mimeType":self.mime,"data":self.data})
    }

    pub(crate) fn transport(self) -> Value {
        json!({"mime":self.mime,"data":self.data})
    }
}

pub(crate) fn parse(value: Option<&Value>) -> Result<Vec<Image>, ApiError> {
    let invalid = || error(StatusCode::UNPROCESSABLE_ENTITY, "Invalid chat images.");
    let Some(value) = value else { return Ok(Vec::new()) };
    let files = value.as_array().ok_or_else(invalid)?;
    let mut remaining = MAX_BYTES;
    files.iter().map(|file| {
        let encoded = file["data"].as_str().filter(|data| data.len() <= remaining.div_ceil(3) * 4).ok_or_else(too_large)?;
        let bytes = STANDARD.decode(encoded).map_err(|_| invalid())?;
        remaining = remaining.checked_sub(bytes.len()).ok_or_else(too_large)?;
        let (mime, extension) = match file["mime"].as_str() {
            Some("image/png") if bytes.len() >= 45 && bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
                && bytes.ends_with(b"\0\0\0\0IEND\xaeB\x60\x82") => ("image/png", "png"),
            Some("image/jpeg") if bytes.len() >= 8 && bytes.starts_with(b"\xff\xd8\xff") && bytes.ends_with(b"\xff\xd9") => ("image/jpeg", "jpg"),
            Some("image/gif") if bytes.len() >= 14 && (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a"))
                && bytes.ends_with(b";") => ("image/gif", "gif"),
            Some("image/webp") if bytes.len() >= 20 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP"
                && matches!(&bytes[12..16], b"VP8 " | b"VP8L" | b"VP8X")
                && u32::from_le_bytes(bytes[4..8].try_into().expect("RIFF size")) as usize == bytes.len() - 8 => ("image/webp", "webp"),
            _ => return Err(invalid()),
        };
        Ok(Image { extension, mime, data: encoded.to_owned() })
    }).collect()
}

pub(crate) fn too_large() -> ApiError {
    error(StatusCode::PAYLOAD_TOO_LARGE, "These images are too large to send through BitBuddies.")
}
