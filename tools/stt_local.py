#!/usr/bin/env python3
# Local speech-to-text for official briefing transcripts (tools/refresh_transcripts.mjs, OSAP_STT_ENGINE=local, the default).
# Runs OpenAI's open Whisper weights (MIT licence) through faster-whisper (MIT) on the machine itself, a GitHub Actions
# runner or a laptop, so no audio leaves it and no paid service or key is needed.
#
# Usage: python3 tools/stt_local.py part000.mp3 [part001.mp3 ...]
# Prints one JSON line per part, in order: {"language", "segments": [{start, end, text, avg_logprob, no_speech_prob,
# compression_ratio}], "model", "engine"}: the same fields as the hosted service's verbose_json, so the same hallucination
# guard (cleanSegments in tools/transcribe_lib.mjs) applies. The model is loaded once for all parts.
# Settings: OSAP_STT_LOCAL_MODEL (default "small"), OSAP_STT_LOCAL_THREADS (default: all cores). Greedy decoding at
# temperature 0 (the same as the hosted request) and the model's own voice-activity filter off, so silence is judged
# by the guard, not hidden. Prints nothing but JSON on stdout; errors go to stderr with a non-zero exit.
import json
import os
import subprocess
import sys


def pcm(path):
    """the part as 16 kHz mono float samples, decoded by the ffmpeg already used to cut it (not PyAV, whose versions drift)"""
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-i", path, "-ac", "1", "-ar", "16000",
                          "-f", "s16le", "-"], check=True, stdout=subprocess.PIPE, timeout=600).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0


def main(paths):
    from faster_whisper import WhisperModel
    import faster_whisper

    name = os.environ.get("OSAP_STT_LOCAL_MODEL") or "small"
    threads = int(os.environ.get("OSAP_STT_LOCAL_THREADS") or 0)
    model = WhisperModel(name, device="cpu", compute_type="int8", cpu_threads=threads)
    engine = "faster-whisper " + faster_whisper.__version__
    for p in paths:
        segs, info = model.transcribe(pcm(p), beam_size=1, temperature=0.0, condition_on_previous_text=False, vad_filter=False)
        out = []
        for s in segs:
            out.append({"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text,
                        "avg_logprob": round(s.avg_logprob, 4), "no_speech_prob": round(s.no_speech_prob, 4),
                        "compression_ratio": round(s.compression_ratio, 4)})
        print(json.dumps({"language": info.language or "", "segments": out, "model": "whisper-" + name, "compute": "int8 on CPU",
                          "engine": engine}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("usage: stt_local.py audio.mp3 [more.mp3 ...]", file=sys.stderr)
        sys.exit(2)
    main(sys.argv[1:])
