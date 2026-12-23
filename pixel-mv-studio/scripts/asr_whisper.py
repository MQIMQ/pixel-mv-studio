# -*- coding: utf-8 -*-
"""asr_whisper.py - local speech recognition for pixel-mv-studio.

  python asr_whisper.py --input asr_16k.wav --out asr_raw.json [--lang zh] [--model auto] [--device auto] [--prompt "..."]
  python asr_whisper.py --check          -> prints "faster-whisper x.y" / "openai-whisper x.y", exit 3 if none

Uses faster-whisper when installed, otherwise openai-whisper. The result is always written to a UTF-8 file,
so the Windows console code page can never corrupt Chinese text. Progress goes to stdout; stderr carries fatal errors only.
--model auto = large-v3-turbo when it is already cached or a usable CUDA GPU exists, otherwise small.
"""
import argparse
import importlib.util
import json
import os
import sys
import time

os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
os.environ.setdefault("HF_HUB_DOWNLOAD_TIMEOUT", "30")
os.environ.setdefault("HF_HUB_VERBOSITY", "error")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


def log(*a):
    print("[asr]", *a, flush=True)


def has(mod):
    return importlib.util.find_spec(mod) is not None


def seg_dict(start, end, text, words, avg_logprob=None, no_speech=None):
    return {"start": round(float(start), 3), "end": round(float(end), 3), "text": text.strip(),
            "avg_logprob": avg_logprob, "no_speech_prob": no_speech,
            "words": [{"text": w[0], "start": round(float(w[1]), 3), "end": round(float(w[2]), 3)} for w in words]}


def load_pcm(path):
    """Read the 16 kHz mono WAV directly. Avoids PyAV / ffmpeg-on-PATH, whose newer versions break decode_audio()."""
    import wave
    import numpy as np
    with wave.open(path, "rb") as w:
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0


# ---- model download: Hugging Face mirror first, ModelScope (fast inside China) as fallback ----
MODELSCOPE = {"tiny": "Systran/faster-whisper-tiny", "base": "Systran/faster-whisper-base", "small": "Systran/faster-whisper-small",
              "medium": "Systran/faster-whisper-medium", "large-v3": "Systran/faster-whisper-large-v3",
              "large-v3-turbo": "mobiuslabsgmbh/faster-whisper-large-v3-turbo", "turbo": "mobiuslabsgmbh/faster-whisper-large-v3-turbo"}
MODEL_DIR = os.path.join(os.path.expanduser("~"), ".cache", "pixel-mv-studio", "models")


def ms_dir(model):
    d = os.path.join(MODEL_DIR, model)
    return d if os.path.exists(os.path.join(d, ".complete")) else None


