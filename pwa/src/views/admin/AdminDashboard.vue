<template>
  <div class="flex flex-col gap-9">
    <PageHeader class="!p-0" size="xl" :eyebrow="surtitre" title="Tableau de bord">
      <template v-if="data" #action>
        <BaseButton variant="fantome" size="sm" icon="recharger" :loading="loading" @click="retry">Actualiser</BaseButton>
      </template>
    </PageHeader>

    <div v-if="loading && !data" aria-busy="true" class="flex flex-col gap-6">
      <span class="sr-only" role="status">Chargement du tableau de bord</span>
      <div class="grid gap-4 sm:grid-cols-3"><Skeleton v-for="n in 3" :key="n" shape="block" :height="168" /></div>
      <Skeleton shape="block" :height="120" />
      <Skeleton shape="block" :height="260" />
    </div>
    <ErrorState v-else-if="error" :message="errorMessage" :retrying="loading" @retry="retry" />

    <template v-else-if="data">
      <section aria-label="À faire aujourd'hui" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <BaseCard v-for="c in cartes" :key="c.action" :tone="c.tone" padding="lg">
          <p class="m-0 text-[52px] font-extrabold leading-none tracking-titre tabular-nums">{{ c.nombre }}</p>
          <p class="m-0 mt-2 font-extrabold">{{ c.texte }}</p>
          <p v-if="c.detail" class="m-0 mt-1 text-[15px]">{{ c.detail }}</p>
          <BaseButton v-if="c.to" class="mt-2" variant="lien" size="sm" icon-end="fleche-droite" :to="c.to">{{ c.action }}</BaseButton>
        </BaseCard>
      </section>

      <section aria-labelledby="titre-surveiller">
        <h2 id="titre-surveiller" class="titre-section m-0">À surveiller</h2>
        <p v-if="!alertes.length" class="m-0 mt-4 flex items-center gap-2 font-bold text-dispo-ok-texte">
          <BaseIcon name="coche" :size="20" stroke-width="2.4" />
          Rien à signaler.
        </p>
        <ul v-else class="m-0 mt-4 flex list-none flex-col gap-3 p-0">
          <li v-for="a in alertes" :key="a.titre" class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-bloc bg-dispo-presque-fond px-4 py-3">
            <BaseIcon name="alerte" :size="22" class="text-feu-texte" />
            <div class="min-w-0 flex-1 basis-60">
              <p class="m-0 font-extrabold">{{ a.titre }}</p>
              <p class="m-0 text-[15px] text-encre-60">{{ a.quoiFaire }}</p>
            </div>
            <BaseButton v-if="a.to" variant="fantome" size="sm" icon-end="fleche-droite" :to="a.to">{{ a.action }}</BaseButton>
          </li>
        </ul>
      </section>

      <section aria-labelledby="titre-semaines">
        <h2 id="titre-semaines" class="m-0 mb-1 text-[26px] font-extrabold tracking-titre">Par semaine</h2>
        <EmptyState v-if="!data.semaines.length" icon="calendrier" :heading-level="3" title="Aucune semaine" description="Crée une semaine pour y inscrire des campeurs.">
          <template #action><BaseButton to="/admin/semaines" icon="plus">Créer la première semaine</BaseButton></template>
        </EmptyState>
        <TableauAdmin v-else legende="Campeurs, parents et photos par semaine" :colonnes="COLONNES" :lignes="data.semaines">
          <template #nom="{ ligne }">
            <span class="block font-extrabold">{{ ligne.nom }}</span>
            <span class="block text-sm font-medium text-encre-60">{{ jourCourt(ligne.dateDebut) }} au {{ jourCourt(ligne.dateFin) }}</span>
          </template>
          <template #visages="{ ligne }">{{ ligne.nbConfirmes }} sur {{ ligne.nbCampeurs }}<span v-if="ligne.nbPartiels" class="block text-sm text-encre-60">et {{ pluriel(ligne.nbPartiels, 'partiel') }}</span></template>
          <template #parents="{ ligne }">{{ ligne.nbParentsActifs }} sur {{ ligne.nbParents }}</template>
          <template #etat="{ ligne }"><StatusBadge v-bind="ETATS_SEMAINE[etatSemaine(ligne)]" /></template>
        </TableauAdmin>
      </section>

      <section aria-labelledby="titre-sante">
        <h2 id="titre-sante" class="m-0 mb-3.5 text-[26px] font-extrabold tracking-titre">Santé du système</h2>
        <dl class="m-0 grid border-y-filet border-encre sm:grid-cols-2 xl:grid-cols-4">
          <div v-for="s in sante" :key="s.nom" class="py-4 pr-4">
            <dt class="text-etiquette font-bold uppercase tracking-etiquette text-encre-60">{{ s.nom }}</dt>
            <dd class="m-0 mt-1 font-extrabold" :class="{ ok: 'text-dispo-ok-texte', attention: 'text-feu-texte' }[s.etat]">{{ s.valeur }}</dd>
            <dd v-if="s.detail" class="m-0 text-sm text-encre-60">{{ s.detail }}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="titre-totaux">
        <h2 id="titre-totaux" class="titre-section m-0">Au total</h2>
        <dl class="m-0 mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div v-for="t in totaux" :key="t.nom" class="flex flex-col-reverse justify-end">
            <dt class="text-[15px] text-encre-60">{{ t.nom }}</dt>
            <dd class="m-0 text-2xl font-extrabold tabular-nums">{{ t.valeur }}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="titre-activite">
        <h2 id="titre-activite" class="titre-section m-0">Activité récente</h2>
        <p v-if="!data.activite.length" class="m-0 mt-4 text-encre-60">Aucune photo pour l'instant.</p>
        <ul v-else class="m-0 list-none p-0">
          <li v-for="p in data.activite" :key="p.id" class="flex items-center justify-between gap-3 border-b border-encre/30 py-3 last:border-b-0">
            <div class="min-w-0">
              <p class="m-0 font-bold">Photo de {{ p.uploadedBy.prenom }} {{ p.uploadedBy.nom }}</p>
              <p class="m-0 text-[15px] text-encre-60">
                {{ jourHeure(p.uploadedAt) }}, {{ pluriel(p._count.tags, 'enfant nommé', 'enfants nommés') }}<template v-if="p.approuvePar">, validée par {{ p.approuvePar.prenom }}</template>
              </p>
            </div>
            <StatusBadge v-bind="STATUTS_PHOTO[p.statut]" />
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import axios from 'axios';
import BaseButton from '../../components/base/BaseButton.vue';
import BaseCard from '../../components/base/BaseCard.vue';
import BaseIcon from '../../components/base/BaseIcon.vue';
import EmptyState from '../../components/base/EmptyState.vue';
import ErrorState from '../../components/base/ErrorState.vue';
import PageHeader from '../../components/base/PageHeader.vue';
import Skeleton from '../../components/base/Skeleton.vue';
import StatusBadge from '../../components/base/StatusBadge.vue';
import TableauAdmin from '../../components/admin/TableauAdmin.vue';
import { ETATS_SEMAINE, STATUTS_PHOTO, etatSemaine, jourCourt, jourHeure, jourLong, joursDepuis, pluriel } from '../../components/admin/formats';
import { useAsync } from '../../composables/useAsync';

