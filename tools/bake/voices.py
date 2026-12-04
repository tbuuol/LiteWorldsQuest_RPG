"""Bakes the villagers' voices: content/<module>/places/voice/<place>/<villager>_<n>.mp3, line n of the villager as
its place's file has it, spoken once here and played by the client when the villager says the line.

    python3 tools/bake/voices.py            (in the build environment: py3-onnxruntime, espeak-ng, ffmpeg)

A villager speaks if its place gives it a voice: "voice": {"name": "norman", "speed": 1.12, "pitch": 0.94}
(speed: how long it takes over a sentence, 1 as the voice is; pitch: 1 as the voice is, higher for a child).
The voices are Piper's (https://huggingface.co/rhasspy/piper-voices), only those whose recordings are in the
public domain or CC0: norman, john, bryce, joe (men), kristin, ljspeech, cori (women); they are not part of the
game, only what they spoke is (PIPER: where their .onnx files lie, one folder each). The Piper program is not
needed: espeak-ng gives the phonemes, the voice's own table their numbers, onnxruntime the sound.
A line is spoken again only if its text or its voice changed (voice/<place>/lines.json remembers both)."""
import sys, os, json, re, subprocess, wave, glob
import numpy as np
import onnxruntime as ort

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PIPER = os.environ.get('PIPER', '/root/dl/piper')
sessions = {}


def voice(name):
    if name not in sessions:
        found = glob.glob(os.path.join(PIPER, f'*-{name}-*', '*.onnx'))
        if not found:
            sys.exit(f'no voice {name} in {PIPER}')
        cfg = json.load(open(found[0] + '.json'))
        sessions[name] = (ort.InferenceSession(found[0], providers=['CPUExecutionProvider']), cfg)
    return sessions[name]


def phonemes(lang, clause):
    r = subprocess.run(['espeak-ng', '-v', lang, '-q', '--ipa', clause], capture_output=True, text=True).stdout
    return ' '.join(re.sub(r'\([a-z-]+\)', '', r).split())   # without the marks of a change of language


def speak(text, name, speed, wav):
    sess, cfg = voice(name)
    ids_of, inf, rate = cfg['phoneme_id_map'], cfg['inference'], cfg['audio']['sample_rate']
    audio = []
    for sentence in re.findall(r'[^.!?]+[.!?]*', text):
        ph = ''
        for part in re.findall(r'[^,;:.!?]+[,;:.!?]*', sentence.strip()):
            m = re.match(r'(.*?)([,;:.!?]*)$', part.strip())
            if m.group(1).strip():
                ph += phonemes(cfg['espeak']['voice'], m.group(1)) + (m.group(2)[:1] or '') + ' '
        if not ph.strip():
            continue
        ids = list(ids_of['^'])
        for c in ph.strip():
            if c in ids_of:
                ids += ids_of[c] + ids_of['_']
        ids += ids_of['$']
        feed = {'input': np.array([ids], np.int64), 'input_lengths': np.array([len(ids)], np.int64),
                'scales': np.array([inf['noise_scale'], inf['length_scale'] * speed, inf['noise_w']], np.float32)}
        if any(i.name == 'sid' for i in sess.get_inputs()):
            feed['sid'] = np.array([0], np.int64)
        audio += [sess.run(None, feed)[0].squeeze(), np.zeros(int(rate * 0.22), np.float32)]
    a = np.concatenate(audio[:-1])
    a = (np.clip(a / max(1e-6, np.abs(a).max()) * 0.9, -1, 1) * 32767).astype(np.int16)
    with wave.open(wav, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(a.tobytes())
    return rate


total = 0
for path in sorted(glob.glob(os.path.join(ROOT, 'content', '*', 'places', '*.json'))):
    place = json.load(open(path))
    people = [n for n in place.get('npcs', []) + place.get('guards', []) if n.get('voice') and n.get('lines')]
    if not people:
        continue
    out = os.path.join(os.path.dirname(path), 'voice', place.get('id') or os.path.splitext(os.path.basename(path))[0])
    os.makedirs(out, exist_ok=True)
    book = os.path.join(out, 'lines.json')
    old = json.load(open(book)) if os.path.exists(book) else {}
    new = {}
    for n in people:
        v = n['voice']
        for i, text in enumerate(n['lines']):
            f = f"{n['id']}_{i}.mp3"
            new[f] = {'text': text, 'voice': v}
            if old.get(f) == new[f] and os.path.exists(os.path.join(out, f)):
                continue
            wav = os.path.join(out, '_.wav')
            rate = speak(text, v['name'], float(v.get('speed', 1)), wav)
            p = float(v.get('pitch', 1))
            flt = 'anull' if p == 1 else f'asetrate={rate}*{p},aresample={rate},atempo=1/{p}'
            subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', wav, '-af', flt + ',loudnorm=I=-18:TP=-2',
                            '-ar', '22050', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '32k', os.path.join(out, f)], check=True)
            os.remove(wav)
            print(f, os.path.getsize(os.path.join(out, f)) // 1024, 'kB', text[:50])
    for f in os.listdir(out):   # a line that is no more
        if f.endswith('.mp3') and f not in new:
            os.remove(os.path.join(out, f))
    json.dump(new, open(book, 'w'), indent=1, ensure_ascii=False)
    total += sum(os.path.getsize(os.path.join(out, f)) for f in new)
print(f'voices: {total // 1024} kB')
