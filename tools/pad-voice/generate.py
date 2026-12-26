"""The pad's recorded voice (SCRBRD-043): every clip in clips.mjs, one mp3 and a table of where each one is.

  node tools/pad-voice/clips.mjs | nice python tools/pad-voice/generate.py MODEL.onnx VOICES.bin

See README.md for the model. Writes apps/web/src/scorer/voice/pad.mp3 and pad.json.
"""
import hashlib, json, os, subprocess, sys, tempfile
import numpy as np, onnxruntime as ort, soundfile as sf
from kokoro_onnx import Kokoro

OUT = os.path.join(os.path.dirname(__file__), "../../apps/web/src/scorer/voice")
MODEL = "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5"
VOICES = "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"
VOICE, SPEED, LANG, SR, KBPS = "bm_george", 1.0, "en-gb", 24000, 24
RMS, PEAK, BETWEEN = .11, .98, .05   # as loud as each other; the quiet between two clips, so neither is heard in the other

for path, want in zip(sys.argv[1:3], (MODEL, VOICES)):
    got = hashlib.sha256(open(path, "rb").read()).hexdigest()
    if got != want: sys.exit(f"{path}: not the file this voice was made with ({got})")
opts = ort.SessionOptions(); opts.intra_op_num_threads = 2
kokoro = Kokoro.from_session(ort.InferenceSession(sys.argv[1], opts, providers=["CPUExecutionProvider"]), sys.argv[2])

# On their own the voice mumbles these two (a speech recogniser hears "the thorn" and "for Aidan"); after a score and
# a pause they are clear.
AFTER = {"for four.": "sixty-two, ", "for eight.": "sixty-two, "}

def clip(text):
    """One piece: trimmed to its words, 10 ms in and out, levelled."""
    a, _ = kokoro.create(AFTER.get(text, "") + text, voice=VOICE, speed=SPEED, lang=LANG)
    if text in AFTER:   # what follows the longest pause
        heard = np.where(np.convolve(np.abs(a), np.ones(240) / 240, "same") > .006)[0]
        a = a[heard[np.argmax(np.diff(heard)) + 1] - int(SR * .015):]
    loud = np.where(np.convolve(np.abs(a), np.ones(240) / 240, "same") > .006)[0]
    a = a[max(0, loud[0] - int(SR * .012)):loud[-1] + int(SR * .05)].copy()
    n = int(SR * .01); a[:n] *= np.linspace(0, 1, n); a[-n:] *= np.linspace(1, 0, n)
    return np.clip(a * (RMS / np.sqrt((a ** 2).mean())), -PEAK, PEAK)

quiet = lambda s: np.zeros(int(SR * s), dtype=np.float32)
# A phone's mp3 decoder may or may not drop the encoder's own few milliseconds at the front, so the file opens with
# a mark: a burst 100 ms in. voice.js finds it, and counts every clip from there.
mark = .8 * np.sign(np.sin(2 * np.pi * 1000 * np.arange(int(SR * .02)) / SR)).astype(np.float32)
parts, table, at = [quiet(.1), mark, quiet(.2)], {}, len(mark) + int(SR * .2)
for text in filter(None, (line.strip() for line in sys.stdin)):
    a = clip(text)
    # In milliseconds from the mark: where it begins, and how long it is.
    table[text] = [round(at / SR * 1000), round(len(a) / SR * 1000)]
    # On whole milliseconds, so that the table is exact.
    a = np.concatenate([a, quiet(BETWEEN)]); a = np.concatenate([a, np.zeros(-len(a) % 24, dtype=np.float32)])
    parts.append(a); at += len(a)

os.makedirs(OUT, exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    sf.write(f"{tmp}/pad.wav", np.concatenate(parts), SR)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", f"{tmp}/pad.wav", "-ac", "1", "-c:a", "libmp3lame", "-b:a", f"{KBPS}k",
                    "-map_metadata", "-1", f"{OUT}/pad.mp3"], check=True)
with open(f"{OUT}/pad.json", "w") as f: json.dump(table, f, separators=(",", ":")); f.write("\n")
print(len(table), "clips,", round(at / SR), "s,", os.path.getsize(f"{OUT}/pad.mp3"), "bytes")
