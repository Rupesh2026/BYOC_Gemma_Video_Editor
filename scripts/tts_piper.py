#!/usr/bin/env python3
"""
scripts/tts_piper.py - TTS via piper-tts (ONNX runtime)

Setup (one-time):
  pip install piper-tts
  Download voice models from: https://huggingface.co/rhasspy/piper-voices
  Place <voice>.onnx + <voice>.onnx.json in scripts/voices/

Confirmed Indic voice models (download manually):
  Hindi    : hi_IN-deepika-medium.onnx
  Spanish  : es_ES-mls-medium.onnx

Other Indic languages may have community voice models — check:
  https://huggingface.co/rhasspy/piper-voices
"""

import argparse
import json
import sys
import os
import subprocess
from pathlib import Path


def parse_args():
    p = argparse.ArgumentParser()
    p.add_argument('--text', required=True)
    p.add_argument('--voice', required=True, help='Piper voice name (e.g. hi_IN-deepika-medium)')
    p.add_argument('--output', required=True, help='Output WAV path')
    p.add_argument('--voices-dir', default=None, help='Directory containing .onnx files')
    return p.parse_args()


def emit_progress(pct: int):
    print(f'PROGRESS {json.dumps({"percent": pct})}', file=sys.stderr, flush=True)


def find_voice_model(voices_dir: str, voice: str) -> str:
    candidates = [
        Path(voices_dir) / f'{voice}.onnx',
        Path(voices_dir) / voice / f'{voice}.onnx',
    ]
    for c in candidates:
        if c.exists():
            return str(c)
    raise FileNotFoundError(
        f"Voice model '{voice}.onnx' not found in {voices_dir}.\n"
        "Download from: https://huggingface.co/rhasspy/piper-voices\n"
        f"Place both .onnx and .onnx.json files in: {voices_dir}"
    )


def synthesize(text: str, model_path: str, output_path: str):
    emit_progress(20)
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    emit_progress(30)

    # piper-tts is a Python package; use `python -m piper` (works on all platforms)
    cmd = [sys.executable, '-m', 'piper',
           '--model', model_path,
           '--output_file', output_path]
    proc = subprocess.run(cmd, input=text.encode('utf-8'), capture_output=True)
    emit_progress(90)

    if proc.returncode != 0:
        stderr_out = proc.stderr.decode('utf-8', errors='replace')
        stdout_out = proc.stdout.decode('utf-8', errors='replace')
        combined = (stderr_out + stdout_out).strip()
        if 'No module named' in combined or 'not installed' in combined.lower():
            raise RuntimeError("piper-tts not installed. Run: pip install piper-tts")
        raise RuntimeError(f"piper failed (exit {proc.returncode}): {combined[-600:]}")

    emit_progress(100)


def main():
    args = parse_args()
    voices_dir = args.voices_dir or str(Path(__file__).parent / 'voices')

    try:
        emit_progress(5)
        model_path = find_voice_model(voices_dir, args.voice)
        synthesize(args.text, model_path, args.output)
        print(json.dumps({'output': args.output}))

    except FileNotFoundError as e:
        print(f'ERROR: {e}', file=sys.stderr, flush=True)
        sys.exit(1)
    except RuntimeError as e:
        print(f'ERROR: {e}', file=sys.stderr, flush=True)
        sys.exit(1)
    except Exception as e:
        print(f'ERROR: {e}', file=sys.stderr, flush=True)
        sys.exit(1)


if __name__ == '__main__':
    main()
