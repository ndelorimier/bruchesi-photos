#!/bin/bash
# Usage : ./scripts/deploy.sh [utilisateur@nas]      (défaut : cbruchesi@192.168.50.175)
#
# Déploie Photoscampeurs (photobruchesi.ca) sur le NAS Synology.
#
# Le dossier du projet sur le NAS EST le dossier Synology Drive : le code n'est
# pas copié par ce script. Attendre que Synology Drive ait fini de synchroniser
# avant de lancer le déploiement.
#
# Étapes, toutes exécutées sur le NAS par SSH :
#   1. sauvegarde de la base (pg_dump) hors du dossier synchronisé ;
#   2. compilation de la PWA dans node:20-alpine, avec l'utilisateur du NAS ;
#   3. publication de pwa/dist dans pwa_dist (lisible par nginx, sinon 403) ;
#   4. reconstruction et redémarrage de app et nginx seulement
#      (postgres, backup et cloudflared ne sont pas touchés) ;
#   5. vérification de santé de l'API et de la page d'accueil.
# Les migrations Prisma s'appliquent au démarrage de l'API (api/entrypoint.sh).
#
# Prérequis : clé SSH autorisée sur le NAS, utilisateur dans le groupe docker.
# -F /dev/null ignore ~/.ssh/config (droits Windows parfois refusés par ssh).

set -euo pipefail

TARGET="${1:-cbruchesi@192.168.50.175}"
REMOTE_DIR="/volume1/homes/cbruchesi/Bruchési/Photoscampeurs"
SAUVEGARDES="/volume1/docker/sauvegardes-photoscampeurs"

echo "==> Déploiement sur $TARGET:$REMOTE_DIR"

ssh -F /dev/null -o BatchMode=yes "$TARGET" \
  bash -s -- "$REMOTE_DIR" "$SAUVEGARDES" <<'DISTANT'
set -euo pipefail
export PATH="$PATH:/usr/local/bin"
cd "$1"
SAUV="$2/avant-deploiement-$(date +%Y%m%d-%H%M)"

echo "==> 1/5 Sauvegarde de la base dans $SAUV"
mkdir -p "$SAUV"
chmod 700 "$SAUV"
docker-compose exec -T postgres pg_dump -U bruchesi -Fc bruchesiPhotos > "$SAUV/db.dump"
chmod 600 "$SAUV/db.dump"
ls -l "$SAUV/db.dump"

echo "==> 2/5 Compilation de la PWA"
docker run --rm --user "$(id -u):$(id -g)" \
  -e HOME=/tmp -e npm_config_cache=/tmp/.npm \
  -v "$PWD/pwa:/app" -w /app node:20-alpine \
  sh -c "npm ci --no-audit --no-fund && npx vite build"

echo "==> 3/5 Publication dans pwa_dist"
mkdir -p pwa_dist
rsync -a --delete --exclude=@eaDir pwa/dist/ pwa_dist/
find pwa_dist -path "*/@eaDir" -prune -o -exec chmod go+rX {} +
chmod 755 pwa_dist

echo "==> 4/5 Reconstruction de app et nginx"
docker-compose up -d --build app nginx

echo "==> 5/5 Vérification"
for i in $(seq 1 30); do
  if docker-compose exec -T app wget -qO- http://localhost:3000/api/health >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
docker-compose ps
DISTANT

echo "==> Vérification publique"
for url in https://photobruchesi.ca/ https://photobruchesi.ca/api/health; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$url" || true)
  echo "   $url -> $code"
  [ "$code" = "200" ] || { echo "Échec : $url ne répond pas 200" >&2; exit 1; }
done

echo ""
echo "Déploiement terminé."
