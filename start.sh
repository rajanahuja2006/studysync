#!/bin/bash
# ============================================================
# StudySync — One-command startup script
# Starts PostgreSQL, Redis, Server 1 (3001/3443), Server 2 (3002/3444)
# With Full Real-Time WebRTC Audio & Video Calling Across Devices
# ============================================================

set -e

GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'
BOLD='\033[1m'

echo ""
echo "  ╔═════════════════════════════════════════════════════════╗"
echo "  ║   StudySync — Starting Up Multi-Server Realtime Core  ║"
echo "  ╚═════════════════════════════════════════════════════════╝"
echo ""

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"

# ── 1. SSL Certificates (Required for Camera/Mic on other devices)
echo -e "${YELLOW}▶ Checking SSL certificates for WebRTC cross-device calling...${NC}"
mkdir -p "$ROOT_DIR/certs"
if [ ! -f "$ROOT_DIR/certs/key.pem" ] || [ ! -f "$ROOT_DIR/certs/cert.pem" ]; then
  echo "  Generating SSL certificates for HTTPS..."
  openssl req -x509 -newkey rsa:2048 -nodes \
    -keyout "$ROOT_DIR/certs/key.pem" \
    -out "$ROOT_DIR/certs/cert.pem" \
    -days 365 -subj "/CN=StudySync" 2>/dev/null
  echo -e "${GREEN}✓ SSL certificates created${NC}"
else
  echo -e "${GREEN}✓ SSL certificates ready${NC}"
fi

# ── 2. PostgreSQL ─────────────────────────────────────────
echo -e "${YELLOW}▶ Checking PostgreSQL...${NC}"
brew services start postgresql@16 2>/dev/null || true
sleep 1
if pg_isready -h localhost -p 5432 -q; then
  echo -e "${GREEN}✓ PostgreSQL is ready${NC}"
else
  echo -e "${RED}✗ PostgreSQL restarting...${NC}"
  brew services restart postgresql@16
  sleep 2
fi

# ── 3. Redis ──────────────────────────────────────────────
echo -e "${YELLOW}▶ Checking Redis...${NC}"
brew services start redis 2>/dev/null || true
if redis-cli ping 2>/dev/null | grep -q PONG; then
  echo -e "${GREEN}✓ Redis is ready${NC}"
else
  brew services restart redis
  sleep 1
  if redis-cli ping 2>/dev/null | grep -q PONG; then
    echo -e "${GREEN}✓ Redis is ready${NC}"
  else
    echo -e "${RED}✗ Redis failed to start${NC}"
    exit 1
  fi
fi

# ── 4. Free Ports ─────────────────────────────────────────
echo -e "${YELLOW}▶ Freeing ports 3001, 3002, 3443, 3444...${NC}"
lsof -ti:3001,3002,3443,3444 | xargs kill -9 2>/dev/null || true
sleep 1
echo -e "${GREEN}✓ Ports cleared${NC}"

# ── 5. Start Server 1 ─────────────────────────────────────
echo -e "${YELLOW}▶ Starting Server 1 (HTTP :3001 & HTTPS :3443)...${NC}"
cd "$ROOT_DIR/server1"
node src/index.js > /tmp/studysync-server1.log 2>&1 &
SERVER1_PID=$!
sleep 2

# ── 6. Start Server 2 ─────────────────────────────────────
echo -e "${YELLOW}▶ Starting Server 2 (HTTP :3002 & HTTPS :3444)...${NC}"
cd "$ROOT_DIR/server2"
node src/index.js > /tmp/studysync-server2.log 2>&1 &
SERVER2_PID=$!
sleep 2

# ── 7. Get Local IP Address ──────────────────────────────
LOCAL_IP=$(ipconfig getifaddr en0 2>/dev/null || ifconfig | grep "inet " | grep -v 127.0.0.1 | awk '{print $2}' | head -n 1)
if [ -z "$LOCAL_IP" ]; then
  LOCAL_IP="localhost"
fi

# ── 8. Status & Instructions ──────────────────────────────
echo ""
echo -e "${GREEN}═══════════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}${BOLD}  ✓ StudySync is LIVE with Cross-Device Real-Time Calls!   ${NC}"
echo -e "${GREEN}═══════════════════════════════════════════════════════════${NC}"
echo ""
echo -e "  ${BOLD}💻 On This Mac:${NC}"
echo -e "     ${CYAN}http://localhost:3001${NC}  or  ${CYAN}https://localhost:3443${NC}"
echo ""
echo -e "  ${BOLD}📱 On Another Device (Phone / Tablet / Laptop on same WiFi):${NC}"
echo -e "     ${GREEN}${BOLD}https://${LOCAL_IP}:3443${NC}"
echo -e "     ${YELLOW}Note: When opening on your phone, tap 'Advanced' ➔ 'Proceed' once.${NC}"
echo -e "     ${YELLOW}This unlocks camera & mic access on mobile Safari and Chrome!${NC}"
echo ""
echo -e "  ${BOLD}🌐 Want to call anyone worldwide over 4G/5G / Internet?${NC}"
echo -e "     Run ${CYAN}./tunnel.sh${NC} in another terminal for an instant public HTTPS link!"
echo ""
echo -e "  Stop servers: ${RED}./stop.sh${NC}"
echo ""

# Open default browser
open "http://localhost:3001" 2>/dev/null || true

echo -e "${YELLOW}Watching server logs (Press Ctrl+C to stop watching; servers remain running):${NC}"
tail -f /tmp/studysync-server1.log /tmp/studysync-server2.log
