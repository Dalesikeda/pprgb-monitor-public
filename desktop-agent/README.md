# Jarvis Desktop Agent (Windows 10)

This is the local foundation for the Jarvis Desktop AI project.

## Current status: M0 scaffold

- Visible Windows desktop window.
- Explicit start / pause / stop controls.
- User-triggered screenshot saved locally under %LOCALAPPDATA%\\JarvisDesktop\\screenshots.
- Local log file under %LOCALAPPDATA%\\JarvisDesktop\\agent.log.
- No network listener, no remote command execution, and no automatic mouse/keyboard actions yet.

## Requirements

- Windows 10
- Python 3.11 or newer
- A normal, non-administrator Windows account is sufficient for the initial version.

## Run

Open PowerShell in this folder:

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
python agent.py
```

If PowerShell blocks activation, run the program using the full interpreter path instead:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe agent.py
```

## Safety

Keep the agent paused when it is not in use. Do not expose a local control port. Remote pairing and task execution will be added only after the authenticated outbound task bridge and approval policy are implemented.
