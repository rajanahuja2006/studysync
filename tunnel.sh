#!/bin/bash
# ============================================================
# StudySync — Instant Worldwide Public HTTPS Deployment
# Gives you a public HTTPS URL (e.g., https://xxx.trycloudflare.com or https://xxx.loca.lt)
# so anyone worldwide can test StudySync on their phone/laptop
# with full WebRTC audio & video calling permissions!
# ============================================================

GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
BOLD='\033[1m'
NC='\033[0m'

echo ""
echo -e "${GREEN}  ╔═══════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}  ║   StudySync — Worldwide Public HTTPS Live Deployment  ║${NC}"
echo -e "${GREEN}  ╚═══════════════════════════════════════════════════════╝${NC}"
echo ""

# Ensure server1 is running
if ! lsof -ti:3001 >/dev/null 2>&1; then
  echo -e "${YELLOW}▶ Server 1 is not running. Starting servers first...${NC}"
  ./start.sh &
  sleep 3
fi

# Check for cloudflared
if command -v cloudflared >/dev/null 2>&1; then
  echo -e "${GREEN}✓ Cloudflare Tunnel detected! Starting zero-config public tunnel...${NC}"
  echo -e "  Your public link will appear below (look for ${CYAN}https://*.trycloudflare.com${NC}):\n"
  cloudflared tunnel --url http://localhost:3001
  exit 0
fi

# Fallback to localtunnel
echo -e "${CYAN}▶ Launching public HTTPS tunnel via localtunnel...${NC}"
IP=$(curl -s https://loca.lt/mytunnelpassword 2>/dev/null || curl -s https://ifconfig.me 2>/dev/null)
echo -e "  ${BOLD}Tunnel Password${NC} (if asked on first click): ${GREEN}${BOLD}$IP${NC}"
echo ""
echo -e "  ${YELLOW}Tip: To get an instant Cloudflare URL without password prompts:${NC}"
echo -e "  Run: ${CYAN}brew install cloudflared && ./tunnel.sh${NC}"
echo ""
echo -e "  Press ${YELLOW}Ctrl+C${NC} to stop the tunnel."
echo "  ─────────────────────────────────────────────────────────"

npx --yes localtunnel --port 3001
