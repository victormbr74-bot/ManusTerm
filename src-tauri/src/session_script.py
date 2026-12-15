import contextlib
import runpy
import sys
import time
from pathlib import Path


def encode(value):
    data = str(value).encode("utf-16-be", errors="surrogatepass")
    return data.hex()


def request(action, value=""):
    send_message(action, value)
    return bytes.fromhex(sys.stdin.readline()).decode("utf-16-be", errors="surrogatepass")


def send_message(action, value=""):
    print("MT", action, encode(value), sep="\t", file=sys.__stdout__, flush=True)


class Session:
    Connected = True
    LogFileName = ""
    _file = None

    def SetStatusText(self, value):
        request("status", value)

    def Log(self, enabled):
        if self._file:
            self._file.close()
            self._file = None
        if enabled:
            self._file = open(self.LogFileName, "a", encoding="utf-8", newline="")

    def record(self, value):
        if self._file:
            self._file.write(value)


class Screen:
    Synchronous = False
    IgnoreEscape = False
    MatchIndex = 0

    def __init__(self, session):
        self._session = session

    def Send(self, value):
        request("send", value)

    def ReadString(self, *prompts):
        seconds = 0
        if prompts and isinstance(prompts[-1], (int, float)):
            *prompts, seconds = prompts
        if len(prompts) == 1 and isinstance(prompts[0], (list, tuple)):
            prompts = prompts[0]
        value = "\t".join((str(seconds), *(encode(prompt) for prompt in prompts)))
        index, text = request("read", value).split("\t", 1)
        self.MatchIndex = int(index)
        self._session.record(text + (prompts[self.MatchIndex - 1] if self.MatchIndex else ""))
        return text

    def WaitForString(self, *prompts):
        return self.WaitForStrings(*prompts) > 0

    def WaitForStrings(self, *prompts):
        self.ReadString(*prompts)
        return self.MatchIndex

    @property
    def Rows(self):
        return int(request("rows"))

    @property
    def Columns(self):
        return int(request("columns"))

    @property
    def CurrentRow(self):
        return int(request("row"))

    def Get(self, top, left, bottom, right):
        return request("screen", "\t".join(map(str, (top, left, bottom, right))))

    def Clear(self):
        request("clear")


class Crt:
    def __init__(self, path):
        self.ScriptFullName = path
        self.Session = Session()
        self.Screen = Screen(self.Session)

    def Sleep(self, milliseconds):
        time.sleep(milliseconds / 1000)


path = sys.argv[1]
sys.argv = [path]
sys.path.insert(0, str(Path(path).parent))
crt = Crt(path)
try:
    with contextlib.redirect_stdout(sys.stderr):
        runpy.run_path(path, init_globals={"crt": crt}, run_name="__main__")
except SystemExit as error:
    if error.code not in (None, 0):
        send_message("error", f"SystemExit {error.code}")
        sys.exit(1)
except Exception as error:
    send_message("error", f"{type(error).__name__}: {error}")
    sys.exit(1)
finally:
    crt.Session.Log(False)
send_message("done")
