"""
Local Windows development sidecar for Pronunciada English pronunciation assessment.
Binds strictly to 127.0.0.1 (loopback only), loads Scorer("en") once at startup,
processes audio strictly in memory without disk persistence or raw-audio logging,
and protects /v1/assess with an internal shared token.
"""
from __future__ import annotations

import asyncio
import hmac
import os
import sys
import tempfile
import threading
import time
import unicodedata
from contextlib import asynccontextmanager

from starlette.applications import Starlette
from starlette.datastructures import UploadFile
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route
import uvicorn

DEFAULT_CACHE_DIR = os.path.join(tempfile.gettempdir(), "pronunciada-cache")
if not os.environ.get("PRONUNCIADA_CACHE", "").strip():
    os.environ["PRONUNCIADA_CACHE"] = DEFAULT_CACHE_DIR

ALLOWED_HOSTS = {"127.0.0.1", "localhost", "::1"}
DEFAULT_PORT = 8001
MAX_AUDIO_BYTES = int(os.environ.get("PRONUNCIADA_MAX_AUDIO_BYTES", str(2 * 1024 * 1024)))
MAX_TEXT_LENGTH = 120

# High-confusion phoneme rival sets for Vietnamese learners of English (evaluated via res.contrast())
CONFUSION_RIVALS: dict[str, tuple[str, ...]] = {
    "θ": ("t", "s", "f"),
    "ð": ("d", "z", "θ"),
    "ʃ": ("s", "tʃ"),
    "ʒ": ("z", "dʒ"),
    "tʃ": ("ʃ", "t"),
    "dʒ": ("z", "tʃ"),
    "ɹ": ("l", "w"),
    "l": ("n", "w", "ɹ"),
    "z": ("s",),
    "v": ("f", "b"),
    "f": ("p", "v"),
    "p": ("b", "f"),
    "k": ("t", "g"),
    "æ": ("ɛ", "ɑ"),
    "i": ("ɪ",),
    "ɪ": ("i", "ɛ"),
    "u": ("ʊ",),
    "ʊ": ("u",),
}


def normalize_lookup_phone(ipa: str) -> str:
    # Strip combining diacritics such as dark-L tilde (\u0334) and aspiration markers for table lookup
    stripped = "".join(
        ch for ch in unicodedata.normalize("NFD", ipa.strip()) if unicodedata.category(ch) != "Mn"
    )
    return stripped.replace("ʰ", "").replace("˞", "")


def get_required_token() -> str:
    token = os.environ.get("PRONUNCIADA_INTERNAL_TOKEN", "").strip()
    if not token:
        raise RuntimeError(
            "PRONUNCIADA_INTERNAL_TOKEN environment variable is required to start the local sidecar."
        )
    return token


def is_authorized(request: Request, expected_token: str) -> bool:
    provided = (request.headers.get("x-internal-token") or "").strip()
    if not provided:
        return False
    return hmac.compare_digest(provided.encode("utf-8"), expected_token.encode("utf-8"))


@asynccontextmanager
async def lifespan(app: Starlette):
    from pronunciada import Scorer, __version__

    expected_token = get_required_token()
    started = time.perf_counter()
    scorer = Scorer("en", threads=int(os.environ.get("PRONUNCIADA_THREADS", "2")))
    cold_load_ms = round((time.perf_counter() - started) * 1000.0, 2)

    app.state.scorer = scorer
    app.state.scorer_load_count = getattr(app.state, "scorer_load_count", 0) + 1
    app.state.cold_load_ms = cold_load_ms
    app.state.score_lock = threading.Lock()
    app.state.version = __version__
    app.state.expected_token = expected_token

    print(
        f"[pronunciada-sidecar] Ready on loopback (version={__version__}, "
        f"scorer_load_count={app.state.scorer_load_count}, cold_load_ms={cold_load_ms})",
        file=sys.stderr,
        flush=True,
    )
    yield