const COLONNES = [
  { cle: 'nom', label: 'Semaine' },
  { cle: 'nbCampeurs', label: 'Campeurs' },
  { cle: 'visages', label: 'Visages enregistrés' },
  { cle: 'parents', label: 'Parents actifs' },
  { cle: 'nbPhotos', label: 'Photos' },
  { cle: 'etat', label: 'État' },
];
const SAUVEGARDE_MAX_MS = 48 * 60 * 60 * 1000;

const { data, loading, error, errorMessage, retry } = useAsync(() => axios.get('/api/admin/dashboard').then((r) => r.data));

const semaineEnCours = computed(() => data.value?.semaines.find((s) => etatSemaine(s) === 'en-cours'));
const surtitre = computed(() => [semaineEnCours.value && `${semaineEnCours.value.nom} en cours`, jourLong(new Date())].filter(Boolean).join(' · '));

const cartes = computed(() => {
  const { totaux: t, campeursSansPhotoRecente: sansPhoto } = data.value;
  const jamaisConnectes = t.parents - t.parentsActifs;
  return [
    {
      nombre: t.pending,
      texte: t.pending > 1 ? 'photos à approuver' : 'photo à approuver',
      tone: t.pending ? 'feu-doux' : 'sable',
      to: t.pending ? '/approbation' : null,
      action: 'Ouvrir la file',
    },
    {
      nombre: sansPhoto,
      texte: `${sansPhoto > 1 ? 'campeurs' : 'campeur'} sans nouvelle photo depuis 2 jours`,
      detail: semaineEnCours.value
        ? (sansPhoto ? 'À photographier en priorité. La liste commence par ceux qui ont le moins de photos.' : '')
        : 'Aucune semaine en cours.',
      tone: sansPhoto ? 'ciel' : 'sable',
      to: sansPhoto ? { path: '/admin/campeurs', query: { ...(semaineEnCours.value ? { semaine: semaineEnCours.value.id } : {}), tri: 'photos' } } : null,
      action: 'Voir la liste',
    },
    {
      nombre: jamaisConnectes,
      texte: jamaisConnectes > 1 ? 'parents ne se sont jamais connectés' : "parent ne s'est jamais connecté",
      tone: 'sable',
      to: jamaisConnectes ? '/admin/parents' : null,
      action: 'Inviter ou relancer',
    },
  ];
});

