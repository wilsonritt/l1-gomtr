# GoMTR

GoMTR is a lightweight, cross-platform network diagnostic tool written in Go, providing both a CLI and a modern desktop GUI built with Wails and React.

Inspired by the traditional MTR utility, GoMTR combines Ping, Traceroute and MTR-style diagnostics into a single application with native support for Windows, Linux and macOS.

The project is split into two Go modules:

```text
mtr-lite/      CLI and reusable diagnostic packages
mtr-lite-gui/  Wails desktop interface
```

---

# About

The goal of GoMTR is to provide a modern, native network troubleshooting tool that is:

- Lightweight
- Fast
- Cross-platform
- Easy to audit
- Free to use

Unlike many existing network utilities, GoMTR focuses on transparency, usability and modern desktop integration while remaining faithful to traditional networking tools.

---

# Security & Transparency

Network diagnostic applications often require elevated privileges (Administrator, root or raw socket capabilities) to send ICMP packets.

For that reason, the complete source code is publicly available so anyone can inspect, audit and verify exactly what the application does.

Official release binaries are built directly from this repository through GitHub Actions, allowing users to verify that released artifacts correspond to the published source code.

GoMTR does **not** collect telemetry, analytics or personal information.

---

# Features

Current features include:

- Ping
- Traceroute
- MTR mode
- IPv4
- IPv6
- Automatic IP version selection
- Reverse DNS (PTR)
- WHOIS lookup
- Per-hop latency statistics
- Packet loss statistics
- Jitter calculation
- Modern desktop GUI
- Light/Dark theme
- TXT export
- JSON export

---

# Roadmap

Planned features include:

- ASN lookup
- GeoIP lookup
- BGP information
- MPLS label decoding
- TCP probes
- UDP probes
- Paris Traceroute
- Packet capture export
- Historical charts
- Plugin architecture
- Additional export formats

---

# Requirements

## Common

- Go 1.26.4 or newer
- Git

## GUI

- Node.js
- npm
- Wails CLI v2

Install Wails:

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@latest
```

Verify your environment:

```bash
wails doctor
```

---

# Build the CLI

## Windows

```powershell
cd mtr-lite
go mod download
go build -o gomtr.exe
```

If Go reports a VCS stamping error:

```powershell
go build -buildvcs=false -o gomtr.exe
```

Examples:

```powershell
.\gomtr.exe 8.8.8.8
.\gomtr.exe -mtr -ptr 8.8.8.8
.\gomtr.exe -mtr -c 20 -interval-ms 500 -ptr -whois google.com
.\gomtr.exe -trace -max-hops 30 -probes 3 8.8.8.8
```

---

## Linux

```bash
cd mtr-lite
go mod download
go build -o gomtr
```

Examples:

```bash
./gomtr 8.8.8.8
./gomtr -mtr -ptr 8.8.8.8
./gomtr -mtr -c 20 -interval-ms 500 -ptr -whois google.com
./gomtr -trace -max-hops 30 -probes 3 8.8.8.8
```

---

# ICMP Permissions

Ping and traceroute utilities may require elevated privileges depending on the operating system.

## Linux

Run with sudo:

```bash
sudo ./gomtr
```

Or grant raw socket capability:

```bash
sudo setcap cap_net_raw+ep ./gomtr
```

## Windows

Run the application as Administrator if ICMP probes fail because of operating system restrictions.

---

# Build the GUI

## Windows

```powershell
cd mtr-lite-gui
go mod download

cd frontend
npm install
npm run build

cd ..

wails build -clean
```

The executable will be generated at:

```text
mtr-lite-gui/build/bin/gomtr-l1-sistemas.exe
```

Development mode:

```powershell
wails dev
```

---

## Linux

Install Wails dependencies first. The Linux GUI uses the system WebKitGTK runtime, so the release artifact is not a fully static binary.

Debian/Ubuntu:

```bash
sudo apt update

sudo apt install \
    build-essential \
    pkg-config \
    libgtk-3-dev \
    libwebkit2gtk-4.0-dev
```

To run a downloaded release on Debian/Ubuntu/Mint, choose the artifact that matches the WebKitGTK version available in the distribution:

```text
l1-gomtr-linux-amd64-webkit40.tar.gz  Ubuntu 22.04, Linux Mint 21 and derivatives
l1-gomtr-linux-amd64-webkit41.tar.gz  Ubuntu 24.04, Linux Mint 22 and derivatives
```

Linux Mint 22/Ubuntu 24.04 use WebKitGTK 4.1:

```bash
sudo apt update
sudo apt install libgtk-3-0t64 libwebkit2gtk-4.1-0
```

Linux Mint 21/Ubuntu 22.04 use WebKitGTK 4.0:

```bash
sudo apt update
sudo apt install libgtk-3-0 libwebkit2gtk-4.0-37
```

If you see one of these errors, the binary and installed WebKitGTK runtime do not match:

```text
error while loading shared libraries: libwebkit2gtk-4.0.so.37: cannot open shared object file
error while loading shared libraries: libwebkit2gtk-4.1.so.0: cannot open shared object file
```

Linux releases are distributed as `.tar.gz` packages with an `install-linux-deps.sh` helper and a `README-LINUX.txt`.

Then build:

```bash
cd mtr-lite-gui

go mod download

cd frontend
npm install
npm run build

cd ..

wails build -clean
```

Development mode:

```bash
wails dev
```

---

## macOS

The macOS GUI is distributed as `l1-gomtr-macos-universal.zip`.

Official CI builds are ad-hoc signed so the bundle structure is valid, but they are not notarized by Apple. On first open, macOS Gatekeeper may block the app. Use one of these options:

```bash
xattr -dr com.apple.quarantine "L1 GoMTR.app"
```

Or right-click the app in Finder, choose **Open**, and confirm.

For a frictionless public macOS release, build with an Apple Developer ID certificate and notarize the zip before distribution.

# GitHub Actions

This repository contains a GitHub Actions workflow that automatically builds official releases.

Artifacts include:

```text
gomtr-win64.exe
gomtr-win32.exe
l1-gomtr-linux-amd64-webkit40.tar.gz
l1-gomtr-linux-amd64-webkit41.tar.gz
l1-gomtr-macos-universal.zip
```

Each official binary is generated directly from this repository to improve transparency and reproducibility.

---

# Project Layout

```text
mtr-lite/
  main.go
  internal/
    app/
    dns/
    ping/
    traceroute/
    whois/

mtr-lite-gui/
  app.go
  frontend/
  build/
  wails.json
```

---

# Useful Commands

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

---

# Contributing

Bug reports, feature requests and Pull Requests are always welcome.

Please open an Issue before implementing major changes so the proposed solution can be discussed first.

By submitting code to this repository, you agree that your contribution may be incorporated into the project under its license.

---

# Philosophy

GoMTR aims to remain:

- Native
- Lightweight
- Fast
- Cross-platform
- Easy to audit
- Community friendly

The project prioritizes reliability, transparency and simplicity over feature bloat.

---

# License

GoMTR is distributed under the **GoMTR Source-Available License (GSAL)**.

The complete source code is publicly available so users can audit the application and verify its behavior.

You may:

- View the source code
- Compile it yourself
- Use the software free of charge
- Submit Pull Requests

You may not:

- Redistribute modified versions
- Redistribute modified binaries
- Commercially redistribute the software
- Create commercial derivative works without prior written permission

See the LICENSE file for the complete license terms.

---

Maintained by **L1 Consultoria**.
