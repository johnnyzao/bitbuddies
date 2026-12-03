use std::{
    collections::VecDeque,
    fs::File,
    io::{self, BufRead, BufReader, Read, Seek, SeekFrom},
    path::Path,
};

const MAX_DECODED_BYTES: u64 = 256 * 1024 * 1024 + 1;
type HistoryParts = (Vec<u8>, Vec<u8>, u64);

pub(super) fn read_parts(path: &Path, prefix: u64, suffix: u64) -> io::Result<HistoryParts> {
    let file = File::open(path)?;
    if path.extension().is_some_and(|ext| ext == "zst") {
        let decoder = ruzstd::decoding::StreamingDecoder::new(file).map_err(io::Error::other)?;
        let input = decoder.take(MAX_DECODED_BYTES);
        return decoded_parts(input, prefix as usize, suffix as usize);
    }
    positional_parts(file, prefix, suffix)
}

const CLAUDE_CHECKPOINT_BYTES: u64 = 8 * 1024 * 1024;
const CLAUDE_CHECKPOINT_ROW: u64 = 8 * 1024 * 1024;

// Reduce old state independently from the displayed history. Scan at most one
// bounded window ahead of the displayed tail, plus the already loaded header.
pub(super) fn claude_checkpoint(
    path: &Path,
    head: &[u8],
    end: u64,
    mut row: impl FnMut(&[u8], u64),
) {
    if end == 0 {
        return;
    }
    let from = end.saturating_sub(CLAUDE_CHECKPOINT_BYTES);
    if from != 0 {
        let mut offset = 0;
        for chunk in head.split_inclusive(|&byte| byte == b'\n') {
            if offset + chunk.len() as u64 > from {
                break;
            }
            if chunk.ends_with(b"\n") {
                row(chunk, offset);
            }
            offset += chunk.len() as u64;
        }
    }
    let Ok(mut file) = File::open(path) else {
        return;
    };
    let mut previous = [b'\n'];
    if from > 0
        && (file.seek(SeekFrom::Start(from - 1)).is_err()
            || file.read_exact(&mut previous).is_err())
    {
        return;
    }
    let mut reader = BufReader::new(file.take(end - from));
    let mut offset = from;
    if previous[0] != b'\n' {
        let Ok(skipped) = reader.skip_until(b'\n') else {
            return;
        };
        offset += skipped as u64;
    }
    let mut line = Vec::new();
    loop {
        line.clear();
        let Ok(size) = (&mut reader)
            .take(CLAUDE_CHECKPOINT_ROW)
            .read_until(b'\n', &mut line)
        else {
            return;
        };
        if size == 0 {
            return;
        }
        if line.ends_with(b"\n") {
            row(&line, offset);
            offset += size as u64;
        } else {
            let Ok(skipped) = reader.skip_until(b'\n') else {
                return;
            };
            offset += (size + skipped) as u64;
        }
    }
}

fn positional_parts(mut file: File, prefix: u64, suffix: u64) -> io::Result<HistoryParts> {
    let tail_at = file.metadata()?.len().saturating_sub(suffix);
    let mut head = Vec::new();
    let mut tail = Vec::new();
    if tail_at == 0 {
        file.take(suffix).read_to_end(&mut tail)?;
        return Ok((head, tail, 0));
    }

    file.by_ref().take(prefix).read_to_end(&mut head)?;
    file.seek(SeekFrom::Start(tail_at - 1))?;
    let mut previous = [0];
    file.read_exact(&mut previous)?;
    let mut buffered = BufReader::new(file);
    let skipped = if previous[0] == b'\n' {
        0
    } else {
        buffered.by_ref().take(suffix).skip_until(b'\n')? as u64
    };
    buffered.take(suffix).read_to_end(&mut tail)?;
    Ok((head, tail, tail_at + skipped))
}

