#!/usr/bin/env sh
set -eu
if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root or through sudo." >&2
  exit 1
fi
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates openssl unzip xmlstarlet xmlsec1
rm -rf /var/lib/apt/lists/*
