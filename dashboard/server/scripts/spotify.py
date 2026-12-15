"""Toca uma playlist no Spotify Desktop (Windows) por automacao de UI.

Uso: python spotify.py "Nome exato da playlist"
Saida: uma linha JSON. {"ok": true} ou {"ok": false, "error": "..."}
Codigo de saida 0 em sucesso, diferente de 0 em falha.

Como funciona (testado no Spotify em portugues):
  1. Acha a janela do Spotify (abre o app se estiver fechado). Se estiver minimizada, restaura:
     minimizado o Chromium nao expoe a arvore de acessibilidade.
  2. Espera a arvore carregar (ela monta depois do primeiro acesso).
  3. Biblioteca (painel da esquerda): cada item tem um botao "Tocar <nome>". Se existir, aciona
     esse botao direto (InvokePattern), sem digitar e sem busca. Funciona mesmo para itens
     que estao fora da area visivel da lista.
  4. Se nao estiver na biblioteca: usa a busca ("O que voce quer ouvir?"), digita o nome e aciona
     o botao "Tocar <nome>" do resultado.
  5. Se a janela estava minimizada, minimiza de novo (a musica continua tocando).

AVISO: automacao de UI depende da interface do Spotify (ver riscos da spec).
"""
import json
import os
import re
import sys
import time

DEADLINE = time.monotonic() + 23  # abaixo do timeout do backend (25 s)

# Prefixo do botao de tocar em cada idioma do Spotify.
PLAY_PREFIX = r"(?:Tocar|Play|Reproducir|Reproduzir)"
PAUSE_NAMES = {"pausar", "pause", "pausa"}
SEARCH_NAMES = ("o que você quer ouvir", "what do you want to play", "¿qué quieres reproducir")


class SpotifyAutomationError(Exception):
    pass


def left():
    return DEADLINE - time.monotonic()


def check_time(msg="O Spotify não respondeu a tempo."):
    if left() <= 0:
        raise SpotifyAutomationError(msg)


def find_spotify_window():
    import psutil
    from pywinauto import Desktop

    for win in Desktop(backend="uia").windows(class_name="Chrome_WidgetWin_1"):
        try:
            if psutil.Process(win.process_id()).name().lower() == "spotify.exe" and win.window_text():
                return win
        except Exception:
            continue
    return None


def get_window():
    win = find_spotify_window()
    if win:
        return win, False
    try:
        os.startfile("spotify:")  # abre o app desktop se estiver fechado
    except OSError as exc:
        raise SpotifyAutomationError(f"Não consegui abrir o Spotify: {exc}")
    while left() > 0:
        time.sleep(0.8)
        win = find_spotify_window()
        if win:
            time.sleep(2.0)  # deixa a UI terminar de carregar
            return win, False
    raise SpotifyAutomationError("O Spotify não abriu a tempo. Verifique se está instalado e logado.")


def buttons(win):
    """Todos os botoes da janela (nome, wrapper). Leitura de nome e uma chamada COM por elemento."""
    out = []
    try:
        items = win.descendants(control_type="Button")
    except Exception:
        return out
    for b in items:
        try:
            out.append(((b.element_info.name or "").strip(), b))
        except Exception:
            continue
    return out


def wait_ready(win):
    """Espera a interface (botao Voltar/Back e a busca) aparecer na arvore de acessibilidade."""
    while left() > 0:
        try:
            names = [n.lower() for n, _ in buttons(win)]
        except Exception:
            names = []
        if any(n in ("voltar", "back", "atrás") for n in names) and len(names) > 20:
            return
        time.sleep(0.6)
    raise SpotifyAutomationError("A interface do Spotify não carregou. Deixe o app aberto e logado.")