async def health_endpoint(request: Request) -> JSONResponse:
    scorer_loaded = getattr(request.app.state, "scorer", None) is not None
    return JSONResponse(
        {
            "status": "ok" if scorer_loaded else "starting",
            "engine": "pronunciada",
            "version": getattr(request.app.state, "version", None),
            "lang": "en",
            "scorer_loaded": scorer_loaded,
            "scorer_load_count": getattr(request.app.state, "scorer_load_count", 0),
            "cold_load_ms": getattr(request.app.state, "cold_load_ms", None),
            "auth_configured": bool(getattr(request.app.state, "expected_token", "")),
        }
    )


def run_assessment_sync(
    app: Starlette,
    audio_bytes: bytes,
    target_text: str,
    strictness: float,
) -> dict:
    from pronunciada.audio import load_audio

    wav = load_audio(audio_bytes)
    lock: threading.Lock = app.state.score_lock
    scorer = app.state.scorer

    started = time.perf_counter()
    with lock:
        res = scorer.score((wav, 16000), target_text, strictness=strictness)
        coaching_items = res.coaching(sensitivity="balanced")

        words_payload = []
        for wi, w in enumerate(res.words):
            phones_payload = []
            for pi, p in enumerate(w.phones):
                base_phone = normalize_lookup_phone(p.ipa)
                rivals = CONFUSION_RIVALS.get(p.ipa) or CONFUSION_RIVALS.get(base_phone) or ()
                contrasts_out = []
                for rival in rivals:
                    if rival == p.ipa or rival == base_phone:
                        continue
                    try:
                        c = res.contrast(wi, pi, against=rival)
                        if c and c.get("named"):
                            contrasts_out.append(
                                {
                                    "against": str(c.get("against", rival)),
                                    "prob": round(float(c.get("prob", 1.0)), 4),
                                    "margin": round(float(c.get("margin", 0.0)), 3),
                                }
                            )
                    except Exception:
                        # Skip unsupported/missing contrast phoneme safely
                        pass

                phones_payload.append(
                    {
                        "ipa": p.ipa,
                        "prob": round(float(p.prob), 4),
                        "heard": p.heard,
                        "start": round(float(p.start), 3),
                        "end": round(float(p.end), 3),
                        "contrasts": contrasts_out,
                    }
                )

            syllables_payload = [
                {
                    "text": s.text,
                    "stress_expected": s.stress_expected,
                    "stress_prob": round(float(s.stress_prob), 4)
                    if s.stress_prob is not None
                    else None,
                }
                for s in w.syllables
            ]

            words_payload.append(
                {
                    "text": w.text,
                    "prob": round(float(w.prob), 4),
                    "sounds_prob": round(float(w.sounds_prob), 4)
                    if w.sounds_prob is not None
                    else None,
                    "stress_prob": round(float(w.stress_prob), 4)
                    if w.stress_prob is not None
                    else None,
                    "present_prob": round(float(w.present_prob), 4)
                    if w.present_prob is not None
                    else None,
                    "omitted": bool(w.omitted),
                    "syllables": syllables_payload,
                    "phones": phones_payload,
                }
            )

    elapsed_ms = round((time.perf_counter() - started) * 1000.0, 2)
    audio_info = res.audio or {}
    coaching_payload = [
        {
            "kind": item.get("kind"),
            "word_index": item.get("word_index"),
            "phone_index": item.get("phone_index"),
            "expected_ipa": item.get("expected_ipa"),
            "heard_ipa": item.get("heard_ipa"),
            "error_prob": round(float(item["error_prob"]), 4)
            if isinstance(item.get("error_prob"), (int, float))
            else None,
            "prob": round(float(item["prob"]), 4)
            if isinstance(item.get("prob"), (int, float))
            else None,
        }
        for item in (coaching_items or [])
    ]

    return {
        "engine": "pronunciada",
        "version": getattr(app.state, "version", None),
        "lang": "en",
        "text": res.text,
        "latency_ms": elapsed_ms,
        "sentence_prob": round(float(res.prob), 4),
        "completeness": round(float(res.completeness), 4)
        if res.completeness is not None
        else None,
        "scores": {k: round(float(v), 4) for k, v in (res.scores or {}).items()},
        "audio": {
            "duration_s": audio_info.get("duration_s"),
            "snr_db": audio_info.get("snr_db"),
            "speech_share": audio_info.get("speech_share"),
            "issues": list(audio_info.get("issues") or []),
            "retry_recommended": bool(audio_info.get("retry_recommended", False)),
        },
        "words": words_payload,
        "coaching": coaching_payload,
        "warnings": list(res.warnings or []),
    }


