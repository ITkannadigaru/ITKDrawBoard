# ITKDraw Board

ITKDraw Board is a local-first architecture and teaching canvas built with React,
TypeScript, Vite, and Excalidraw. The desktop shell uses Tauri 2 and the native
macOS WebView; it does not bundle Chromium.

The existing Excalidraw canvas and local icon libraries remain the application
frontend. The current board is persisted in the WebView's IndexedDB. Project
folders, external-drive-backed project storage, and recovery tools are not yet
implemented.

## Requirements

- Node.js and npm
- Rust stable toolchain and macOS Xcode Command Line Tools to run/package Tauri

See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for
platform setup.

For the Rust toolchain installed on this external SSD, set these variables in
each terminal used for desktop development:

```sh
export RUSTUP_HOME=/Volumes/ManojData/ITKDrawBoard/toolchain/rustup
export CARGO_HOME=/Volumes/ManojData/ITKDrawBoard/toolchain/cargo
export PATH="$CARGO_HOME/bin:$PATH"
```

## Development

```sh
npm install
npm run dev
```

To run the same frontend in the Tauri desktop window:

```sh
npm run desktop:dev
```

## Build

```sh
npm run build
npm run desktop:build:mac
```

The Tauri build produces a macOS `.app` bundle and `.dmg` under
`src-tauri/target/release/bundle/`. Build output stays inside the project tree;
copy the app to `/Applications` when ready to install it.

Unsigned personal builds may trigger macOS Gatekeeper. For local use, open the
app using Finder's **Open** action and follow the macOS confirmation. Do not
disable Gatekeeper globally. Distribution outside personal use requires proper
code signing and notarization.
