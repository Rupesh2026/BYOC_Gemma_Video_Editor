#!/usr/bin/env python3
"""
scripts/tts_kokoro.py - TTS via Kokoro-82M (ONNX runtime)

Setup (one-time):
  pip install kokoro-onnx soundfile
  Download kokoro-v1.0.onnx and voices-v1.0.bin from:
  https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files
  Place both files in scripts/kokoro/

Supported voices (English only - no espeak-ng needed):
  American female : af_heart, af_bella, af_sarah, af_sky, af_nova, af_alloy, af_jessica, af_river
  American male   : am_adam, am_michael, am_echo, am_eric, am_liam, am_onyx
  British female  : bf_emma, bf_isabella, bf_alice, bf_lily
  British male    : bm_george, bm_lewis, bm_daniel, bm_fable
"""

import argparse
import json
import sys
import os
from pathlib import Path


def parse_args():
    p = argparse.ArgumentParser()
    p.add_argument('--text', required=True)
    p.add_argument('--voice', default='af_heart', help='Kokoro voice ID')
    p.add_argument('--lang', default='en-us', help='Language code: en-us or en-gb')
    p.add_argument('--output', required=True, help='Output WAV path')
    p.add_argument('--kokoro-dir', default=None, help='Directory containing .onnx and .bin files')
    p.add_argument('--speed', type=float, default=1.0)
    return p.parse_args()


def emit_progress(pct: int):
    print(f'PROGRESS {json.dumps({"percent": pct})}', file=sys.stderr, flush=True)


def check_model_files(kokoro_dir: str) -> tuple[str, str]:
    model_path = str(Path(kokoro_dir) / 'kokoro-v1.0.onnx')
    voices_path = str(Path(kokoro_dir) / 'voices-v1.0.bin')

    missing = []
    if not os.path.exists(model_path):
        missing.append('kokoro-v1.0.onnx')
    if not os.path.exists(voices_path):
        missing.append('voices-v1.0.bin')

    if missing:
        raise FileNotFoundError(
            f"Kokoro model files missing in {kokoro_dir}: {', '.join(missing)}\n"
            "Download from: https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files\n"
            f"Place both files in: {kokoro_dir}"
        )
    return model_path, voices_path


def main():
    args = parse_args()
    kokoro_dir = args.kokoro_dir or str(Path(__file__).parent / 'kokoro')

    try:
        emit_progress(5)
        model_path, voices_path = check_model_files(kokoro_dir)

        emit_progress(10)
        try:
            from kokoro_onnx import Kokoro
        except ImportError:
            raise RuntimeError(
                "kokoro-onnx not installed. Run: pip install kokoro-onnx soundfile"
            )

        emit_progress(20)
        kokoro = Kokoro(model_path, voices_path)
        emit_progress(40)

        samples, sample_rate = kokoro.create(
            args.text,
            voice=args.voice,
            speed=args.speed,
            lang=args.lang,
        )
        emit_progress(80)

        os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)

        try:
            import soundfile as sf
        except ImportError:
            raise RuntimeError("soundfile not installed. Run: pip install soundfile")

        sf.write(args.output, samples, sample_rate)
        emit_progress(100)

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