fn decoded_parts(mut input: impl Read, prefix: usize, suffix: usize) -> io::Result<HistoryParts> {
    let mut head = Vec::new();
    let mut tail = VecDeque::new();
    let capacity = suffix.saturating_add(1);
    let mut total = 0u64;
    let mut buf = [0; 64 * 1024];
    loop {
        let count = match input.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        total += count as u64;
        let chunk = &buf[..count];
        head.extend_from_slice(&chunk[..prefix.saturating_sub(head.len()).min(count)]);

        if count >= capacity {
            tail.clear();
            tail.extend(chunk[count - capacity..].iter().copied());
        } else {
            let excess = (tail.len() + count).saturating_sub(capacity);
            tail.drain(..excess);
            tail.extend(chunk.iter().copied());
        }
    }

    let mut start = total.saturating_sub(suffix as u64);
    if start == 0 {
        head.clear();
    } else if tail.pop_front() != Some(b'\n') {
        if let Some(boundary) = tail.iter().position(|byte| *byte == b'\n') {
            let discarded = boundary + 1;
            tail.drain(..discarded);
            start += discarded as u64;
        } else {
            tail.clear();
        }
    }
    Ok((head, tail.into(), start))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offsets_refer_to_original_bytes_across_plain_and_compressed_histories() {
        let path =
            std::env::temp_dir().join(format!("bitbuddies-window-{}", crate::office::unique_id()));
        let compressed = path.with_extension("zst");
        let payload = br#"{"ordinal":0,"name":"wire"}
{"ordinal":1}
{"ordinal":2}
{"ordinal":3}"#;
        std::fs::write(&path, payload).unwrap();
        let packed = ruzstd::encoding::compress_to_vec(
            &payload[..],
            ruzstd::encoding::CompressionLevel::Uncompressed,
        );
        let packed_write = std::fs::write(&compressed, packed);
        let aligned = payload
            .windows(12)
            .position(|bytes| bytes == b"{\"ordinal\":2")
            .unwrap();
        let aligned_len = (payload.len() - aligned) as u64;
        let aligned_plain = read_parts(&path, 12, aligned_len);
        let aligned_zip = read_parts(&compressed, 12, aligned_len);
        let plain = read_parts(&path, 12, 31);
        let archive = read_parts(&compressed, 12, 31);
        let small = read_parts(&compressed, 12, 200);
        let cleanup = (std::fs::remove_file(path), std::fs::remove_file(compressed));
        packed_write.unwrap();
        cleanup.0.unwrap();
        cleanup.1.unwrap();
        let (head, tail, offset) = plain.unwrap();
        assert_eq!(&head, &payload[..12]);
        assert_eq!(tail, &payload[offset as usize..]);
        assert!(tail.starts_with(b"{\"ordinal\":2}"));
        assert_eq!(archive.unwrap(), (head, tail, offset));
        assert_eq!(small.unwrap(), (vec![], payload.to_vec(), 0));
        let expected = (
            payload[..12].to_vec(),
            payload[aligned..].to_vec(),
            aligned as u64,
        );
        assert_eq!(aligned_plain.unwrap(), expected);
        assert_eq!(aligned_zip.unwrap(), expected);
    }

    #[test]
    fn streaming_ring_keeps_exact_bounds_and_ignores_a_single_overlong_line() {
        let rows = b"working transcript\n".repeat(10_000);
        for suffix in [1, 19, 23, 81, 65_565, rows.len(), rows.len() + 1] {
            let (head, tail, at) = decoded_parts(&rows[..], 5, suffix).unwrap();
            let start = rows.len().saturating_sub(suffix);
            let boundary = rows[start..].iter().position(|byte| *byte == b'\n');
            if start == 0 {
                assert!(head.is_empty());
                assert_eq!(tail, rows);
                assert_eq!(at, 0);
            } else {
                let expected = if rows[start - 1] == b'\n' {
                    start
                } else {
                    start + boundary.map_or(0, |index| index + 1)
                };
                assert_eq!(head, &rows[..5]);
                assert_eq!(tail, &rows[expected..]);
                assert_eq!(at as usize, expected);
            }
        }
        let (head, tail, at) = decoded_parts(&b"no break"[..], 2, 4).unwrap();
        assert_eq!((head, tail, at), (b"no".to_vec(), vec![], 4));
    }
}