def ms_download(model):
    """Parallel, resumable download from ModelScope. Each 16 MB chunk is written once and remembered across restarts."""
    import concurrent.futures as cf
    import urllib.error
    import urllib.request
    repo = MODELSCOPE.get(model)
    if not repo:
        raise RuntimeError("ModelScope 没有内置模型 %s 的地址" % model)
    dest = os.path.join(MODEL_DIR, model)
    os.makedirs(dest, exist_ok=True)

    def fetch(name, a=None, b=None):
        req = urllib.request.Request("https://www.modelscope.cn/models/%s/resolve/master/%s" % (repo, name))
        if a is not None:
            req.add_header("Range", "bytes=%d-%d" % (a, b))
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read(), r.headers

    for name in ("config.json", "tokenizer.json", "preprocessor_config.json", "vocabulary.json", "vocabulary.txt"):
        try:
            data = fetch(name)[0]
        except urllib.error.HTTPError as e:
            if e.code == 404 and name not in ("config.json", "tokenizer.json"):
                continue
            raise
        with open(os.path.join(dest, name), "wb") as f:
            f.write(data)
    total = int(fetch("model.bin", 0, 0)[1]["Content-Range"].split("/")[1])
    size, part, state = 1 << 24, os.path.join(dest, "model.bin.part"), os.path.join(dest, "chunks.txt")
    done = set(int(x) for x in open(state).read().split()) if os.path.exists(state) and os.path.exists(part) else set()
    if not os.path.exists(part) or os.path.getsize(part) != total:
        done = set()
        with open(part, "wb") as f:
            f.truncate(total)
    todo = [i for i in range((total + size - 1) // size) if i not in done]
    log("从 ModelScope 下载 %s，共 %.0f MB" % (model, total / 1e6))

    def job(i):
        a, b = i * size, min(total, (i + 1) * size) - 1
        for k in range(8):
            try:
                data = fetch("model.bin", a, b)[0]
                if len(data) == b - a + 1:
                    with open(part, "r+b") as f:
                        f.seek(a)
                        f.write(data)
                    return i
            except Exception:
                time.sleep(1 + k)
        raise RuntimeError("下载中断，重新运行同一条命令即可续传")

    with cf.ThreadPoolExecutor(8) as ex, open(state, "a") as st:
        n = len(done)
        for f in cf.as_completed([ex.submit(job, i) for i in todo]):
            st.write("%d\n" % f.result())
            st.flush()
            n += 1
            if n % 6 == 0:
                log("模型下载 %d%%" % min(100, n * size * 100 // total))
    os.replace(part, os.path.join(dest, "model.bin"))
    os.remove(state)
    open(os.path.join(dest, ".complete"), "w").close()
    return dest


def ensure_model(model):
    """Return something WhisperModel can open without touching the network again."""
    from faster_whisper.utils import download_model
    if os.path.isdir(model):
        return model
    if ms_dir(model):
        return ms_dir(model)
    try:
        d = download_model(model, local_files_only=True)
        if os.path.exists(os.path.join(d, "model.bin")):      # an interrupted download leaves a folder without weights
            return d
    except Exception:
        pass
    if os.environ.get("MV_OFFLINE") == "1":
        raise RuntimeError("已指定 --no-online，但本机还没有识别模型 %s；请先去掉 --no-online 运行一次完成下载" % model)
    log("首次使用，需要下载模型 %s（只下载一次，请耐心等待，不要中断）" % model)
    first = os.environ.get("MV_MODEL_SOURCE", "hf").lower()
    errors = []
    for src in (["modelscope", "hf"] if first == "modelscope" else ["hf", "modelscope"]):
        try:
            if src == "modelscope":
                return ms_download(model)
            log("从 %s 下载 …" % os.environ["HF_ENDPOINT"])
            return download_model(model)
        except Exception as e:
            errors.append("%s: %s" % (src, str(e).splitlines()[0] if str(e) else repr(e)))
            log("下载失败，尝试下一个来源 →", errors[-1])
    raise RuntimeError("模型下载失败：" + " | ".join(errors))


def cached(model):
    """Local path of a fully downloaded faster-whisper model, else None. Never touches the network."""
    if ms_dir(model):
        return ms_dir(model)
    try:
        from faster_whisper.utils import download_model
        d = download_model(model, local_files_only=True)
        return d if os.path.exists(os.path.join(d, "model.bin")) else None
    except Exception:
        return None


def cuda_ready():
    """A CUDA GPU counts only when CTranslate2 sees it AND the cuBLAS runtime can really be loaded."""
    try:
        import ctypes
        import ctranslate2
        if ctranslate2.get_cuda_device_count() < 1:
            return False
        for name in (("cublas64_12.dll",) if os.name == "nt" else ("libcublas.so.12", "libcublas.so")):
            try:
                ctypes.CDLL(name)
                return True
            except OSError:
                pass
        log("检测到 NVIDIA 显卡，但没有安装 CUDA 12 运行库，识别改用 CPU（不影响结果，只是慢一些）")
    except Exception:
        pass
    return False


def choose(a, engine):
    """Resolve --model auto / --device auto and say why."""
    gpu = a.device == "cuda" or (a.device == "auto" and engine == "faster-whisper" and cuda_ready())
    if a.device == "auto":
        a.device = "cuda" if gpu else "cpu"
    if a.model != "auto":
        why = "用户指定"
    elif engine != "faster-whisper":
        a.model, why = "small", "默认"
    elif cached("large-v3-turbo"):
        a.model, why = "large-v3-turbo", "本机已缓存，优先使用"
    elif gpu:
        a.model, why = "large-v3-turbo", "检测到可用的 CUDA 显卡，优先使用"
    else:
        a.model, why = "small", "没有大模型缓存，先用小模型；想更准可加 --model large-v3-turbo"
    log("识别模型：%s（%s）· 设备：%s" % (a.model, why, "CUDA 显卡" if a.device == "cuda" else "CPU"))


def run_faster(a, vad):
    from faster_whisper import WhisperModel
    path = ensure_model(a.model)
    threads = max(2, min(6, (os.cpu_count() or 4) // 2))      # keep laptops cool
    opts = dict(language=None if a.lang == "auto" else a.lang, beam_size=5, word_timestamps=True,
                condition_on_previous_text=False, initial_prompt=a.prompt or None, vad_filter=vad)
    if vad:  # singing over music: permissive threshold, generous padding
        opts["vad_parameters"] = dict(threshold=0.2, min_silence_duration_ms=700, speech_pad_ms=400)

    def go(device, compute):
        log("开始识别 …（faster-whisper %s · %s%s）" % (a.model, device, "" if vad else " · 不使用静音过滤"))
        model = WhisperModel(path, device=device, compute_type=compute, cpu_threads=threads)
        segs, info = model.transcribe(load_pcm(a.input), **opts)
        out = [seg_dict(s.start, s.end, s.text, [(w.word, w.start, w.end) for w in (s.words or [])], s.avg_logprob, s.no_speech_prob) for s in segs]
        return out, info.language

    if a.device == "cuda":
        try:
            return go("cuda", "float16")
        except Exception as e:
            log("CUDA 不可用，改用 CPU：", str(e).splitlines()[0] if str(e) else repr(e))
            a.device = "cpu"
    return go("cpu", "int8")


def run_openai(a):
    import whisper
    log("openai-whisper model=%s" % a.model)
    model = whisper.load_model({"large-v3-turbo": "turbo"}.get(a.model, a.model))
    r = model.transcribe(load_pcm(a.input), language=None if a.lang == "auto" else a.lang, word_timestamps=True, fp16=False,
                         condition_on_previous_text=False, initial_prompt=a.prompt or None)
    return [seg_dict(s["start"], s["end"], s["text"], [(w["word"], w["start"], w["end"]) for w in s.get("words", [])],
                     s.get("avg_logprob"), s.get("no_speech_prob")) for s in r["segments"]], r.get("language")


def simplify(segs):
    """Traditional -> Simplified when a converter happens to be installed (optional)."""
    try:
        if has("opencc"):
            from opencc import OpenCC
            f = OpenCC("t2s").convert
        elif has("zhconv"):
            import zhconv
            f = lambda s: zhconv.convert(s, "zh-cn")
        else:
            return segs
        for s in segs:
            s["text"] = f(s["text"])
            for w in s["words"]:
                w["text"] = f(w["text"])
    except Exception as e:
        log("simplify skipped:", e)
    return segs


def lyric_chars(segs):
    """Characters of real text; Whisper's stock hallucinations (subtitle credits, prompt echo) do not count."""
    import re
    return sum(len(s["text"]) for s in segs if not re.search("字幕|志愿者|以下是|歌曲的歌词|作词|作曲", s["text"]))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--check", action="store_true")
    p.add_argument("--input")
    p.add_argument("--out")
    p.add_argument("--lang", default="zh")
    p.add_argument("--model", default="auto")
    p.add_argument("--device", default="auto", choices=["auto", "cpu", "cuda"])
    p.add_argument("--prompt", default="")
    a = p.parse_args()
    engine = "faster-whisper" if has("faster_whisper") else "openai-whisper" if has("whisper") else None
    if a.check:
        if not engine:
            return 3
        import importlib.metadata as md
        print(engine, md.version(engine))
        return 0
    if not engine:
        sys.stderr.write("未安装 faster-whisper / openai-whisper\n")
        return 3
    choose(a, engine)
    if a.lang == "zh" and a.model in ("tiny", "base", "small"):  # helps small models; makes the large ones echo subtitle credits
        a.prompt = ("以下是中文流行歌曲的歌词。" + a.prompt).strip()
    t0 = time.time()
    if engine == "faster-whisper":
        segs, lang = run_faster(a, True)
        dur = max(1.0, os.path.getsize(a.input) / 32000.0)
        covered = sum(s["end"] - s["start"] for s in segs)
        if covered < dur * 0.45:                              # VAD ate the singing -> retry without it, keep the fuller result
            alt, lang2 = run_faster(a, False)
            if sum(len(s["text"]) for s in alt) > sum(len(s["text"]) for s in segs):
                segs, lang = alt, lang2
        if a.prompt and lyric_chars(segs) < dur:              # the prompt derailed the model -> once more without it
            log("提示词干扰了识别，去掉后重试")
            a.prompt = ""
            alt, lang2 = run_faster(a, True)
            if lyric_chars(alt) > lyric_chars(segs):
                segs, lang = alt, lang2
    else:
        segs, lang = run_openai(a)
    if lang in ("zh", "yue"):
        segs = simplify(segs)
    import re
    for s in segs:
        s["text"] = re.sub(r"[\x00-\x1f\ufffd]", "", s["text"])
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump({"engine": engine, "model": a.model, "device": a.device, "language": lang, "seconds": round(time.time() - t0, 1), "segments": segs}, f, ensure_ascii=False, indent=1)
    log("识别完成：%d 段，用时 %.1fs" % (len(segs), time.time() - t0))
    return 0


if __name__ == "__main__":
    # Library warnings and download progress bars write to stderr, which PowerShell paints as red NativeCommandError.
    # Send everything to stdout and keep the real stderr for fatal errors.
    real = os.fdopen(os.dup(2), "w", encoding="utf-8", errors="replace")
    os.dup2(1, 2)
    sys.stderr = sys.stdout
    try:
        code = main()
    except KeyboardInterrupt:
        code = 130
    except Exception as e:
        real.write("[asr] %s: %s\n" % (type(e).__name__, e))
        real.flush()
        code = 1
    sys.stdout.flush()
    sys.exit(code)
