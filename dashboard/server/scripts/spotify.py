"""Toca uma playlist no Spotify Desktop (Windows) por automacao de UI.

Uso: python spotify.py "Nome exato da playlist"
Saida: uma linha JSON. {"ok": true} ou {"ok": false, "error": "..."}
Codigo de saida 0 em sucesso, diferente de 0 em falha.

Fluxo (spec 3.8): achar/abrir a janela -> foco -> Ctrl+K -> digitar o nome ->
escolher a playlist nos resultados -> clicar em Play. Se o UIA nao expuser os
controles, cai para teclas via pyautogui.

AVISO: automacao de UI e fragil a mudancas do Spotify (ver riscos da spec).
"""
import json
import os
import sys
import time

DEADLINE = time.monotonic() + 18  # abaixo do timeout de 20 s do backend
PLAY_NAMES = {"play", "tocar", "reproduzir"}


class SpotifyAutomationError(Exception):
    pass


def left():
    return DEADLINE - time.monotonic()


def check_time():
    if left() <= 0:
        raise SpotifyAutomationError("O Spotify não respondeu a tempo.")


def find_spotify_window():
    import psutil
    from pywinauto import Desktop

    for win in Desktop(backend="uia").windows(class_name="Chrome_WidgetWin_1"):
        try:
            if psutil.Process(win.process_id()).name().lower() == "spotify.exe":
                if win.window_text():  # ignora janelas auxiliares sem titulo
                    return win
        except Exception:
            continue
    return None


def get_window():
    win = find_spotify_window()
    if win:
        return win
    try:
        os.startfile("spotify:")  # abre o app desktop se estiver fechado
    except OSError as exc:
        raise SpotifyAutomationError(f"Não consegui abrir o Spotify: {exc}")
    while left() > 0:
        time.sleep(0.8)
        win = find_spotify_window()
        if win:
            time.sleep(1.5)  # deixa a UI terminar de carregar
            return win
    raise SpotifyAutomationError("O Spotify não abriu a tempo. Verifique se está instalado e logado.")


def focus(win):
    try:
        if win.is_minimized():
            win.restore()
        win.set_focus()
    except Exception:
        import pyautogui

        rect = win.rectangle()
        pyautogui.click(rect.left + 20, rect.top + 10)
    time.sleep(0.4)


def paste_text(text):
    import pyautogui
    import pyperclip

    pyperclip.copy(text)  # colar preserva acentos e caracteres especiais
    pyautogui.hotkey("ctrl", "v")


def click_by_name(win, names, control_types, exact=True):
    """Procura um controle pelo nome. Retorna True se clicou."""
    wanted = {n.casefold() for n in names}
    for ctype in control_types:
        try:
            candidates = win.descendants(control_type=ctype)
        except Exception:
            continue
        for c in candidates:
            try:
                text = (c.window_text() or "").strip().casefold()
            except Exception:
                continue
            if not text:
                continue
            if (exact and text in wanted) or (not exact and any(w in text for w in wanted)):
                c.click_input()
                return True
    return False


def play(playlist):
    import pyautogui

    pyautogui.FAILSAFE = False
    win = get_window()
    focus(win)
    check_time()

    # Busca global
    pyautogui.hotkey("ctrl", "k")
    time.sleep(0.5)
    pyautogui.hotkey("ctrl", "a")
    paste_text(playlist)
    time.sleep(1.2)
    pyautogui.press("enter")
    time.sleep(1.8)
    check_time()

    # Escolhe a playlist pelo nome exato (UIA); senao tenta o primeiro resultado por teclado.
    found = click_by_name(win, [playlist], ["Hyperlink", "ListItem", "Text", "Button"], exact=True)
    if not found:
        found = click_by_name(win, [playlist], ["Hyperlink", "ListItem", "Text", "Button"], exact=False)
    if not found:
        raise SpotifyAutomationError(f'Playlist "{playlist}" não encontrada nos resultados.')
    time.sleep(1.5)
    check_time()

    # Botao Play da pagina da playlist
    if not click_by_name(win, PLAY_NAMES, ["Button"], exact=False):
        # Fallback por teclado: foca a pagina e usa Espaco para tocar/pausar.
        pyautogui.press("space")


def main():
    if len(sys.argv) != 2 or not sys.argv[1].strip():
        print(json.dumps({"ok": False, "error": "Informe o nome da playlist."}))
        return 2
    playlist = sys.argv[1].strip()
    try:
        play(playlist)
    except SpotifyAutomationError as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        return 1
    except ImportError as exc:
        print(json.dumps({"ok": False, "error": f"Dependência Python ausente: {exc.name}. Rode o setup-windows.ps1."}, ensure_ascii=False))
        return 3
    except Exception as exc:  # noqa: BLE001 - qualquer falha de UI vira erro claro
        print(json.dumps({"ok": False, "error": f"Falha na automação do Spotify: {exc}"}, ensure_ascii=False))
        return 1
    print(json.dumps({"ok": True}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
