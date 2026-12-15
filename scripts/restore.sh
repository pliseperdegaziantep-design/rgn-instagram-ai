#!/usr/bin/env bash
# Geri yükleme. Kullanım: TARGET_DATABASE_URL=... npm run restore -- <TS>
# Hedef veritabanı BOŞ olmalı (mevcut veriyi ezmemek için kontrol edilir).
set -euo pipefail
TS="${1:?Yedek zaman damgası gerekli (ör. 20261113T150000Z)}"
: "${BACKUP_DIR:=./backups}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL gerekli}"
: "${TARGET_STORAGE_DIR:=./storage-restored}"
(cd "$BACKUP_DIR" && sha256sum -c "SHA256-$TS.txt")
N=$(psql "$TARGET_DATABASE_URL" -tAc "select count(*) from information_schema.tables where table_schema='public'")
if [ "$N" != "0" ]; then echo "Hedef veritabanı boş değil ($N tablo). İptal edildi."; exit 1; fi
pg_restore --no-owner --exit-on-error -d "$TARGET_DATABASE_URL" "$BACKUP_DIR/db-$TS.dump"
mkdir -p "$TARGET_STORAGE_DIR"
tar -xzf "$BACKUP_DIR/files-$TS.tar.gz" -C "$TARGET_STORAGE_DIR" --strip-components=1
echo "Geri yüklendi: $TS"