def find_play_button(win, name, exact_only=False):
    """Botao 'Tocar <name>'. Preferencia: nome exato; senao 'Tocar <name> de <autor>' (resultados de busca)."""
    exact = re.compile(rf"^{PLAY_PREFIX}\s+{re.escape(name)}$", re.IGNORECASE)
    loose = re.compile(rf"^{PLAY_PREFIX}\s+{re.escape(name)}(?:\s+de\s+.+|\s+by\s+.+)?$", re.IGNORECASE)
    items = buttons(win)
    for n, b in items:
        if exact.match(n):
            return b
    if not exact_only:
        for n, b in items:
            if loose.match(n):
                return b
    return None


def press(button):
    """Aciona o botao sem depender de ele estar visivel; cai no clique real se o padrao nao existir."""
    try:
        button.invoke()
        return
    except Exception:
        pass
    try:
        button.scroll_into_view()
    except Exception:
        pass
    button.click_input()


def is_playing(win):
    return any(n.lower() in PAUSE_NAMES for n, _ in buttons(win))


def search_and_play(win, name):
    import pyautogui
    import pyperclip

    pyautogui.FAILSAFE = False
    combo = None
    for c in win.descendants(control_type="ComboBox"):
        try:
            if any(s in (c.element_info.name or "").lower() for s in SEARCH_NAMES):
                combo = c
                break
        except Exception:
            continue
    if combo is None:
        raise SpotifyAutomationError("Não achei a busca do Spotify.")
    combo.click_input()
    time.sleep(0.3)
    pyautogui.hotkey("ctrl", "a")
    pyperclip.copy(name)  # colar preserva acentos
    pyautogui.hotkey("ctrl", "v")
    time.sleep(0.8)
    pyautogui.press("enter")
    # Resultados chegam de forma assincrona: tenta por ate ~8 s.
    end = min(time.monotonic() + 8, DEADLINE)
    while time.monotonic() < end:
        btn = find_play_button(win, name)
        if btn is not None:
            return btn
        time.sleep(0.7)
    return None


def play(name):
    win, _ = get_window()
    was_minimized = False
    try:
        was_minimized = win.is_minimized()
        if was_minimized:
            win.restore()
        time.sleep(0.8)
        wait_ready(win)
        check_time()

        # 1) Biblioteca: botao "Tocar <nome>" exato. A lista pode demorar um instante para carregar.
        btn = None
        end = min(time.monotonic() + 4, DEADLINE - 10)
        while btn is None:
            btn = find_play_button(win, name, exact_only=True)
            if btn is not None or time.monotonic() >= end:
                break
            time.sleep(0.6)
        source = "biblioteca"
        # 2) Busca.
        if btn is None:
            source = "busca"
            btn = search_and_play(win, name)
        if btn is None:
            raise SpotifyAutomationError(f'Playlist "{name}" não encontrada na biblioteca nem na busca.')

        if os.environ.get("SPOTIFY_DRY_RUN"):  # so para testar: acha o botao mas nao clica
            return {"ok": True, "dry": True, "source": source, "button": btn.element_info.name}
        press(btn)
        # confirma que comecou a tocar (o botao do player vira "Pausar")
        playing = False
        end = min(time.monotonic() + 3.5, DEADLINE)
        while time.monotonic() < end:
            if is_playing(win):
                playing = True
                break
            time.sleep(0.5)
        return {"ok": True, "source": source, "playing": playing}
    finally:
        if was_minimized:
            try:
                win.minimize()
            except Exception:
                pass


def main():
    if len(sys.argv) != 2 or not sys.argv[1].strip():
        print(json.dumps({"ok": False, "error": "Informe o nome da playlist."}))
        return 2
    name = sys.argv[1].strip()
    try:
        result = play(name)
    except SpotifyAutomationError as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        return 1
    except ImportError as exc:
        print(json.dumps({"ok": False, "error": f"Dependência Python ausente: {exc.name}. Rode o setup-windows.ps1."}, ensure_ascii=False))
        return 3
    except Exception as exc:  # noqa: BLE001 - qualquer falha de UI vira erro claro
        print(json.dumps({"ok": False, "error": f"Falha na automação do Spotify: {exc}"}, ensure_ascii=False))
        return 1
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
