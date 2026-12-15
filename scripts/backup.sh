#!/bin/sh
# Sauvegarde quotidienne : dump PostgreSQL (gzip, chiffré avec age si configuré)
# + archive des photos (si le volume est monté) + rotation.
# Exécuté en boucle par le service Docker "backup" (voir docker-compose.yml),
# image postgres:15-alpine => shell BusyBox ash (/bin/sh). POSIX uniquement :
# pas de `pipefail` ni de bashismes, donc aucun pipeline qui masquerait une erreur.
#
# Variables (toutes optionnelles) :
#   BACKUP_DIR              destination (défaut /backups, monté depuis ./backups)
#   BACKUP_AGE_RECIPIENT    clé PUBLIQUE age (age1...) : si définie, les sauvegardes
#                           sont chiffrées (.age). Sinon elles sont EN CLAIR (avertissement).
#   BACKUP_RETENTION_DAYS   conservation des dumps (défaut 14)
#   PHOTOS_DIR              volume photos (défaut /data/photos) ; sauvegardé s'il existe
#   PHOTOS_BACKUP_EVERY_DAYS  intervalle entre deux archives photos (défaut 7)
#   PHOTOS_RETENTION_DAYS   conservation des archives photos (défaut 21)
#   BACKUP_ONCE=1           une seule sauvegarde puis sortie (code non nul si échec)
#   BACKUP_RETRY_SECONDS    en mode boucle, délai avant nouvel essai après un échec (défaut 3600)
#   PGHOST / PGUSER / PGDATABASE / PGPASSWORD  (défauts : postgres / bruchesi / bruchesiPhotos)
#
# Fichier témoin : $BACKUP_DIR/LAST_SUCCESS (date ISO UTC de la dernière sauvegarde réussie).
# Restauration : docs/restauration.md
#
# ⚠️ Les PHOTOS ne sont sauvegardées ici que si le service "backup" monte le volume
#    photos_data (ex. `- photos_data:/data/photos:ro`). Sinon, prévoir une sauvegarde
#    hors site (Hyper Backup / C2 / Backblaze).
set -eu
umask 077

BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION="${BACKUP_RETENTION_DAYS:-14}"
PHOTOS_DIR="${PHOTOS_DIR:-/data/photos}"
PHOTOS_EVERY="${PHOTOS_BACKUP_EVERY_DAYS:-7}"
PHOTOS_RETENTION="${PHOTOS_RETENTION_DAYS:-21}"
RETRY="${BACKUP_RETRY_SECONDS:-3600}"
RECIPIENT="${BACKUP_AGE_RECIPIENT:-}"
export PGHOST="${PGHOST:-postgres}" PGUSER="${PGUSER:-bruchesi}" PGDATABASE="${PGDATABASE:-bruchesiPhotos}"

mkdir -p "$BACKUP_DIR"
ERRLOG="$BACKUP_DIR/backup-errors.log"

log() { echo "[backup] $*"; }
err() { echo "[backup] $*" >&2; }

# Prépare le chiffrement (une fois au démarrage). Si une clé est demandée mais que
# l'outil age est introuvable, on ÉCHOUE plutôt que d'écrire en clair par surprise.
preparer_chiffrement() {
  if [ -z "$RECIPIENT" ]; then
    return 0
  fi
  if ! command -v age >/dev/null 2>&1; then
    log "installation de age (apk)..."
    apk add --no-cache age >/dev/null 2>>"$ERRLOG" || true
  fi
  if ! command -v age >/dev/null 2>&1; then
    err "ERREUR : BACKUP_AGE_RECIPIENT est défini mais age est introuvable (apk add age a échoué). Aucune sauvegarde faite."
    return 1
  fi
  return 0
}

# chiffrer_ou_garder <fichier> : si une clé est définie, produit <fichier>.age et supprime
# l'original ; affiche le chemin final. Retourne 1 en cas d'échec.
finaliser() {
  f="$1"
  if [ -n "$RECIPIENT" ]; then
    if age -r "$RECIPIENT" -o "$f.age" "$f" 2>>"$ERRLOG"; then
      rm -f "$f"
      FINAL="$f.age"
    else
      rm -f "$f" "$f.age"
      return 1
    fi
  else
    FINAL="$f"
  fi
  return 0
}

