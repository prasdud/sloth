/// Incremental Server-Sent Events decoder.
///
/// Chunks arrive at arbitrary byte boundaries, so text is buffered until a full
/// line is available. Multi-byte UTF-8 characters are never split because the
/// caller pushes complete `String` chunks produced by `ByteBuffer`.
#[derive(Debug, Default)]
pub struct SseDecoder {
    pending: String,
    data: Vec<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum SseEvent {
    Data(String),
    Done,
}

impl SseDecoder {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, chunk: &str) -> Vec<SseEvent> {
        self.pending.push_str(chunk);

        let mut events = Vec::new();
        while let Some(position) = self.pending.find('\n') {
            let line: String = self.pending.drain(..=position).collect();
            let line = line.trim_end_matches(['\n', '\r']);
            self.handle_line(line, &mut events);
        }
        events
    }

    fn handle_line(&mut self, line: &str, events: &mut Vec<SseEvent>) {
        if line.is_empty() {
            if !self.data.is_empty() {
                let payload = self.data.join("\n");
                self.data.clear();
                if payload.trim() == "[DONE]" {
                    events.push(SseEvent::Done);
                } else {
                    events.push(SseEvent::Data(payload));
                }
            }
            return;
        }

        if let Some(rest) = line.strip_prefix("data:") {
            self.data.push(rest.trim_start().to_string());
        }
        // `event:`, `id:`, `retry:` and `:` comments are irrelevant here.
    }
}

/// Buffers raw bytes and yields only complete UTF-8 text, so a chunk boundary
/// in the middle of a multi-byte character does not corrupt the payload.
#[derive(Debug, Default)]
pub struct ByteBuffer {
    bytes: Vec<u8>,
}

impl ByteBuffer {
    pub fn push(&mut self, chunk: &[u8]) -> String {
        self.bytes.extend_from_slice(chunk);

        match std::str::from_utf8(&self.bytes) {
            Ok(text) => {
                let owned = text.to_string();
                self.bytes.clear();
                owned
            }
            Err(error) => {
                let valid = error.valid_up_to();
                if valid == 0 {
                    return String::new();
                }
                let text = String::from_utf8_lossy(&self.bytes[..valid]).to_string();
                self.bytes.drain(..valid);
                text
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn data_events(decoder: &mut SseDecoder, chunk: &str) -> Vec<String> {
        decoder
            .push(chunk)
            .into_iter()
            .filter_map(|event| match event {
                SseEvent::Data(value) => Some(value),
                SseEvent::Done => None,
            })
            .collect()
    }

    #[test]
    fn decodes_complete_events() {
        let mut decoder = SseDecoder::new();
        let events = decoder.push("data: {\"a\":1}\n\ndata: {\"b\":2}\n\n");
        assert_eq!(
            events,
            vec![
                SseEvent::Data("{\"a\":1}".into()),
                SseEvent::Data("{\"b\":2}".into())
            ]
        );
    }

    #[test]
    fn survives_split_chunks() {
        let mut decoder = SseDecoder::new();
        assert!(decoder.push("data: {\"cho").is_empty());
        assert!(decoder.push("ices\":[]}").is_empty());
        let events = decoder.push("\n\n");
        assert_eq!(events, vec![SseEvent::Data("{\"choices\":[]}".into())]);
    }

    #[test]
    fn handles_crlf_and_comments() {
        let mut decoder = SseDecoder::new();
        let events = decoder.push(": keep-alive\r\nevent: message\r\ndata: hello\r\n\r\n");
        assert_eq!(events, vec![SseEvent::Data("hello".into())]);
    }

    #[test]
    fn joins_multiple_data_lines() {
        let mut decoder = SseDecoder::new();
        let events = decoder.push("data: line one\ndata: line two\n\n");
        assert_eq!(events, vec![SseEvent::Data("line one\nline two".into())]);
    }

    #[test]
    fn reports_done() {
        let mut decoder = SseDecoder::new();
        assert_eq!(decoder.push("data: [DONE]\n\n"), vec![SseEvent::Done]);
    }

    #[test]
    fn buffers_multibyte_characters_across_chunks() {
        let mut buffer = ByteBuffer::default();
        let bytes = "é".as_bytes();

        assert_eq!(buffer.push(&bytes[..1]), "");
        assert_eq!(buffer.push(&bytes[1..]), "é");
    }

    #[test]
    fn emits_only_complete_events_for_incremental_deltas() {
        let mut decoder = SseDecoder::new();
        let mut events = Vec::new();
        for chunk in [
            "data: {\"ch",
            "oices\":[{\"delta\":{\"cont",
            "ent\":\"hello\"}}]}\n\n",
            "data: [DONE]\n\n",
        ] {
            events.extend(decoder.push(chunk));
        }
        assert_eq!(
            events,
            vec![
                SseEvent::Data("{\"choices\":[{\"delta\":{\"content\":\"hello\"}}]}".into()),
                SseEvent::Done
            ]
        );
    }

    #[test]
    fn data_events_extract_from_a_mixed_stream() {
        let mut decoder = SseDecoder::new();
        let values = data_events(&mut decoder, "data: one\n\ndata: two\n\n");
        assert_eq!(values, vec!["one", "two"]);
    }
}

/// Reassembles streamed content deltas into whole lines, so the frontend
/// receives complete JSONL records instead of arbitrary fragments.
#[derive(Debug, Default)]
pub struct LineAssembler {
    buffer: String,
}

impl LineAssembler {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&mut self, delta: &str) -> Result<Vec<String>, String> {
        self.buffer.push_str(delta);

        let mut lines = Vec::new();
        while let Some(position) = self.buffer.find('\n') {
            let line: String = self.buffer.drain(..=position).collect();
            lines.push(line.trim_end_matches(['\n', '\r']).to_string());
        }

        if self.buffer.len() > crate::ai::MAX_LINE_BYTES {
            return Err(format!(
                "the model produced a line longer than {} bytes",
                crate::ai::MAX_LINE_BYTES
            ));
        }

        Ok(lines)
    }

    /// Anything left without a trailing newline at the end of the stream.
    pub fn finish(&mut self) -> Option<String> {
        let remainder = std::mem::take(&mut self.buffer);
        let trimmed = remainder.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    }
}

#[cfg(test)]
mod assembler_tests {
    use super::*;

    #[test]
    fn emits_only_complete_lines() {
        let mut assembler = LineAssembler::new();
        assert!(assembler.push("{\"a\":1}\n{\"b\"").expect("push").len() == 1);
        let lines = assembler.push(":2}\n").expect("push");
        assert_eq!(lines, vec!["{\"b\":2}"]);
        assert_eq!(assembler.finish(), None);
    }

    #[test]
    fn returns_the_trailing_line_at_the_end() {
        let mut assembler = LineAssembler::new();
        assembler.push("partial").expect("push");
        assert_eq!(assembler.finish().as_deref(), Some("partial"));
        assert_eq!(assembler.finish(), None);
    }

    #[test]
    fn rejects_oversized_lines() {
        let mut assembler = LineAssembler::new();
        let long = "x".repeat(crate::ai::MAX_LINE_BYTES + 1);
        assert!(assembler.push(&long).is_err());
    }

    #[test]
    fn tolerates_crlf() {
        let mut assembler = LineAssembler::new();
        let lines = assembler.push("one\r\ntwo\r\n").expect("push");
        assert_eq!(lines, vec!["one", "two"]);
    }
}
