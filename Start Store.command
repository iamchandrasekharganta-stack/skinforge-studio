#!/bin/bash
cd "$(dirname "$0")"
echo "Starting SKINFORGE STUDIO on http://127.0.0.1:4188 ..."
open "http://127.0.0.1:4188" 2>/dev/null || true
exec node src/server.ts
