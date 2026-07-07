# L1 GoMTR

L1 GoMTR is a lightweight ping, traceroute and MTR-style network diagnostic tool written in Go, with both a CLI and a Wails/React desktop GUI.

The project is split into two Go modules:

```text
mtr-lite/      CLI and reusable diagnostic packages
mtr-lite-gui/  Wails desktop interface
```

## Features

- Ping with packet count or continuous mode
- MTR mode with per-hop statistics
- IPv4, IPv6 and auto selection
- PTR/reverse DNS lookup
- Basic WHOIS lookup
- Latency, packet loss and jitter statistics
- GUI with light/dark mode, charts and TXT/JSON export

## Requirements

### Common

- Go `1.26.4` or newer
- Git

### GUI

- Node.js and npm
- Wails CLI v2:

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@latest
```

Check your setup:

```bash
wails doctor
```

## Build the CLI

### Windows

```powershell
cd mtr-lite
go mod download
go build -o mtr-lite.exe
```

If Go reports a VCS stamping error, build with:

```powershell
go build -buildvcs=false -o mtr-lite.exe
```

Run examples:

```powershell
.\mtr-lite.exe 8.8.8.8
.\mtr-lite.exe -mtr -ptr 8.8.8.8
.\mtr-lite.exe -mtr -c 20 -interval-ms 500 -ptr -whois google.com
.\mtr-lite.exe -trace -max-hops 30 -probes 3 8.8.8.8
```

### Linux

```bash
cd mtr-lite
go mod download
go build -o mtr-lite
```

Run examples:

```bash
./mtr-lite 8.8.8.8
./mtr-lite -mtr -ptr 8.8.8.8
./mtr-lite -mtr -c 20 -interval-ms 500 -ptr -whois google.com
./mtr-lite -trace -max-hops 30 -probes 3 8.8.8.8
```

### ICMP Permissions

Ping/traceroute style tools may require elevated permissions depending on the OS, firewall and socket implementation.

On Linux, run with `sudo` if needed:

```bash
sudo ./mtr-lite -mtr 8.8.8.8
```

Or grant raw socket capability to the binary:

```bash
sudo setcap cap_net_raw+ep ./mtr-lite
```

On Windows, run PowerShell or the executable as Administrator if probes fail due to permissions.

## Build the GUI

### Windows

```powershell
cd mtr-lite-gui
go mod download
cd frontend
npm install
npm run build
cd ..
wails build -clean
```

The executable will be created at:

```text
mtr-lite-gui/build/bin/l1-gomtr.exe
```

For local development with hot reload:

```powershell
cd mtr-lite-gui
wails dev
```

### Linux

Install Wails Linux dependencies first. On Debian/Ubuntu:

```bash
sudo apt update
sudo apt install -y build-essential pkg-config libgtk-3-dev libwebkit2gtk-4.0-dev
```

Depending on your distribution/Wails version, WebKitGTK package names may differ. If `wails doctor` reports missing packages, follow its suggested package list.

Build:

```bash
cd mtr-lite-gui
go mod download
cd frontend
npm install
npm run build
cd ..
wails build -clean
```

The executable will be created under:

```text
mtr-lite-gui/build/bin/
```

For local development:

```bash
cd mtr-lite-gui
wails dev
```

## Cross-building Notes

The CLI can usually be cross-compiled with Go:

```bash
cd mtr-lite
GOOS=windows GOARCH=amd64 go build -o mtr-lite.exe
GOOS=linux GOARCH=amd64 go build -o mtr-lite
```

On Windows PowerShell:

```powershell
cd mtr-lite
$env:GOOS="windows"; $env:GOARCH="amd64"; go build -o mtr-lite.exe
$env:GOOS="linux"; $env:GOARCH="amd64"; go build -o mtr-lite
$env:GOOS=""; $env:GOARCH=""
```

The GUI is a native desktop app and is best built on the target OS because Wails depends on native WebView/WebKit toolchains.

## GitHub Actions Builds

This repository includes a GitHub Actions workflow at:

```text
.github/workflows/build.yml
```

It runs automatically on every push to `main` and can also be started manually from the GitHub Actions tab with `workflow_dispatch`.

The workflow builds the GUI on native runners and publishes a downloadable artifact named `l1-gomtr-build`. Inside that artifact there is a `build/` folder with:

```text
l1-gomtr-win64.exe
l1-gomtr-win32.exe
l1-gomtr-linux-amd64
l1-gomtr-macos-universal.zip
```

The macOS artifact is zipped because macOS apps are `.app` bundles, which are directories.

To download:

1. Open the repository on GitHub.
2. Go to **Actions**.
3. Open the latest successful **Build L1 GoMTR** run.
4. Download the `l1-gomtr-build` artifact.

Notes:

- Windows users normally only need the `.exe`.
- Linux users may need to make the file executable with `chmod +x l1-gomtr-linux-amd64`.
- macOS users need to unzip `l1-gomtr-macos-universal.zip`.
- The macOS app is not signed/notarized by default, so Gatekeeper may warn on first open.
- The root `build/` folder is ignored by Git because it is generated output.

## Project Layout

```text
mtr-lite/
  main.go                  CLI entrypoint
  internal/app/            orchestration and summary models
  internal/dns/            DNS and PTR lookup
  internal/ping/           ICMP ping
  internal/traceroute/     traceroute probes
  internal/whois/          WHOIS lookup

mtr-lite-gui/
  app.go                   Wails backend bindings
  frontend/                React frontend
  build/                   Wails build assets and output
  wails.json               Wails project config
```

## Useful Commands

Run tests:

```bash
cd mtr-lite
go test ./...

cd ../mtr-lite-gui
go test ./...
```

Format Go code:

```bash
gofmt -w mtr-lite mtr-lite-gui
```

Clean local build artifacts:

```bash
rm -rf mtr-lite/.gocache mtr-lite/.gotmp
rm -rf mtr-lite-gui/.gocache mtr-lite-gui/.gotmp
rm -rf mtr-lite-gui/frontend/dist
```

On Windows PowerShell:

```powershell
Remove-Item -Recurse -Force mtr-lite\.gocache,mtr-lite\.gotmp -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force mtr-lite-gui\.gocache,mtr-lite-gui\.gotmp -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force mtr-lite-gui\frontend\dist -ErrorAction SilentlyContinue
```

## GitHub Checklist

Before publishing:

- Confirm `mtr-lite-gui/build/bin/` binaries are ignored or intentionally released separately.
- Do not commit local cache folders such as `.gocache` or `.gotmp`.
- Run `go test ./...` in both modules.
- Run `npm run build` in `mtr-lite-gui/frontend`.
- Add screenshots or release binaries if desired.

## License

Add a license before publishing publicly, for example MIT, Apache-2.0 or a private/proprietary license.
