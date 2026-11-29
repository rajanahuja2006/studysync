# 🎓 StudySync — Real-Time Collaborative Study & Video Calling Platform

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Online%2024%2F7-34d399?style=for-the-badge&logo=render)](https://studysync-gth8.onrender.com)
[![GitHub](https://img.shields.io/badge/GitHub-rajanahuja2006%2Fstudysync-7c6fef?style=for-the-badge&logo=github)](https://github.com/rajanahuja2006/studysync)

> 🌐 **Permanent 24/7 Live Deployment:** [https://studysync-gth8.onrender.com](https://studysync-gth8.onrender.com)

StudySync is a distributed, high-performance study platform featuring real-time WebRTC audio/video calling, multi-instance synchronization via Redis Pub/Sub, live focus sessions, shared study materials, and persistent relational data backed by PostgreSQL.

---

## 🌟 Key Architecture & Highlights

- **WebRTC Peer-to-Peer Mesh**: Low-latency audio/video calling with STUN/TURN NAT traversal, client-side real-time Web Audio API voice activity detection (`AudioContext`), and automatic camera mirroring.
- **Equal Square Video Grid**: Modern responsive grid layout (`aspect-ratio: 1 / 1`) ensuring symmetric participant video tiles across desktop and mobile devices (including iPhone 17 Pro Max).
- **Distributed Multi-Server Core**: Horizontally scalable architecture running multiple Node.js instances (`server1` on port 3001/3443 and `server2` on port 3002/3444) coordinated via Redis Pub/Sub channels (`studysync:chat`, `studysync:timer`, `studysync:rtc`).
- **Relational Persistence**: PostgreSQL with full relational integrity for user accounts, study rooms, study file sharing, and focus logs.
- **Production-Ready Deployment**: Includes `render.yaml` (1-click cloud deploy), `docker-compose.yml`, and `Dockerfile`.

---

## 🏗️ System Architecture

```
                       [ Client Devices (Web / Mobile) ]
                                      │
                         ┌────────────┴────────────┐
                         ▼                         ▼
                  [ Server 1 :3001 ]        [ Server 2 :3002 ]
                         │                         │
                         ├─────────────────────────┤
                         ▼                         ▼
                 [ Redis Pub/Sub ]         [ PostgreSQL 16 ]
             (Signaling / Sync / Cache)    (Persistent Data)
```

---

## 🚀 Quick Start (Local Development)

### 1. Prerequisites
- Node.js 18+
- PostgreSQL 16
- Redis 7

### 2. One-Command Launch
```bash
./start.sh
```
This automatically initializes SSL certificates, verifies PostgreSQL and Redis, and boots up both Server 1 and Server 2 with dual HTTP and HTTPS endpoints.

- **Local Web**: `http://localhost:3001` or `https://localhost:3443`
- **Second Node Instance**: `http://localhost:3002` or `https://localhost:3444`

---

## 🐳 Docker Deployment

Run the complete multi-tier stack (PostgreSQL, Redis, Server 1, and Nginx reverse proxy) in isolated containers:

```bash
docker compose up --build -d
```

---

## ☁️ Cloud Deployment (Render Blueprint)

This repository includes a `render.yaml` blueprint:
1. Fork or push this repository to GitHub.
2. In [Render.com](https://render.com), click **New +** ➔ **Blueprint**.
3. Select this repository. Render automatically provisions the PostgreSQL database, Redis instance, and Node.js WebSockets service.

---

## 👥 Tech Stack

- **Backend**: Node.js, Express, Socket.IO, ioredis, pg, bcryptjs, jsonwebtoken, multer
- **Frontend**: Vanilla HTML5, CSS3 (Modern Cyberpunk Dark Theme, Custom Variables, Fluid Typography), Web Audio API, WebRTC
- **Databases**: PostgreSQL 16, Redis 7 (Key-Value & Pub/Sub)
- **DevOps**: Docker, Docker Compose, Nginx, OpenSSL TLS, Cloudflare Tunnel
