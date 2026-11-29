# Easy-o-Route

**Install, configure and monitor [OmniRoute](https://github.com/diegosouzapw/OmniRoute) — the easy way.**
Live provider topology, a configuration center built on the *“Cheap AI for Real”* method, MEGABRAIN (several models + a judge), Portuguese and English.

🇧🇷 [Leia em português](README.pt-BR.md)

![Topology and configuration center](docs/screenshot-config.png)

## What it does

| | |
|---|---|
| **Install** | One double-click installs Node.js (via winget/Homebrew, if missing) and OmniRoute, starts it and opens the dashboard. Optional auto start with Windows. |
| **Configure** | Configuration center with a 30-day checklist, provider guide, **combo health** (dead, slow, unstable, small-context models), **Organize by the Golden Rule** (free first, paid last), Claude Code shortcuts and one-click links to every OmniRoute settings page. |
| **Monitor** | Live topology of your providers driven by real traffic, recent requests, CPU/memory, error count, and a **Savings** tab that compares your real spend with list prices — without overpromising. |
| **MEGABRAIN** | Creates a `megabrain` combo (OmniRoute *fusion* strategy): several models answer in parallel and a judge writes the final answer. |

Everything runs **on your computer**. The dashboard only accepts connections from `localhost`, and your OmniRoute key never reaches the browser.

## Requirements

- Windows 10/11, macOS or Linux
- Node.js 22.22.2+ or 24 LTS (the Windows installer can install it for you)
- OmniRoute (installed automatically if missing)

## Quick start

1. Download the latest **easy-o-route.zip** from [Releases](https://github.com/ferpa2505-art/Easy-O-Route/releases) and unzip it to a fixed folder.
2. **Windows:** double-click `INICIAR-Windows.bat`.  **Mac:** right-click `INICIAR-Mac-Linux.command` › Open.  **Linux:** `./INICIAR-Mac-Linux.command`
3. The first time, open OmniRoute (`http://localhost:20128`), set your password and create an API key with the **manage** scope. Paste it into the window when asked. It is saved only in `config.json`, on your computer.
4. The dashboard opens at `http://localhost:8080` (or the next free port). Click **⚙ Configure** and follow the **Start** tab.

Optional (Windows): `ATIVAR-inicio-automatico.bat` starts Easy-o-Route hidden at login and opens the dashboard as soon as OmniRoute is up. `DESATIVAR-…` turns it off, `PARAR-…` stops it, `ABRIR-PAINEL.bat` reopens the tab.

## Files

| File | Purpose |
|---|---|
| `easy-o-route.mjs` | Local bridge (Node, no dependencies): serves the dashboard, reads OmniRoute, configuration API |
| `dashboard.html` | Topology dashboard |
| `ez-app.html` | Configuration center + PT/EN translation |
| `INICIAR-Windows.bat`, `INICIAR-Mac-Linux.command` | Installers / launchers |
| `MEGABRAIN-criar-Windows.bat` | Terminal wizard to create the MEGABRAIN |
| `ATIVAR-…`, `DESATIVAR-…`, `PARAR-…`, `ABRIR-PAINEL.bat`, `iniciar-oculto.vbs` | Auto start (Windows) |

## Security

- Listens on `127.0.0.1` only; rejects other `Host` headers (DNS rebinding) and cross-site write requests.
- The **manage** key gives full control of OmniRoute. It stays in `config.json` — **never share or commit that file** (it is in `.gitignore`).
- OmniRoute itself may accept `/v1` calls from your local network without a key. On public Wi-Fi, enable “Require API key” in OmniRoute.
- Avoid cookie/personal-account (“web”) providers: they may break terms of use. Easy-o-Route warns when one is connected.

## Honest limits

- Free models are not equivalent to top paid models; they fail and are slower. The combo covers failures, it does not hide them.
- The OmniRoute “table cost” is a list-price estimate, not money you paid. The Savings tab shows ranges and assumptions.
- The topology draws a fixed set of providers; any other one appears under **Others / Compatible**.
- Tested on Windows with OmniRoute 3.8.5x. Mac/Linux follow the same logic but are less tested.

## The method

The configuration center follows the method of the book **“IA Barata de Verdade”** (*Cheap AI for Real*) by Fernando Paulino ([get the book](https://pay.hotmart.com/Y108719145Y)): free AIs at the front of the queue and paid ones last; models that accept large requests first; slow and unstable ones at the end; review the combo every 2–3 weeks; measure, compare and decide with your own numbers.

## Disclaimer

Independent project. Not produced, endorsed or approved by the OmniRoute authors or by any AI company mentioned. Names and logos belong to their owners. Prices and free quotas change without notice.

## License

[MIT](LICENSE) © 2026 Fernando Paulino
