const CHANNELS = {
  general: {
    title: "# general",
    badge: "P2P · Native Rust",
    messages: [
      { author: "Alice", time: "22:14", text: "Server is up on PostgreSQL 17 + Caddy TLS!" },
      { author: "JustyPixels", time: "22:15", text: "Voice latency is ~18ms on the native Rust P2P engine." },
    ],
  },
  releases: {
    title: "# releases",
    badge: "v0.2.0 · Signed Checksums",
    messages: [
      { author: "Vox Bot", time: "22:00", text: "Vox v0.2.0 (Phase 14) is live: 60fps Hardware WGC Screen Capture, Rust RNNoise AI Noise Suppression, Fullscreen/PiP Watch Mode & Separate Screen Audio Volume." },
      { author: "Bob", time: "22:03", text: "Verified SHA-256 and switched routing to Prefer SFU." },
    ],
  },
  lounge: {
    title: "🔊 Lounge SFU",
    badge: "LiveKit SFU · Simulcast",
    messages: [
      { author: "Carol", time: "22:18", text: "Sharing 1080p60 screen with system audio." },
      { author: "Alice", time: "22:19", text: "Active speaker ring + per-user volume sliders work great." },
    ],
  },
};

const ROUTING_SCENARIOS = {
  p2p: {
    mid: "Direct DTLS-SRTP<br /><span>Coturn ICE / TURN</span>",
    title: "Direct P2P via Native Rust Media Engine",
    desc: "1:1 and 2–3 person voice calls negotiate ICE/DTLS/SRTP directly through webrtc-rs and cpal with ephemeral HMAC-SHA1 Coturn fallback—minimizing latency without touching an SFU.",
    tags: ["cpal WASAPI / ALSA / CoreAudio", "Coturn Relay-Only Optional", "Zero SFU Hop"],
  },
  screenshare: {
    mid: "LiveKit SFU<br /><span>Auto-Upgraded Session</span>",
    title: "Seamless 3-Party Screen Share Auto-Upgrade",
    desc: "When a 3-participant P2P call starts screen sharing, Vox Server issues scoped LiveKit room tokens so every peer transitions cleanly to adaptive simulcast video.",
    tags: ["CallUpgradeToSfu Gateway Event", "1080p60 + System Audio", "Adaptive Simulcast"],
  },
  sfu: {
    mid: "LiveKit SFU<br /><span>Single-Node Media Server</span>",
    title: "Community Voice Channels & Hide-IP Calls",
    desc: "Community voice channels, 4+ calls, and Prefer SFU calls route through your self-hosted LiveKit server with USE_CAMERA and SHARE_SCREEN RBAC enforcement.",
    tags: ["canPublishSources RBAC", "Hides Peer IP Addresses", "Active Speaker Detection"],
  },
};

const TERMINAL_SNIPPETS = {
  linux: `git clone https://github.com/JustyPixels/Vox-Server.git
cd Vox-Server/infrastructure/docker
chmod +x setup.sh && ./setup.sh
# Interactive modes: 1) 80/443  2) Custom Port+DNS-01  3) Cloudflare Tunnel  4) Tailscale  5) Local+Mailpit`,
  winps: `git clone https://github.com/JustyPixels/Vox-Server.git
cd Vox-Server\\infrastructure\\docker
.\\setup.ps1
# Or non-interactive local test with Mailpit inbox:
.\\setup.ps1 -Mode 5`,
  wincmd: `git clone https://github.com/JustyPixels/Vox-Server.git
cd Vox-Server\\infrastructure\\docker
setup.cmd`,
  ports: `# Open on your VPS / router firewall (varies by chosen mode)
80, 443/tcp        # Mode 1: Caddy ACME TLS + HTTPS API + WSS (/ws/v1 & /livekit)
8443/tcp           # Mode 2: Custom HTTPS port + DNS-01 (when ISP blocks 80/443)
3478/tcp+udp       # Coturn STUN / TURN
7881/tcp, 7882/udp # LiveKit WebRTC SFU media
50000-52000/udp    # Coturn dynamic relay ports`,
  verify: `# PowerShell (Windows) — Verify SHA-256 against SHA256SUMS.txt
Get-FileHash .\\Vox_0.2.0_x64-setup.exe -Algorithm SHA256
Get-FileHash .\\Vox_0.2.0_x64-portable.zip -Algorithm SHA256`,
};

