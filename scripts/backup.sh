#!/bin/sh
# Sauvegarde quotidienne de la base de données (pg_dump gzip) + rotation 14 jours.
# Exécuté en boucle par le service Docker "backup" (voir docker-compose.yml).
# Écrit dans /backups (monté depuis ./backups sur le NAS).
# ⚠️ Ceci protège la BASE (parents, campeurs, tags, semaines...). Les PHOTOS (volume
#    photos_data) doivent être couvertes par une sauvegarde HORS SITE (Hyper Backup / C2 / Backblaze).
set -u
mkdir -p /backups

while true; do
  TS=$(date +%Y%m%d-%H%M%S)
  if pg_dump -h postgres -U bruchesi -d bruchesiPhotos > "/backups/db-$TS.sql" 2>>/backups/backup-errors.log; then
    gzip -f "/backups/db-$TS.sql"
    echo "[backup] db-$TS.sql.gz OK"
  else
    echo "[backup] ECHEC pg_dump ($TS) — voir /backups/backup-errors.log"
    rm -f "/backups/db-$TS.sql"
  fi
  # Rotation : ne garder que 14 jours de dumps
  find /backups -name 'db-*.sql.gz' -mtime +14 -delete 2>/dev/null || true
  sleep 86400
done
