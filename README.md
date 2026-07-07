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

Install Wails dependencies first.

Debian/Ubuntu:

```bash
sudo apt update

sudo apt install \
    build-essential \
    pkg-config \
    libgtk-3-dev \
    libwebkit2gtk-4.0-dev
```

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

# GitHub Actions

This repository contains a GitHub Actions workflow that automatically builds official releases.

Artifacts include:

```text
gomtr-win64.exe
gomtr-win32.exe
gomtr-linux-amd64
gomtr-macos-universal.zip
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