sauvegarde_db() {
  ts="$1"
  base="$BACKUP_DIR/db-$ts.sql"
  if ! pg_dump > "$base.tmp" 2>>"$ERRLOG"; then
    err "ECHEC pg_dump ($ts) — voir $ERRLOG"
    rm -f "$base.tmp"
    return 1
  fi
  if ! gzip -c "$base.tmp" > "$base.gz"; then
    err "ECHEC gzip ($ts)"
    rm -f "$base.tmp" "$base.gz"
    return 1
  fi
  rm -f "$base.tmp"
  if ! gzip -t "$base.gz"; then
    err "ECHEC : archive gzip invalide ($ts)"
    rm -f "$base.gz"
    return 1
  fi
  if ! finaliser "$base.gz"; then
    err "ECHEC chiffrement age du dump ($ts) — voir $ERRLOG"
    return 1
  fi
  log "$(basename "$FINAL") OK"
  return 0
}

# Archive des photos : seulement si le volume est monté ET que la dernière archive a
# plus de PHOTOS_EVERY jours. Pas de compression (les JPEG sont déjà compressés).
sauvegarde_photos() {
  ts="$1"
  if [ ! -d "$PHOTOS_DIR" ]; then
    err "Photos NON sauvegardées : $PHOTOS_DIR absent (le service backup ne monte pas photos_data)."
    return 0
  fi
  recent=$(find "$BACKUP_DIR" -maxdepth 1 -name 'photos-*.tar*' -mtime "-$PHOTOS_EVERY" 2>/dev/null | head -n 1)
  if [ -n "$recent" ]; then
    return 0
  fi
  base="$BACKUP_DIR/photos-$ts.tar"
  if ! tar -cf "$base.tmp" -C "$PHOTOS_DIR" . 2>>"$ERRLOG"; then
    err "ECHEC archive photos ($ts) — voir $ERRLOG"
    rm -f "$base.tmp"
    return 1
  fi
  mv "$base.tmp" "$base"
  if ! finaliser "$base"; then
    err "ECHEC chiffrement age des photos ($ts) — voir $ERRLOG"
    return 1
  fi
  log "$(basename "$FINAL") OK"
  return 0
}

rotation() {
  find "$BACKUP_DIR" -maxdepth 1 \( -name 'db-*.sql.gz' -o -name 'db-*.sql.gz.age' \) -mtime "+$RETENTION" -delete 2>/dev/null || true
  find "$BACKUP_DIR" -maxdepth 1 -name 'photos-*.tar*' -mtime "+$PHOTOS_RETENTION" -delete 2>/dev/null || true
}

# Un cycle complet. Retourne non nul au premier échec ; le témoin n'est écrit
# qu'après réussite complète.
un_cycle() {
  ts=$(date +%Y%m%d-%H%M%S)
  if [ -z "$RECIPIENT" ]; then
    err "AVERTISSEMENT : BACKUP_AGE_RECIPIENT non défini — la sauvegarde est écrite EN CLAIR (données d'enfants). Définir une clé publique age."
  fi
  sauvegarde_db "$ts" || return 1
  sauvegarde_photos "$ts" || return 1
  rotation
  date -u +%Y-%m-%dT%H:%M:%SZ > "$BACKUP_DIR/LAST_SUCCESS.tmp"
  mv "$BACKUP_DIR/LAST_SUCCESS.tmp" "$BACKUP_DIR/LAST_SUCCESS"
  return 0
}

if ! preparer_chiffrement; then
  exit 1
fi

if [ "${BACKUP_ONCE:-0}" = "1" ]; then
  un_cycle || exit 1
  exit 0
fi

# Mode service : un échec est consigné puis réessayé plus tôt, sans faire tomber le conteneur
# (le témoin LAST_SUCCESS vieillit, ce qui permet de détecter la panne).
while true; do
  if un_cycle; then
    sleep 86400
  else
    err "Cycle de sauvegarde en échec — nouvel essai dans ${RETRY}s."
    sleep "$RETRY"
  fi
done