// Interactive Mini-Vox Preview
let activeChannel = "general";
const msgContainer = document.getElementById("mock-messages");
const chTitle = document.getElementById("mock-ch-title");
const badge = document.getElementById("mock-topology-badge");
const composer = document.getElementById("mock-composer");
const input = document.getElementById("mock-input");
const muteBtn = document.getElementById("mock-mute-btn");
const eqBars = document.getElementById("mock-eq");

function renderChannel(key) {
  activeChannel = key;
  const ch = CHANNELS[key];
  if (!ch || !msgContainer || !chTitle || !badge) return;
  chTitle.textContent = ch.title;
  badge.textContent = ch.badge;
  msgContainer.innerHTML = "";
  for (const m of ch.messages) {
    const item = document.createElement("div");
    item.className = "mock-msg";
    const head = document.createElement("div");
    head.className = "mock-msg-head";
    const author = document.createElement("strong");
    author.textContent = m.author;
    const time = document.createElement("span");
    time.textContent = m.time;
    head.append(author, time);
    const body = document.createElement("p");
    body.textContent = m.text;
    item.append(head, body);
    msgContainer.appendChild(item);
  }
  msgContainer.scrollTop = msgContainer.scrollHeight;
}

document.querySelectorAll(".ch-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".ch-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderChannel(btn.dataset.channel || "general");
  });
});

if (composer && input) {
  composer.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = input.value.trim();
    if (!val) return;
    CHANNELS[activeChannel].messages.push({
      author: "You",
      time: "now",
      text: val,
    });
    input.value = "";
    renderChannel(activeChannel);
  });
}

if (muteBtn && eqBars) {
  muteBtn.addEventListener("click", () => {
    const muted = muteBtn.classList.toggle("muted");
    muteBtn.textContent = muted ? "Muted" : "Mic";
    eqBars.classList.toggle("paused", muted);
  });
}

renderChannel("general");

// Interactive Hybrid Routing Visualizer
const nodeMid = document.getElementById("node-mid");
const routeTitle = document.getElementById("route-title");
const routeDesc = document.getElementById("route-desc");
const routeTags = document.getElementById("route-tags");

document.querySelectorAll(".route-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".route-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    const sc = ROUTING_SCENARIOS[tab.dataset.route || "p2p"];
    if (!sc || !nodeMid || !routeTitle || !routeDesc || !routeTags) return;
    nodeMid.innerHTML = sc.mid;
    routeTitle.textContent = sc.title;
    routeDesc.textContent = sc.desc;
    routeTags.innerHTML = "";
    for (const t of sc.tags) {
      const span = document.createElement("span");
      span.textContent = t;
      routeTags.appendChild(span);
    }
  });
});

// Terminal Tabs & Copy
let activeTerm = "linux";
const terminalCode = document.getElementById("terminal-code");
const copyBtn = document.getElementById("copy-term-btn");

function renderTerminal(key) {
  activeTerm = key;
  if (terminalCode) {
    terminalCode.textContent = TERMINAL_SNIPPETS[key] || "";
  }
}

document.querySelectorAll(".term-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".term-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    renderTerminal(tab.dataset.term || "linux");
  });
});

if (copyBtn) {
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(TERMINAL_SNIPPETS[activeTerm]);
      copyBtn.textContent = "Copied!";
      setTimeout(() => {
        copyBtn.textContent = "Copy";
      }, 1500);
    } catch {
      copyBtn.textContent = "Copy failed";
    }
  });
}

renderTerminal("linux");

// Mouse-reactive backdrop + Scroll reveal
window.addEventListener(
  "pointermove",
  (e) => {
    document.documentElement.style.setProperty("--mx", `${(e.clientX / window.innerWidth) * 100}%`);
    document.documentElement.style.setProperty("--my", `${(e.clientY / window.innerHeight) * 100}%`);
  },
  { passive: true },
);

const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    }
  },
  { threshold: 0.12 },
);

document.querySelectorAll(".reveal").forEach((el) => observer.observe(el));
