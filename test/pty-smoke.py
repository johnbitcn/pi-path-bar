"""Exercise Reading mode and resizing with the locked Pi CLI on a real PTY."""

import json
import os
from pathlib import Path
import pty
import re
import select
import shutil
import signal
import tempfile
import termios
import time


ROOT = Path(__file__).resolve().parents[1]
PI = ROOT / "node_modules/@earendil-works/pi-coding-agent"
ANSI = re.compile(rb"\x1b(?:\][^\x07]*?(?:\x07|\x1b\\)|\[[0-?]*[ -/]*[@-~]|.)")
PROJECT = b"path-bar-smoke-project"
DRAFT = b"keep-this-draft"


def expect(fd, description, matches):
    output = b""
    deadline = time.monotonic() + 8
    while (remaining := deadline - time.monotonic()) > 0:
        if not select.select([fd], [], [], remaining)[0]:
            break
        try:
            chunk = os.read(fd, 65536)
        except OSError:
            break
        if not chunk:
            break
        output += chunk
        if matches(output, ANSI.sub(b"", output)):
            return
    raise AssertionError(f"{description}: {output[-1200:].decode(errors='replace')!r}")


def smoke(home):
    work = home / PROJECT.decode()
    work.mkdir()
    agent = home / "agent"
    agent.mkdir()
    (agent / "settings.json").write_text('{"quietStartup":true,"enableAnalytics":false}')
    cli = PI / json.loads((PI / "package.json").read_text())["bin"]["pi"]
    node = shutil.which("node")
    if not node:
        raise SystemExit("node is required")
    args = [node, str(cli), "--no-session", "--no-approve", "--no-extensions",
            "--no-mcp", "--no-skills", "--no-prompt-templates", "--no-themes",
            "--no-context-files", "--tui-mode", "fullscreen",
            "-e", str(ROOT / "src/index.ts"), "-e", str(ROOT / "src/reading-mode.ts")]
    env = {"HOME": str(home), "PATH": os.environ["PATH"], "TERM": "xterm-256color",
           "PI_CODING_AGENT_DIR": str(agent), "PI_OFFLINE": "1"}
    pid, fd = pty.fork()
    if pid == 0:
        termios.tcsetwinsize(0, (24, 96))
        os.chdir(work)
        os.execve(node, args, env)

    try:
        expect(fd, "Path Bar renders", lambda _, text: PROJECT in text)
        os.write(fd, DRAFT)
        expect(fd, "Draft renders", lambda _, text: DRAFT in text)
        os.write(fd, b"\x1b[27;3u")  # Alt+Esc in Kitty CSI-u, not ambiguous double Esc.
        expect(fd, "Reading mode hides the editor and Path Bar",
               lambda raw, text: b"\x1b[2K" in raw and PROJECT not in text and DRAFT not in text)
        os.write(fd, b"\x1b")
        expect(fd, "Esc restores the draft and Path Bar",
               lambda _, text: DRAFT in text and PROJECT in text)
        termios.tcsetwinsize(fd, (24, 24))
        expect(fd, "Narrow viewport redraws", lambda _, text: DRAFT in text)
        termios.tcsetwinsize(fd, (24, 96))
        expect(fd, "Wide viewport redraws", lambda _, text: DRAFT in text and PROJECT in text)
    finally:
        try:
            os.kill(pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        os.close(fd)
        os.waitpid(pid, 0)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="pi-path-bar-pty-") as tmp:
        smoke(Path(tmp))
    print("Pi fullscreen: Reading mode, draft restoration, and resize checks passed.")
