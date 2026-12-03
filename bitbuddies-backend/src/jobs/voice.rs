use super::{
    files::{PrivateDirectory, decode},
    process::run,
};
use crate::{
    config::{executable, setting, setting_os},
    sources::read_json,
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};

const AUDIO_MAX: usize = 12 * 1024 * 1024;
pub const AUDIO_BODY: usize = AUDIO_MAX * 4 / 3 + 16_384;

pub(super) struct Recording {
    bytes: Vec<u8>,
    mime: String,
    input_format: &'static str,
}

impl Recording {
    pub fn read(value: &Value) -> Result<Self, &'static str> {
        let mime = value["type"].as_str().ok_or("invalid audio format")?;
        let input_format = match mime.split(';').next().unwrap_or("").trim() {
            "audio/webm" | "audio/x-matroska" => "matroska",
            "audio/mp4" | "audio/m4a" | "audio/x-m4a" => "mov",
            "audio/ogg" => "ogg",
            "audio/wav" | "audio/wave" => "wav",
            "audio/mpeg" => "mp3",
            _ => return Err("invalid audio format"),
        };
        Ok(Self {
            bytes: decode(value, 64, AUDIO_MAX).ok_or("invalid audio")?,
            mime: mime.into(),
            input_format,
        })
    }

    pub fn handoff(&self, id: String) -> Value {
        json!({"id":id,"type":self.mime,"data":STANDARD.encode(&self.bytes)})
    }
}

pub(super) struct Transcript {
    pub text: String,
    pub lang: String,
}

impl Transcript {
    fn from_whisper(value: &Value) -> Self {
        let mut buffer = String::new();
        if let Some(segments) = value["transcription"].as_array() {
            for segment in segments.iter().filter_map(|row| row["text"].as_str()) {
                if !buffer.is_empty() {
                    buffer.push(' ');
                }
                buffer.push_str(segment);
            }
        }
        for marker in [
            "[BLANK_AUDIO]",
            "[MUSIC]",
            "[SILENCE]",
            "(m\u{00fa}sica)",
            "(music)",
            "(silence)",
        ] {
            buffer = buffer.replace(marker, "");
        }
        let text = buffer
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(20_000)
            .collect();
        Self {
            text,
            lang: value["result"]["language"]
                .as_str()
                .unwrap_or_default()
                .into(),
        }
    }

    pub fn fields(&self) -> Value {
        json!({"text":self.text,"lang":self.lang})
    }
}

#[derive(Clone)]
pub struct Whisper {
    bin: PathBuf,
    ffmpeg: PathBuf,
    model: PathBuf,
    langs: Vec<String>,
}

impl Whisper {
    pub fn find(home: &Path) -> Option<Self> {
        let model_dirs = [
            home.join(".local/share/whisper"),
            home.join(".whisper"),
            "/opt/homebrew/share/whisper-cpp".into(),
            "/usr/local/share/whisper-cpp".into(),
        ];
        let model = setting_os("BITBUDDIES_WHISPER_MODEL")
            .map(PathBuf::from)
            .filter(|path| path.is_file())
            .or_else(|| {
                [
                    "large-v3-turbo",
                    "large-v3",
                    "medium",
                    "small",
                    "base",
                    "tiny",
                ]
                .into_iter()
                .flat_map(|tier| {
                    model_dirs
                        .iter()
                        .map(move |dir| dir.join(format!("ggml-{tier}.bin")))
                })
                .find(|path| path.is_file())
            })?;
        let configured = setting("BITBUDDIES_DICTATION_LANGS").unwrap_or_default();
        let langs: Vec<_> = configured
            .split(',')
            .map(|lang| lang.trim().to_ascii_lowercase())
            .filter(|lang| {
                (2..=3).contains(&lang.len()) && lang.bytes().all(|b| b.is_ascii_lowercase())
            })
            .collect();
        Some(Self {
            bin: executable("BITBUDDIES_WHISPER_BIN", "whisper-cli")?,
            ffmpeg: executable("BITBUDDIES_FFMPEG_BIN", "ffmpeg")?,
            model,
            langs: if langs.is_empty() {
                vec!["pt".into(), "en".into()]
            } else {
                langs
            },
        })
    }

    pub(super) async fn transcribe(
        &self,
        root: &Path,
        recording: Recording,
    ) -> Result<Transcript, &'static str> {
        let scratch = PrivateDirectory::create(root).map_err(|_| "dictation folder unavailable")?;
        let input = scratch
            .write("audio.in", &recording.bytes)
            .map_err(|_| "could not save temporary audio")?;
        let format = recording.input_format;
        drop(recording);
        let wav = scratch.path("audio.wav");
        let mut convert = super::process::child(&self.ffmpeg);
        convert
            .args([
                "-nostdin",
                "-loglevel",
                "error",
                "-protocol_whitelist",
                "file,pipe",
                "-f",
                format,
                "-i",
            ])
            .arg(input)
            .args(["-t", "180", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le"])
            .arg(&wav);
        if !run(convert, Duration::from_secs(30)).await {
            return Err("could not convert audio");
        }
        let detected = self.recognize(&scratch, &wav, "auto").await?;
        let outside = !detected.text.is_empty()
            && !detected.lang.is_empty()
            && !self.langs.contains(&detected.lang);
        let Some(preferred) = self.langs.first().filter(|_| outside) else {
            return Ok(detected);
        };
        let mut fallback = self.recognize(&scratch, &wav, preferred).await?;
        fallback.lang.clone_from(preferred);
        Ok(fallback)
    }

    async fn recognize(
        &self,
        scratch: &PrivateDirectory,
        wav: &Path,
        lang: &str,
    ) -> Result<Transcript, &'static str> {
        let prefix = scratch.path(&format!("out-{lang}"));
        let mut recognize = super::process::child(&self.bin);
        recognize
            .arg("-m")
            .arg(&self.model)
            .args(["-l", lang, "-f"])
            .arg(wav)
            .args(["-nt", "-np", "-oj", "-of"])
            .arg(&prefix);
        if !run(recognize, Duration::from_secs(120)).await {
            return Err("Whisper did not finish transcription");
        }
        let result = read_json(&prefix.with_extension("json"), 2 * 1024 * 1024)
            .ok_or("transcription unavailable")?;
        Ok(Transcript::from_whisper(&result))
    }
}

pub(crate) async fn transcribe_host(
    whisper: &Whisper,
    root: &Path,
    job: &Value,
) -> Result<Value, &'static str> {
    let voice = whisper.transcribe(root, Recording::read(job)?).await?;
    Ok(voice.fields())
}
