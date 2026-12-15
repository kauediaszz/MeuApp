"""Ponte de midia: le o que o Spotify esta tocando e recebe comandos (pausar, proxima, anterior).

Usa as "Controles de midia do sistema" do Windows (SMTC), o mesmo que aparece ao mexer no volume.
Nao precisa da API do Spotify, de login nem de chave, e funciona com a janela do Spotify minimizada.
So enxerga o Spotify quando ele ja tocou algo nesta sessao do Windows.

Protocolo (uma linha JSON por mensagem):
  saida -> {"type":"state","state":{...},"art":"<base64, so quando a capa muda>","artMime":"image/jpeg"}
  saida -> {"type":"ack","id":N,"ok":true|false,"error":"..."}
  entrada <- {"id":N,"cmd":"toggle"|"next"|"prev"}
Encerra sozinho quando o processo pai fecha o stdin.
"""
import asyncio
import base64
import hashlib
import json
import sys
import threading
import time
from datetime import datetime, timezone

POLL_SECONDS = 1.0
ART_MAX_BYTES = 2_000_000


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def spotify_session(mgr):
    for s in mgr.get_sessions():
        if "spotify" in (s.source_app_user_model_id or "").lower():
            return s
    return None


async def read_art(info):
    """Capa do album da faixa atual (bytes) ou None."""
    from winrt.windows.storage.streams import Buffer, DataReader, InputStreamOptions

    ref = info.thumbnail
    if ref is None:
        return None
    stream = await ref.open_read_async()
    size = int(stream.size)
    if size <= 0 or size > ART_MAX_BYTES:
        return None
    buf = Buffer(size)
    await stream.read_async(buf, size, InputStreamOptions.NONE)
    data = bytearray(buf.length)
    DataReader.from_buffer(buf).read_bytes(data)
    return bytes(data)


def mime_of(data):
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:2] == b"BM":
        return "image/bmp"
    return "application/octet-stream"


def position_seconds(tl, playing):
    """Posicao atual: o Windows informa a posicao no momento da ultima atualizacao; soma o tempo desde entao."""
    pos = tl.position.total_seconds()
    if playing:
        try:
            pos += max(0.0, (datetime.now(timezone.utc) - tl.last_updated_time).total_seconds())
        except Exception:
            pass
    dur = tl.end_time.total_seconds()
    return min(pos, dur) if dur > 0 else pos


async def snapshot(mgr):
    s = spotify_session(mgr)
    if s is None:
        return None, None
    info = await s.try_get_media_properties_async()
    pb = s.get_playback_info()
    tl = s.get_timeline_properties()
    ctl = pb.controls
    status = {4: "playing", 5: "paused"}.get(int(pb.playback_status), "stopped")
    playing = status == "playing"
    state = {
        "available": True,
        "status": status,
        "title": info.title or "",
        "artist": info.artist or "",
        "album": info.album_title or "",
        "positionMs": int(position_seconds(tl, playing) * 1000),
        "durationMs": int(tl.end_time.total_seconds() * 1000),
        "canNext": bool(ctl.is_next_enabled),
        "canPrev": bool(ctl.is_previous_enabled),
        "canToggle": bool(ctl.is_play_enabled or ctl.is_pause_enabled),
    }
    return state, (s, info)


def stdin_reader(loop, queue):
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            loop.call_soon_threadsafe(queue.put_nowait, json.loads(line))
        except Exception:
            continue
    loop.call_soon_threadsafe(queue.put_nowait, {"cmd": "__exit__"})


async def run_command(mgr, cmd):
    s = spotify_session(mgr)
    if s is None:
        return False, "O Spotify ainda não está tocando nada (toque uma playlist primeiro)."
    action = {
        "toggle": s.try_toggle_play_pause_async,
        "next": s.try_skip_next_async,
        "prev": s.try_skip_previous_async,
    }.get(cmd)
    if action is None:
        return False, "Comando desconhecido."
    ok = await action()
    return bool(ok), None if ok else "O Spotify não aceitou o comando agora."


async def main():
    from winrt.windows.media.control import GlobalSystemMediaTransportControlsSessionManager as Manager

    mgr = await Manager.request_async()
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()
    threading.Thread(target=stdin_reader, args=(loop, queue), daemon=True).start()

    last_key = None
    last_pos = 0
    last_t = 0.0
    last_art_hash = None
    art_for = None  # (titulo, artista, album) cuja capa ja foi lida

    async def publish(force=False):
        nonlocal last_key, last_pos, last_t, last_art_hash, art_for
        state, extra = await snapshot(mgr)
        if state is None:
            key = ("none",)
            if key != last_key or force:
                last_key = key
                emit({"type": "state", "state": {"available": False}})
            return
        key = (state["status"], state["title"], state["artist"], state["album"], state["durationMs"], state["canNext"], state["canPrev"])
        now = time.time()
        expected = last_pos + (now - last_t) * 1000 if (last_key and last_key[0] == "playing") else last_pos
        seeked = abs(state["positionMs"] - expected) > 3000
        if key == last_key and not force and not seeked:
            return
        message = {"type": "state", "state": state}
        track = (state["title"], state["artist"], state["album"])
        if track != art_for:
            art_for = track
            try:
                data = await read_art(extra[1])
            except Exception:
                data = None
            if data:
                h = hashlib.sha1(data).hexdigest()[:12]
                if h != last_art_hash:
                    last_art_hash = h
                    message["art"] = base64.b64encode(data).decode("ascii")
                    message["artMime"] = mime_of(data)
                state["artHash"] = h
            else:
                last_art_hash = None
        elif last_art_hash:
            state["artHash"] = last_art_hash
        last_key, last_pos, last_t = key, state["positionMs"], now
        emit(message)

    await publish(force=True)
    while True:
        try:
            cmd = await asyncio.wait_for(queue.get(), timeout=POLL_SECONDS)
        except asyncio.TimeoutError:
            cmd = None
        if cmd is not None:
            if cmd.get("cmd") == "__exit__":
                return
            try:
                ok, error = await run_command(mgr, cmd.get("cmd"))
            except Exception as exc:  # noqa: BLE001 - qualquer falha do WinRT vira erro claro
                ok, error = False, f"Falha ao falar com o Windows: {exc}"
            emit({"type": "ack", "id": cmd.get("id"), "ok": ok, "error": error})
            await asyncio.sleep(0.4)  # o Spotify leva um instante para refletir o novo estado
        try:
            await publish(force=cmd is not None)
        except Exception as exc:  # noqa: BLE001
            emit({"type": "error", "error": str(exc)})


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
