# Restauration des sauvegardes

> **Cette procédure n'a PAS encore été testée.** Faire un essai complet sur une copie
> (autre dossier, autre port, base vide) avant d'en avoir besoin pour de vrai.

Les sauvegardes sont écrites par le service `backup` dans `./backups` (sur le NAS) :
`db-AAAAMMJJ-HHMMSS.sql.gz` (ou `.sql.gz.age` si chiffré) et, si le volume photos est
monté dans ce service, `photos-AAAAMMJJ-HHMMSS.tar` (ou `.tar.age`). Le fichier
`LAST_SUCCESS` contient la date de la dernière sauvegarde réussie : s'il date de plus de
2 jours, la sauvegarde est en panne.

Les commandes se lancent en SSH dans le dossier du projet sur le NAS.

## 0. Préparer

1. Choisir le fichier à restaurer (le plus récent, sauf corruption).
2. Si le fichier se termine par `.age`, le déchiffrer avec la clé PRIVÉE (gardée hors du NAS) :
   `age -d -i cle-privee.txt -o db.sql.gz db-AAAAMMJJ-HHMMSS.sql.gz.age`
3. Arrêter l'application pour qu'elle n'écrive plus : `docker-compose stop app backup`

## 1. Base de données

Attention : cette étape remplace les données actuelles.

```sh
# Vider et recréer la base (nom et utilisateur du docker-compose.yml)
docker-compose exec postgres psql -U bruchesi -d postgres \
  -c "DROP DATABASE IF EXISTS \"bruchesiPhotos\";" \
  -c "CREATE DATABASE \"bruchesiPhotos\" OWNER bruchesi;"

# Charger le dump
gunzip -c db.sql.gz | docker-compose exec -T postgres psql -U bruchesi -d bruchesiPhotos
```

Vérifier : `docker-compose exec postgres psql -U bruchesi -d bruchesiPhotos -c "\dt"`
doit lister les tables, et quelques `SELECT count(*)` (campeurs, photos) doivent donner
des nombres plausibles.

## 2. Photos

Les photos vivent dans le volume Docker `photos_data` (monté sur `/data/photos` dans
`app`). Remplir ce volume AVANT de redémarrer l'application :

```sh
# Archive non chiffrée (déchiffrer d'abord avec age si besoin) :
docker run --rm -v bruchesi-photos_photos_data:/data/photos -v "$PWD/backups":/b:ro \
  alpine tar -xf /b/photos-AAAAMMJJ-HHMMSS.tar -C /data/photos
```

Le nom du volume dépend du dossier du projet : le vérifier avec `docker volume ls`
(il se termine par `_photos_data`). Si les photos ne sont pas sauvegardées par ce
script (volume non monté dans `backup`), les restaurer depuis la sauvegarde hors site
(Hyper Backup / C2 / Backblaze).

## 3. Redémarrer et contrôler

```sh
docker-compose up -d app backup
curl -s http://127.0.0.1:8080/api/health     # doit répondre {"ok":true}
```

Se connecter à l'application, ouvrir une photo récente et un campeur : les chemins de
fichiers en base doivent correspondre aux fichiers restaurés. Les sujets CompreFace
(reconnaissance faciale) ne font pas partie de ces sauvegardes : après une restauration
complète, vérifier l'enrôlement des campeurs.
