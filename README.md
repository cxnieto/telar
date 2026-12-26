# Telar

A code editor for Windows that runs, debugs and explains code in many languages from one window. "Telar" is Spanish for loom: every file keeps a thread with a knot for each save, run, commit and AI edit, and clicking a knot takes you back to that moment.

![Home](docs/home.png)

## What it does

- **Runs 30 languages with one key (F5).** It finds the compiler or interpreter, compiles when needed and shows the output. `package.json`, Cargo, CMake, Go, .NET, Make, Gradle, Maven and Compose tasks show up on their own.
- **Understands the code.** Pyright and TypeScript 7 are built in. clangd, gopls, rust-analyzer and 19 more language servers connect when they are installed.
- **Debugs** Python, C, C++, Rust and C#: breakpoints with conditions, variables, watches, call stack and console.
- **AI that asks first.** Chat, inline edits (Ctrl+I), autocomplete, and an agent that shows each change before saving it. Works with Ollama, any OpenAI-compatible server or Claude, and with MCP tools.
- **Python notebooks** (`.ipynb`) with charts and a variable list, without installing Jupyter.
- **Git**: stage, commit, branches, history, diffs, blame and buttons to solve merge conflicts.
- **Views** for HTML with live reload, Markdown, CSV, SQLite, images and `.http` requests.
- **76 themes and 14 code fonts**, VS Code theme import, particles, living backgrounds and sounds. All of it can be turned off.
- Spanish and English, Vim keys, and VS Code, JetBrains or Sublime shortcuts.

## Install

Needs Node.js 22 or newer.

```powershell
npm ci
npm run dist
```

The installer and a portable zip are left in `release/`. The installer is not signed, so SmartScreen warns the first time. For development, use `npm run dev`.

## Safety

- A folder you have not trusted opens in restricted mode: no code, Git, language servers or agent.
- `.env` files, keys and certificates are never sent to the AI. The agent cannot leave the open folder with its file tools. A command you approve runs with your permissions.
- API keys are encrypted with the Windows account and are sent only over https or to your own computer.
- Telar has no telemetry.

## Limits

- It does not run VS Code extensions. It imports their themes.
- No debugger for JavaScript, Go, Java or PHP yet.
- No remote development over SSH and no live collaboration.
- Tested end to end: Python, C++ and TypeScript. The other languages, their servers and the Rust and C# debuggers are wired but not covered by the tests.

## Tests

```powershell
npm test
npm run e2e
```

`npm test` runs the unit tests. `npm run e2e` opens the real app and walks through 39 checks, with a fake AI server so no model is needed. It expects Python with `debugpy` and `matplotlib`, g++, gdb, clangd and Git.

## How it is built

Electron, TypeScript, React, Monaco, Shiki and xterm.js. `src/main` holds files, Git, processes and AI requests. `src/renderer` holds the interface. Language servers, debuggers, notebooks and MCP share one small JSON-RPC transport in `src/main/proc.ts`.

MIT License
