#!/usr/bin/env python3
"""
scripts/tts.py - TTS router: delegates to tts_kokoro.py or tts_piper.py

Usage:
  python scripts/tts.py --text "Hello" --language en-us --output /path/out.wav
  python scripts/tts.py --text "Namaste" --language hi --output /path/out.wav

Language → Engine routing:
  en-us / en-gb  →  Kokoro-82M  (fast, high quality, no espeak-ng needed)
  es / hi / ta / te / kn / ml / bn / gu / mr / pa  →  Piper
"""

import argparse
import sys
import os
import subprocess
from pathlib import Path

SCRIPT_DIR = Path(__file__).parent

# Language code → (engine, default_voice, extra_args)
LANGUAGE_ROUTING = {
    'en-us': ('kokoro', 'af_heart',              ['--lang', 'en-us']),
    'en-gb': ('kokoro', 'bf_emma',               ['--lang', 'en-gb']),
    'es':    ('piper',  'es_ES-mls-medium',       []),
    'hi':    ('piper',  'hi_IN-deepika-medium',   []),
    'ta':    ('piper',  'ta_IN-',                 []),   # user must supply matching .onnx
    'te':    ('piper',  'te_IN-',                 []),
    'kn':    ('piper',  'kn_IN-',                 []),
    'ml':    ('piper',  'ml_IN-',                 []),
    'bn':    ('piper',  'bn_IN-',                 []),
    'gu':    ('piper',  'gu_IN-',                 []),
    'mr':    ('piper',  'mr_IN-',                 []),
    'pa':    ('piper',  'pa_IN-',                 []),
}

ENGINE_SCRIPTS = {
    'kokoro': str(SCRIPT_DIR / 'tts_kokoro.py'),
    'piper':  str(SCRIPT_DIR / 'tts_piper.py'),
}


def parse_args():
    p = argparse.ArgumentParser()
    p.add_argument('--text', required=True)
    p.add_argument('--language', default='en-us', help='Language code (e.g. en-us, hi, ta, es)')
    p.add_argument('--voice', default=None, help='Override default voice for the selected engine')
    p.add_argument('--output', required=True)
    p.add_argument('--speed', default='1.0')
    return p.parse_args()


def main():
    args = parse_args()
    lang = args.language.lower().strip()

    if lang not in LANGUAGE_ROUTING:
        # Unknown language — try piper with voice as-is
        engine = 'piper'
        default_voice = lang
        extra = []
    else:
        engine, default_voice, extra = LANGUAGE_ROUTING[lang]

    voice = args.voice or default_voice
    script = ENGINE_SCRIPTS[engine]

    cmd = [sys.executable, script, '--text', args.text, '--voice', voice, '--output', args.output]
    cmd += extra

    if engine == 'kokoro':
        cmd += ['--speed', args.speed]

    result = subprocess.run(cmd)
    sys.exit(result.returncode)


if __name__ == '__main__':
    main()