const sauvegardeAncienne = computed(() => {
  const d = data.value?.derniereSauvegarde;
  return !d || Date.now() - new Date(d).getTime() > SAUVEGARDE_MAX_MS;
});
// `fileIa.enErreur` ne compte que les photos encore à approuver : les seules où il reste
// quelque chose à faire. `photosEnErreurIa` (tous statuts) sert de repli.
const erreursIa = computed(() => data.value?.fileIa?.enErreur ?? data.value?.photosEnErreurIa ?? 0);

const alertes = computed(() => {
  const d = data.value;
  const liste = [];
  if (d.signalementsOuverts > 0) {
    liste.push({
      titre: pluriel(d.signalementsOuverts, 'signalement ouvert', 'signalements ouverts'),
      quoiFaire: 'Un parent a signalé une photo. Regarde-la, puis retire-la ou corrige les enfants nommés au besoin.',
      to: '/admin/signalements',
      action: 'Voir les signalements',
    });
  }
  if (erreursIa.value > 0) {
    liste.push({
      titre: `${pluriel(erreursIa.value, 'photo')} dont l'analyse des visages a échoué`,
      quoiFaire: 'Nomme les enfants à la main, sinon leurs parents ne verront pas ces photos.',
      to: { path: '/admin/photos', query: { iaErreur: '1', statut: 'PENDING' } },
      action: 'Voir les photos',
    });
  }
  if (sauvegardeAncienne.value) {
    liste.push({
      titre: d.derniereSauvegarde ? `Dernière sauvegarde il y a ${joursDepuis(d.derniereSauvegarde)} jours` : 'Aucune sauvegarde réussie trouvée',
      quoiFaire: 'Préviens la personne qui gère le serveur : la sauvegarde automatique doit être vérifiée.',
    });
  }
  if (d.sante.compreface === 'non-configure') {
    liste.push({ titre: "La reconnaissance faciale n'est pas configurée", quoiFaire: 'Nomme les enfants à la main en attendant. La configuration se fait sur le serveur.' });
  } else if (d.sante.compreface !== 'ok') {
    liste.push({ titre: 'La reconnaissance faciale ne répond pas', quoiFaire: 'Les photos seront analysées à son retour. Si cela dure, préviens la personne qui gère le serveur.' });
  }
  if (!d.sante.smtp) {
    liste.push({ titre: 'Les courriels ne sont pas configurés', quoiFaire: 'Aucune invitation ne peut partir. La configuration se fait sur le serveur.' });
  }
  return liste;
});

const sante = computed(() => {
  const d = data.value;
  const lignes = [
    {
      nom: 'Reconnaissance',
      valeur: { ok: 'En service', 'non-configure': 'À configurer' }[d.sante.compreface] || 'Injoignable',
      etat: d.sante.compreface === 'ok' ? 'ok' : 'attention',
      detail: d.fileIa
        ? `${pluriel(d.fileIa.enAttente, 'photo')} en attente d'analyse, ${d.fileIa.enErreur} en erreur`
        : "File d'analyse illisible",
    },
    { nom: 'Courriels', valeur: d.sante.smtp ? 'Configurés' : 'Non configurés', etat: d.sante.smtp ? 'ok' : 'attention' },
    {
      nom: 'Sauvegarde',
      valeur: sauvegardeAncienne.value ? 'À vérifier' : 'À jour',
      etat: sauvegardeAncienne.value ? 'attention' : 'ok',
      detail: d.derniereSauvegarde ? `Dernière réussie le ${jourHeure(d.derniereSauvegarde)}` : 'Aucune trouvée',
    },
  ];
  if (d.sante.disque) lignes.push({ nom: 'Espace disque', valeur: `${d.sante.disque.libreGo} Go libres`, detail: `sur ${d.sante.disque.totalGo} Go` });
  return lignes;
});

const totaux = computed(() => {
  const t = data.value.totaux;
  return [
    { nom: 'Photos approuvées', valeur: t.approved },
    { nom: 'Photos rejetées', valeur: t.rejected },
    { nom: 'Campeurs', valeur: t.campeurs },
    { nom: 'Parents actifs', valeur: `${t.parentsActifs} sur ${t.parents}` },
  ];
});
</script>
