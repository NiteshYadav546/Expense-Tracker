#!/usr/bin/env bash
# Generates a self-signed TLS certificate for local HTTPS development.
# In production, replace these files with a certificate issued by a real CA.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/certs"
mkdir -p "$DIR"

if [[ -f "$DIR/server.key" && -f "$DIR/server.crt" ]]; then
  echo "Certificate already exists at $DIR"
  exit 0
fi

openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout "$DIR/server.key" \
  -out "$DIR/server.crt" \
  -days 365 \
  -subj "/C=IN/ST=Local/L=Local/O=Smart Expense Tracker/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" >/dev/null 2>&1

chmod 600 "$DIR/server.key"
echo "Generated self-signed certificate in $DIR"
