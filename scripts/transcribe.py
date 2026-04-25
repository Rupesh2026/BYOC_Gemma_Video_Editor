import argparse
import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path

# Redirect HF cache to AppData\Local on Windows to avoid dot-folder creation issues
if sys.platform == "win32":
    hf_home = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "huggingface")
    os.environ.setdefault("HF_HOME", hf_home)

from faster_whisper import WhisperModel


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("video_path")
    parser.add_argument("--mode", choices=["TURBO", "SILENT"], default="TURBO")
    parser.add_argument("--model", default="tiny")
    parser.add_argument("--chunk-seconds", type=int, default=300)
    return parser.parse_args()


def probe_duration(video_path: str) -> float:
    result = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            video_path,
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    return float(result.stdout.strip())


def extract_chunk(video_path: str, start: float, duration: float, output_path: str) -> None:
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-ss",
            f"{start:.3f}",
            "-t",
            f"{duration:.3f}",
            "-i",
            video_path,
            "-vn",
            "-acodec",
            "pcm_s16le",
            "-ar",
            "16000",
            "-ac",
            "1",
            output_path,
            "-y",
        ],
        check=True,
        capture_output=True,
        text=True,
    )


def emit_progress(chunk_index: int, total_chunks: int, seconds_processed: float, total_seconds: float, model_name: str) -> None:
    payload = {
        "chunk": chunk_index,
        "totalChunks": total_chunks,
        "secondsProcessed": round(seconds_processed, 3),
        "totalSeconds": round(total_seconds, 3),
        "model": model_name,
    }
    print(f"PROGRESS {json.dumps(payload)}", file=sys.stderr, flush=True)


def main() -> None:
    args = parse_args()
    video_path = args.video_path
    total_seconds = probe_duration(video_path)
    total_chunks = max(1, math.ceil(total_seconds / args.chunk_seconds))

    beam_size = 1 if args.mode == "TURBO" else 5
    model = WhisperModel(args.model, compute_type="int8")

    results = []

    with tempfile.TemporaryDirectory(prefix="transcribe_chunks_") as temp_dir:
        for chunk_index in range(total_chunks):
            start = chunk_index * args.chunk_seconds
            duration = min(args.chunk_seconds, total_seconds - start)
            chunk_path = str(Path(temp_dir) / f"chunk_{chunk_index}.wav")

            extract_chunk(video_path, start, duration, chunk_path)
            emit_progress(chunk_index + 1, total_chunks, start + duration, total_seconds, args.model)

            segments, _info = model.transcribe(
                chunk_path,
                beam_size=beam_size,
                vad_filter=True,
                word_timestamps=True,
            )

            for segment in segments:
                words = []
                if segment.words:
                    words = [
                        {
                            "word": w.word,
                            "start": round(w.start + start, 3),
                            "end": round(w.end + start, 3),
                        }
                        for w in segment.words
                    ]
                results.append({
                    "start": round(segment.start + start, 3),
                    "end": round(segment.end + start, 3),
                    "text": segment.text.strip(),
                    "words": words,
                })

    print(json.dumps(results))


if __name__ == "__main__":
    main()
