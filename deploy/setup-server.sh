#!/usr/bin/env bash
# One-time server setup for Ubuntu 22.04 / 24.04. Run as root:
#   bash /root/setup-server.sh nightdaysvideos.xyz
# It installs Node.js, pm2, Caddy (automatic HTTPS) and a firewall, unpacks
# /root/site.tgz into /var/www/velvet and starts the site.
# Safe to run again later to update the code: videos and database are kept.
set -euo pipefail

DOMAIN="${1:-}"
APP_DIR=/var/www/velvet
ARCHIVE=/root/site.tgz

if [ "$(id -u)" -ne 0 ]; then echo "Please run as root (or with sudo)."; exit 1; fi
if [ -z "$DOMAIN" ]; then echo "Usage: bash setup-server.sh yourdomain.com"; exit 1; fi
if [ ! -f "$ARCHIVE" ]; then echo "Can't find $ARCHIVE — upload site.tgz to /root first."; exit 1; fi

step() { echo; echo "==> $*"; }

step "Updating package lists"
apt-get update -y

step "Installing Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  apt-get install -y curl ca-certificates
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

step "Installing pm2 (keeps the site running)"
command -v pm2 >/dev/null || npm install -g pm2

step "Installing Caddy (web server + free HTTPS)"
command -v caddy >/dev/null || apt-get install -y caddy

step "Unpacking the website into $APP_DIR"
mkdir -p "$APP_DIR"
tar -xzf "$ARCHIVE" -C "$APP_DIR"
mkdir -p "$APP_DIR/data" "$APP_DIR/uploads/videos" "$APP_DIR/uploads/thumbs"
cd "$APP_DIR"
npm install --omit=dev --no-audit --no-fund

step "Admin password"
ENV_FILE="$APP_DIR/.env.admin"
if [ -f "$ENV_FILE" ]; then
  echo "Keeping the admin password you set before (delete $ENV_FILE to change it)."
else
  while true; do
    read -rsp "Choose an admin password (at least 10 characters): " P1; echo
    read -rsp "Type it again: " P2; echo
    if [ "$P1" != "$P2" ]; then echo "They don't match, try again."; continue; fi
    if [ ${#P1} -lt 10 ]; then echo "Too short, try again."; continue; fi
    break
  done
  printf '%s' "$P1" > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi

step "Starting the site with pm2"
pm2 delete velvet >/dev/null 2>&1 || true
ADMIN_PASSWORD="$(cat "$ENV_FILE")" PORT=3000 pm2 start "$APP_DIR/server.js" --name velvet --cwd "$APP_DIR"
pm2 save
pm2 startup systemd -u root --hp /root >/dev/null

step "Configuring Caddy for $DOMAIN and www.$DOMAIN"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN, www.$DOMAIN {
    encode gzip
    reverse_proxy localhost:3000
}
EOF
systemctl enable caddy >/dev/null
systemctl reload caddy || systemctl restart caddy

step "Turning on the firewall (SSH, HTTP, HTTPS only)"
apt-get install -y ufw >/dev/null
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

sleep 2
if curl -fs -o /dev/null http://localhost:3000/; then
  echo; echo "✅ Done! The site is running."
  echo "   Website: https://$DOMAIN"
  echo "   Admin:   https://$DOMAIN/admin"
  echo "   (HTTPS can take a minute or two to start working the first time.)"
else
  echo; echo "⚠️  The site didn't respond. Check the logs with:  pm2 logs velvet"
fi