async def assess_endpoint(request: Request) -> JSONResponse:
    expected_token = getattr(request.app.state, "expected_token", "")
    if not expected_token or not is_authorized(request, expected_token):
        return JSONResponse(
            {"success": False, "error": {"code": "UNAUTHORIZED", "message": "Invalid internal token."}},
            status_code=401,
        )

    content_type = (request.headers.get("content-type") or "").lower()
    if not content_type.startswith("multipart/form-data"):
        return JSONResponse(
            {"success": False, "error": {"code": "INVALID_CONTENT_TYPE", "message": "Expected multipart/form-data."}},
            status_code=415,
        )

    form = await request.form()
    text_raw = form.get("text")
    target_text = text_raw.strip() if isinstance(text_raw, str) else ""
    if not target_text or len(target_text) > MAX_TEXT_LENGTH:
        return JSONResponse(
            {"success": False, "error": {"code": "INVALID_TEXT", "message": "Missing or invalid target text."}},
            status_code=400,
        )

    strictness_raw = form.get("strictness")
    strictness = 0.5
    if isinstance(strictness_raw, str) and strictness_raw.strip():
        try:
            strictness = float(strictness_raw.strip())
            if not 0.0 <= strictness <= 1.0:
                raise ValueError("out of range")
        except ValueError:
            return JSONResponse(
                {"success": False, "error": {"code": "INVALID_STRICTNESS", "message": "strictness must be 0..1."}},
                status_code=400,
            )

    audio_field = form.get("audio")
    if not isinstance(audio_field, UploadFile):
        return JSONResponse(
            {"success": False, "error": {"code": "MISSING_AUDIO", "message": "Missing audio file field."}},
            status_code=400,
        )

    audio_bytes = await audio_field.read()
    await audio_field.close()

    if not audio_bytes:
        return JSONResponse(
            {"success": False, "error": {"code": "EMPTY_AUDIO", "message": "Audio payload is empty."}},
            status_code=400,
        )

    if len(audio_bytes) > MAX_AUDIO_BYTES:
        return JSONResponse(
            {"success": False, "error": {"code": "AUDIO_TOO_LARGE", "message": "Audio exceeds 2MB limit."}},
            status_code=413,
        )

    try:
        result_payload = await asyncio.to_thread(
            run_assessment_sync,
            request.app,
            audio_bytes,
            target_text,
            strictness,
        )
        return JSONResponse(result_payload, status_code=200)
    except ValueError as exc:
        return JSONResponse(
            {"success": False, "error": {"code": "UNPROCESSABLE_INPUT", "message": str(exc)}},
            status_code=422,
        )
    except Exception as exc:
        return JSONResponse(
            {
                "success": False,
                "error": {
                    "code": "SCORING_FAILED",
                    "message": f"Pronunciation engine error: {type(exc).__name__}",
                },
            },
            status_code=500,
        )
    finally:
        # Ensure reference is cleared immediately; audio is never stored or logged
        del audio_bytes


app = Starlette(
    lifespan=lifespan,
    routes=[
        Route("/health", health_endpoint, methods=["GET"]),
        Route("/v1/assess", assess_endpoint, methods=["POST"]),
    ],
)


def main() -> None:
    host = os.environ.get("PRONUNCIADA_HOST", "127.0.0.1").strip()
    allow_container = os.environ.get("PRONUNCIADA_ALLOW_CONTAINER_BIND", "").strip().lower() == "true"
    allowed = set(ALLOWED_HOSTS) | ({"0.0.0.0"} if allow_container else set())
    if host not in allowed:
        raise SystemExit(
            f"Refusing non-loopback host {host!r}. Local sidecar may bind only to 127.0.0.1 unless PRONUNCIADA_ALLOW_CONTAINER_BIND=true."
        )
    port = int(os.environ.get("PRONUNCIADA_PORT", str(DEFAULT_PORT)))
    get_required_token()
    uvicorn.run(app, host=host, port=port, workers=1, access_log=False)


if __name__ == "__main__":
    main()
