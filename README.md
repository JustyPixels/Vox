<div align="center">
  <img src="docs/assets/vox-logo.svg" alt="Vox Logo" width="104" height="104" />
  <h1>Vox</h1>
  <p><strong>Fast, private, self-hosted-first voice, video, and text communication.</strong></p>
  <p>
    <a href="https://justypixels.github.io/Vox/"><img src="https://img.shields.io/badge/Website-justypixels.github.io%2FVox-14b8a6?style=for-the-badge" alt="Website" /></a>
    <a href="https://github.com/JustyPixels/Vox/releases/tag/v0.1.0"><img src="https://img.shields.io/badge/Release-v0.1.0-0f172a?style=for-the-badge&logo=github" alt="Release v0.1.0" /></a>
    <a href="https://github.com/JustyPixels/Vox-Server"><img src="https://img.shields.io/badge/Server_Repo-Vox--Server-1e293b?style=for-the-badge&logo=docker" alt="Vox Server" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-0f766e?style=for-the-badge" alt="MIT License" /></a>
    <a href="https://ko-fi.com/justypixels"><img src="https://img.shields.io/badge/Support-Ko--fi-ff5e5b?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support on Ko-fi" /></a>
  </p>
  <p>
    <a href="https://justypixels.github.io/Vox/">Website</a> ·
    <a href="https://github.com/JustyPixels/Vox/releases/tag/v0.1.0">Download Windows (Setup / Portable)</a> ·
    <a href="https://github.com/JustyPixels/Vox-Server">Self-Host Server</a> ·
    <a href="docs/user-guide.md">User Guide</a> ·
    <a href="https://ko-fi.com/justypixels">Support</a>
  </p>
</div>

<hr />

<p align="center">
  <strong>Vox</strong> combines the familiar community ergonomics of Discord and TeamSpeak with a lean <strong>Rust + Tauri v2 + React 19</strong> desktop client, a <strong>Native Rust Media Engine</strong> for P2P calls, and a self-hostable <strong>Axum + PostgreSQL 17 + LiveKit + Coturn</strong> backend — with <strong>zero telemetry</strong> and zero reliance on central cloud servers.
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Hybrid Voice &amp; Video Routing</h3>
      <p>1:1 and 2–3 person calls run peer-to-peer through the Native Rust Media Engine (<code>cpal</code> + WebRTC + Opus + Coturn). 4+ participants, community voice channels, 3-party screen sharing, and <code>Prefer SFU</code> automatically route via your own LiveKit SFU with simulcast.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Privacy &amp; Security First</h3>
      <p>Argon2id password hashing, Ed25519 access JWTs, rotating refresh tokens stored in the OS Keyring, server-authoritative 64-bit RBAC, magic-byte validated uploads (<code>infer</code>), and optional P2P IP-hiding via TURN relay or SFU.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Offline-Ready Desktop Client</h3>
      <p>SQLite WAL local message cache and persistent retry outbox, <code>@tanstack/react-virtual</code> virtualized message lists, global Push-to-Talk, VAD loopback testing, and native OS notifications with DND &amp; mute rules.</p>
    </td>
    <td width="50%" valign="top">
      <h3>1-Command Self-Hosted Setup</h3>
      <p>Deploy on Linux (<code>setup.sh</code>) or Windows (<code>setup.ps1</code> / <code>setup.cmd</code>) with automated secret generation and 5 built-in modes: Standard 80/443, Custom Port + DNS-01, Cloudflare Tunnel, Tailscale, or Local + Mailpit.</p>
    </td>
  </tr>
</table>

---

## Repositories

| Repository | Purpose | Link |
| :--- | :--- | :--- |
| **`JustyPixels/Vox`** | Desktop client (`vox-desktop`), shared `vox-protocol`, GitHub Pages website (`site/`), Windows releases | [github.com/JustyPixels/Vox](https://github.com/JustyPixels/Vox) |
| **`JustyPixels/Vox-Server`** | Self-hosted server (`vox-server`), PostgreSQL 17 migrations, Docker Compose stack, admin & backup guides | [github.com/JustyPixels/Vox-Server](https://github.com/JustyPixels/Vox-Server) |

---

## Download `v0.1.0` (Windows x64)

Grab the latest installers and checksums from [Releases](https://github.com/JustyPixels/Vox/releases/tag/v0.1.0):

- **Installer:** `Vox_0.1.0_x64-setup.exe`
- **Portable:** `Vox_0.1.0_x64-portable.zip`
- **Checksums:** `SHA256SUMS.txt`

```powershell
# Verify SHA-256 before running
Get-FileHash .\Vox_0.1.0_x64-setup.exe -Algorithm SHA256
```

---

## Documentation & Guides

- **End Users:** [User Guide](docs/user-guide.md)
- **Server Operators:** [Admin Guide](docs/deployment/admin-guide.md) · [Backup & Restore](docs/deployment/backup-restore-guide.md) · [Troubleshooting](docs/deployment/troubleshooting-guide.md) · [Configuration Reference](docs/deployment/configuration-guide.md)
- **Architecture & Security:** [System Architecture](docs/architecture/system-architecture.md) · [Media Architecture](docs/architecture/media-architecture.md) · [Threat Model](docs/security/threat-model.md) · [Phase 12 Stability & Security Audit](docs/development/phase-12-stability-security-audit.md)
- **Community:** [Contributing](CONTRIBUTING.md) · [Security Policy](SECURITY.md) · [MIT License](LICENSE)

---

<div align="center">
  <h3>Support Vox Development</h3>
  <p>Vox is free, open-source (MIT), and built independently without ads or telemetry.</p>
  <a href="https://ko-fi.com/justypixels">
    <img src="https://img.shields.io/badge/Buy_Me_a_Coffee_on-Ko--fi-ff5e5b?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support on Ko-fi" />
  </a>
</div>
