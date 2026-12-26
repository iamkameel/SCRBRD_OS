# The pad's recorded voice (SCRBRD-043)

What the talking pad says ("Four. Sixty-two for two.") is played from
recordings of our own, so it does not depend on the phone having a voice.
Kameel chose the voice on 26 December 2026 from two samples.

- `clips.mjs`: every recording, by its words. **No name is ever in it.**
- `generate.py`: makes `apps/web/src/scorer/voice/pad.mp3` (one mono file) and
  `pad.json` (where each recording is in it, in milliseconds from the file's
  opening mark). Both are committed; the model is not.
- `apps/web/src/scorer/voiceClips.js` joins the pieces; `ballTalk.js` is the
  only source of the words. `apps/web/test/voice-clips.test.mjs` fails when the
  pad can say something that has no recording.

## The model

Kokoro v1.0 (hexgrad/Kokoro-82M, Apache 2.0), as ONNX, voice `bm_george`,
language `en-gb`, speed 1.0. From the release `model-files-v1.0` of
github.com/thewh1teagle/kokoro-onnx:

| File | Bytes | SHA-256 |
|---|---|---|
| `kokoro-v1.0.onnx` | 325532387 | `7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5` |
| `voices-v1.0.bin` | 28214398 | `bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d` |

`generate.py` refuses any other file. **Never commit the model.**

## To record again

After a change to the words in `ballTalk.js` or the list in `clips.mjs`, with
the model somewhere outside the repository and ffmpeg installed:

    python3 -m venv ~/pad-voice && ~/pad-voice/bin/pip install kokoro-onnx==0.7.0 soundfile==0.14.0
    node tools/pad-voice/clips.mjs | nice ~/pad-voice/bin/python tools/pad-voice/generate.py kokoro-v1.0.onnx voices-v1.0.bin
    node --import ./tools/register-jsx.mjs apps/web/test/voice-clips.test.mjs

It runs offline, on two threads, in some minutes. Listen before it ships.

Each piece is trimmed, faded 10 ms at each end and levelled (RMS .11, peak
.98). The joins, 20 ms in a sentence and 220 after one, are `voice.js`'s. The
voice ends every short piece on the same falling note, full stop or not (its
pitch falls from about 200 Hz to 105 in both), so a number has one recording,
used at the start of a score and at the end of "Target ninety."
