#!/usr/bin/env bash
# Veritabanı + yüklenen dosyalar yedeği. Kullanım: npm run backup  (BACKUP_DIR varsayılan ./backups)
set -euo pipefail
: "${DATABASE_URL:=postgres://rgn:rgn@localhost:5432/rgn}"
: "${STORAGE_DIR:=./storage}"
: "${BACKUP_DIR:=./backups}"
TS=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$BACKUP_DIR"
pg_dump --format=custom --no-owner "$DATABASE_URL" -f "$BACKUP_DIR/db-$TS.dump"
tar -czf "$BACKUP_DIR/files-$TS.tar.gz" -C "$(dirname "$STORAGE_DIR")" "$(basename "$STORAGE_DIR")" 2>/dev/null || tar -czf "$BACKUP_DIR/files-$TS.tar.gz" --files-from /dev/null
sha256sum "$BACKUP_DIR/db-$TS.dump" "$BACKUP_DIR/files-$TS.tar.gz" > "$BACKUP_DIR/SHA256-$TS.txt"
echo "$TS"
