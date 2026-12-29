#!/usr/bin/env bash
# Adds local stock videos to the live site. Existing live videos are kept.
set -euo pipefail
APP_DIR=/var/www/velvet
ARCHIVE=/root/stock.tgz
WORKDIR=/tmp/lnf-stock

if [ "$(id -u)" -ne 0 ]; then echo "Please run as root."; exit 1; fi
if [ ! -f "$ARCHIVE" ]; then echo "Can't find $ARCHIVE"; exit 1; fi
if [ ! -d "$APP_DIR" ]; then echo "Live site folder is missing: $APP_DIR"; exit 1; fi

rm -rf "$WORKDIR"
mkdir -p "$WORKDIR"
tar -xzf "$ARCHIVE" -C "$WORKDIR"
node "$APP_DIR/deploy/merge-stock.js" "$WORKDIR/stock" "$APP_DIR"
pm2 restart velvet
rm -rf "$WORKDIR" "$ARCHIVE"
echo "Local stock is now on the live site."
