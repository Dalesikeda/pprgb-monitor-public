from __future__ import annotations

import logging
import os
import threading
import tkinter as tk
from datetime import datetime
from pathlib import Path
from tkinter import messagebox, ttk

try:
    import pyautogui
except ImportError:
    pyautogui = None


APP_NAME = "Jarvis Desktop Agent"
DATA_DIR = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "JarvisDesktop"
SCREENSHOT_DIR = DATA_DIR / "screenshots"
LOG_FILE = DATA_DIR / "agent.log"


class JarvisDesktopAgent:
    """M0 local shell: visible status, pause/stop, and user-triggered screenshots.

    This version deliberately has no remote command execution or network listener.
    """

    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.running = True
        self.paused = True
        self._lock = threading.Lock()

        DATA_DIR.mkdir(parents=True, exist_ok=True)
        SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
        logging.basicConfig(
            filename=LOG_FILE,
            level=logging.INFO,
            format="%(asctime)s %(levelname)s %(message)s",
            encoding="utf-8",
        )

        root.title(APP_NAME)
        root.geometry("440x300")
        root.minsize(400, 270)
        root.protocol("WM_DELETE_WINDOW", self.stop)

        frame = ttk.Frame(root, padding=18)
        frame.pack(fill="both", expand=True)

        ttk.Label(frame, text="JARVIS", font=("Segoe UI", 22, "bold")).pack(anchor="w")
        ttk.Label(frame, text="Windows 10 本地电脑代理", font=("Segoe UI", 10)).pack(anchor="w", pady=(0, 16))

        self.status_var = tk.StringVar(value="状态：已暂停（安全默认状态）")
        ttk.Label(frame, textvariable=self.status_var, font=("Segoe UI", 11, "bold")).pack(anchor="w", pady=(0, 12))

        controls = ttk.Frame(frame)
        controls.pack(fill="x")
        self.resume_button = ttk.Button(controls, text="启动本地代理", command=self.resume)
        self.resume_button.pack(side="left", padx=(0, 8))
        self.pause_button = ttk.Button(controls, text="暂停", command=self.pause, state="disabled")
        self.pause_button.pack(side="left", padx=(0, 8))
        ttk.Button(controls, text="截取屏幕", command=self.capture_screen).pack(side="left")

        ttk.Separator(frame).pack(fill="x", pady=16)
        ttk.Label(
            frame,
            text="当前版本仅提供本地状态与手动截图。远程任务、鼠标键盘自动操作尚未启用。",
            wraplength=390,
        ).pack(anchor="w")
        ttk.Label(frame, text=f"本地日志：{LOG_FILE}", wraplength=390).pack(anchor="w", pady=(10, 0))

        logging.info("Jarvis Desktop Agent started; remote execution disabled.")

    def resume(self) -> None:
        with self._lock:
            if not self.running:
                return
            self.paused = False
        self.status_var.set("状态：本地代理已启动；远程执行尚未启用")
        self.resume_button.configure(state="disabled")
        self.pause_button.configure(state="normal")
        logging.info("Local agent resumed.")

    def pause(self) -> None:
        with self._lock:
            self.paused = True
        self.status_var.set("状态：已暂停")
        self.resume_button.configure(state="normal")
        self.pause_button.configure(state="disabled")
        logging.info("Local agent paused.")

    def capture_screen(self) -> None:
        if pyautogui is None:
            messagebox.showerror("缺少依赖", "请先安装 requirements.txt 中的依赖。")
            return
        try:
            image = pyautogui.screenshot()
            stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
            path = SCREENSHOT_DIR / f"screen-{stamp}.png"
            image.save(path)
            logging.info("Screenshot saved locally: %s", path.name)
            messagebox.showinfo("截图完成", f"屏幕截图已保存在：\n{path}")
        except Exception as exc:
            logging.exception("Screenshot failed.")
            messagebox.showerror("截图失败", str(exc))

    def stop(self) -> None:
        with self._lock:
            self.running = False
            self.paused = True
        logging.info("Jarvis Desktop Agent stopped.")
        self.root.destroy()


def main() -> None:
    root = tk.Tk()
    JarvisDesktopAgent(root)
    root.mainloop()


if __name__ == "__main__":
    main()
