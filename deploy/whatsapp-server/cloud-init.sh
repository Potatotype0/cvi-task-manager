#!/bin/bash
# CVI Tasks: free WhatsApp sender (WAHA) on an Oracle Cloud "Always Free" Ubuntu server.
#
# Paste this whole file into Oracle's "Initialization script" box (Create instance →
# Show advanced options → Management → Paste cloud-init script) BEFORE creating the
# server. It runs once by itself on first start, so no command line is needed.
#
# ONE thing to change before pasting: the password on the next line. Use letters and
# digits only, at least 20 characters. It protects the server, and it is the WAHA_KEY
# secret you put in Supabase later.
KEY="CHANGE_ME_to_a_long_password_letters_digits"

set -eux

# 1 GB machines need swap for Docker.
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Oracle's Ubuntu blocks web ports inside the machine too; open 80 and 443.
iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent || true
netfilter-persistent save || true

# Docker.
curl -fsSL https://get.docker.com | sh

# A free web address with HTTPS for this server's public IP: 1-2-3-4.sslip.io
IP="$(curl -fsS https://api.ipify.org)"
DOMAIN="${IP//./-}.sslip.io"

mkdir -p /opt/waha/sessions
cd /opt/waha

cat > .env <<EOF
KEY=${KEY}
DOMAIN=${DOMAIN}
EOF

cat > Caddyfile <<'EOF'
{$DOMAIN} {
  reverse_proxy waha:3000
}
EOF

cat > docker-compose.yml <<'EOF'
services:
  waha:
    image: devlikeapro/waha:latest
    restart: unless-stopped
    environment:
      # NOWEB is the light engine (no browser), right for a 1 GB server.
      WHATSAPP_DEFAULT_ENGINE: NOWEB
      WAHA_API_KEY: ${KEY}
      WHATSAPP_API_KEY: ${KEY}
      WAHA_DASHBOARD_USERNAME: admin
      WAHA_DASHBOARD_PASSWORD: ${KEY}
      WHATSAPP_SWAGGER_USERNAME: admin
      WHATSAPP_SWAGGER_PASSWORD: ${KEY}
      # Reconnect the linked number after a restart.
      WHATSAPP_RESTART_ALL_SESSIONS: "True"
      WAHA_WORKER_RESTART_SESSIONS: "True"
    volumes:
      - ./sessions:/app/.sessions
  caddy:
    image: caddy:2
    restart: unless-stopped
    environment:
      DOMAIN: ${DOMAIN}
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile
      - caddy_data:/data
volumes:
  caddy_data: {}
EOF

docker compose up -d

# The address to use, also readable later with: cat /opt/waha/ADDRESS.txt
echo "https://${DOMAIN}" > /opt/waha/ADDRESS.txt
