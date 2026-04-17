import os
import sys
import json

# Redirect HF cache to AppData\Local on Windows to avoid dot-folder creation issues
if sys.platform == "win32":
    hf_home = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "huggingface")
    os.environ.setdefault("HF_HOME", hf_home)

from faster_whisper import WhisperModel

video_path = sys.argv[1]

model = WhisperModel("base", compute_type="int8")

segments, info = model.transcribe(video_path)

result = []

for segment in segments:
    result.append({
        "start": segment.start,
        "end": segment.end,
        "text": segment.text.strip()
    })

print(json.dumps(result))
