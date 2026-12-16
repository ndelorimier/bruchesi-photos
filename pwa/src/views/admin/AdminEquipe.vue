<template>
  <div class="flex flex-col gap-7">
    <PageHeader class="!p-0" size="xl" eyebrow="Administration" title="Équipe">
      <span v-if="employes">{{ pluriel(employes.length, 'membre') }}</span>
      <template #action>
        <BaseButton variant="feu" icon="plus" @click="ouvrirAjout">Ajouter un membre</BaseButton>
        <BaseButton variant="fantome" icon="cadenas" @click="ouvrirMonMdp">Changer mon mot de passe</BaseButton>
      </template>
    </PageHeader>

    <div v-if="loading && !employes" aria-busy="true" class="flex flex-col gap-3">
      <span class="sr-only" role="status">Chargement de l'équipe</span>
      <Skeleton v-for="n in 4" :key="n" shape="block" :height="72" />
    </div>
    <ErrorState v-else-if="error" :message="errorMessage" :retrying="loading" @retry="retry" />
    <EmptyState v-else-if="!employes?.length" icon="equipe" title="Aucun membre" />
    <TableauAdmin v-else legende="Membres de l'équipe" :colonnes="COLONNES" :lignes="employes" :busy="loading">
      <template #nom="{ ligne }">
        <span class="block font-extrabold">{{ ligne.prenom }} {{ ligne.nom }}<template v-if="ligne.id === monId"> (moi)</template></span>
        <span class="block break-all text-[15px] font-medium text-encre-60">{{ ligne.email }}</span>
      </template>
      <template #role="{ ligne }">
        <!-- La clé change après un refus : la liste native revient alors au vrai rôle. -->
        <BaseSelect
          :key="`${ligne.id}-${retours}`"
          class="min-w-[180px]"
          :label="`Rôle de ${ligne.prenom} ${ligne.nom}`"
          hide-label
          :model-value="ligne.role"
          :options="ROLES"
          :disabled="ligne.id === monId || !!roleEnCours"
          :help="ligne.id === monId ? 'Seul un autre admin peut changer ton rôle.' : ''"
          @update:model-value="changerRole(ligne, $event)"
        />
      </template>
      <template #photos="{ ligne }">
        <span class="block">{{ pluriel(ligne._count.photosUploaded, 'envoyée') }}</span>
        <span class="block">{{ pluriel(ligne._count.photosApproved, 'traitée') }}</span>
      </template>
      <template #actions="{ ligne }">
        <div class="flex gap-2 md:justify-end">
          <BaseButton variant="fantome" size="sm" icon="cadenas" icon-only @click="ouvrirMdp(ligne)">Définir un mot de passe pour {{ ligne.prenom }} {{ ligne.nom }}</BaseButton>
          <BaseButton v-if="ligne.id !== monId" variant="fantome" size="sm" icon="corbeille" icon-only :loading="suppression === ligne.id" @click="supprimer(ligne)">Supprimer le compte de {{ ligne.prenom }} {{ ligne.nom }}</BaseButton>
        </div>
      </template>
    </TableauAdmin>

    <!-- Ajouter un membre -->
    <BaseModal v-model:open="ajoutOuvert" title="Ajouter un membre" :persistent="enCours">
      <form id="form-membre" class="flex flex-col gap-5" novalidate @submit.prevent="creer">
        <div class="grid gap-5 sm:grid-cols-2">
          <BaseField v-model.trim="form.prenom" label="Prénom" autocomplete="off" required data-autofocus :error="erreurs.prenom" />
          <BaseField v-model.trim="form.nom" label="Nom" autocomplete="off" required :error="erreurs.nom" />
        </div>
        <BaseField v-model.trim="form.email" label="Courriel" type="email" autocomplete="off" required :error="erreurs.email" />
        <BaseSelect v-model="form.role" label="Rôle" :options="ROLES" :help="DROITS[form.role]" />
        <BaseField v-model="form.password" label="Mot de passe" autocomplete="off" autocapitalize="none" spellcheck="false" required help="8 caractères au moins. Il reste visible pour que tu puisses le communiquer." :error="erreurs.password" />
        <p v-if="erreurs.general" role="alert" class="m-0 font-bold text-feu-texte">{{ erreurs.general }}</p>
      </form>
      <template #footer="{ close }">
        <BaseButton variant="fantome" :disabled="enCours" @click="close()">Annuler</BaseButton>
        <BaseButton type="submit" form="form-membre" :loading="enCours">Créer le compte</BaseButton>
      </template>
    </BaseModal>

    <!-- Définir le mot de passe d'un membre -->
    <BaseModal
      v-model:open="mdpOuvert"
      :title="`Mot de passe de ${mdpMembre?.prenom || ''}`"
      :description="mdpMembre?.id === monId ? 'Ta session sera fermée : tu devras te reconnecter avec le nouveau mot de passe.' : 'Ses sessions ouvertes seront fermées sur tous ses appareils.'"
      :persistent="enCours"
    >
      <form id="form-mdp" class="flex flex-col gap-5" novalidate @submit.prevent="definirMdp">
        <BaseField v-model="mdpValeur" label="Nouveau mot de passe" autocomplete="off" autocapitalize="none" spellcheck="false" required data-autofocus help="8 caractères au moins. Il reste visible pour que tu puisses le communiquer." :error="erreurs.password" />
      </form>
      <template #footer="{ close }">
        <BaseButton variant="fantome" :disabled="enCours" @click="close()">Annuler</BaseButton>
        <BaseButton type="submit" form="form-mdp" :loading="enCours">Définir le mot de passe</BaseButton>
      </template>
    </BaseModal>

    <!-- Changer mon mot de passe -->
    <BaseModal v-model:open="monMdpOuvert" title="Changer mon mot de passe" description="Tes sessions sur tes autres appareils seront fermées." :persistent="enCours">
      <form id="form-mon-mdp" class="flex flex-col gap-5" novalidate @submit.prevent="changerMonMdp">
        <BaseField v-model="pwd.current" label="Mot de passe actuel" type="password" autocomplete="current-password" required data-autofocus :error="erreurs.current" />
        <BaseField v-model="pwd.next" label="Nouveau mot de passe" type="password" autocomplete="new-password" required help="8 caractères au moins." :error="erreurs.next" />
        <BaseField v-model="pwd.confirmation" label="Confirmer le nouveau mot de passe" type="password" autocomplete="new-password" required :error="erreurs.confirmation" />
        <p v-if="erreurs.general" role="alert" class="m-0 font-bold text-feu-texte">{{ erreurs.general }}</p>
      </form>
      <template #footer="{ close }">
        <BaseButton variant="fantome" :disabled="enCours" @click="close()">Annuler</BaseButton>
        <BaseButton type="submit" form="form-mon-mdp" :loading="enCours">Mettre à jour</BaseButton>
      </template>
    </BaseModal>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import axios from 'axios';
import BaseButton from '../../components/base/BaseButton.vue';
import BaseField from '../../components/base/BaseField.vue';
import BaseModal from '../../components/base/BaseModal.vue';
import BaseSelect from '../../components/base/BaseSelect.vue';
import EmptyState from '../../components/base/EmptyState.vue';
import ErrorState from '../../components/base/ErrorState.vue';
import PageHeader from '../../components/base/PageHeader.vue';
import Skeleton from '../../components/base/Skeleton.vue';
import TableauAdmin from '../../components/admin/TableauAdmin.vue';
import { pluriel } from '../../components/admin/formats';
import { messageErreur, useAsync } from '../../composables/useAsync';
import { useConfirm } from '../../composables/useConfirm';
import { useToast } from '../../composables/useToast';
import { useAuthStore } from '../../stores/auth';

const COLONNES = [
  { cle: 'nom', label: 'Membre' },
  { cle: 'role', label: 'Rôle' },
  { cle: 'photos', label: 'Photos' },
  { cle: 'actions', label: 'Actions' },
];
const ROLES = [
  { value: 'PHOTOGRAPHE', label: 'Photographe' },
  { value: 'APPROBATEUR', label: 'Approbateur' },
  { value: 'ADMIN', label: 'Admin' },
];
const DROITS = {
  PHOTOGRAPHE: "Envoie des photos, sans pouvoir les approuver ni accéder à l'administration.",
  APPROBATEUR: "Envoie et approuve les photos, sans accès à l'administration.",
  ADMIN: "Accès complet, y compris à l'administration.",
};
const libelleRole = (r) => ROLES.find((x) => x.value === r)?.label || r;
const MDP_COURT = 'Le mot de passe doit avoir 8 caractères au moins.';

const auth = useAuthStore();
const toast = useToast();
const confirmer = useConfirm();
const monId = computed(() => auth.user?.id);

const { data: employes, loading, error, errorMessage, execute, retry } = useAsync(() => axios.get('/api/admin/employes').then((r) => r.data));

const enCours = ref(false);
const erreurs = ref({});

// --- Ajout ---
const formVide = () => ({ prenom: '', nom: '', email: '', role: 'PHOTOGRAPHE', password: '' });
const ajoutOuvert = ref(false);
const form = ref(formVide());
function ouvrirAjout() { form.value = formVide(); erreurs.value = {}; ajoutOuvert.value = true; }

async function creer() {
  if (enCours.value) return;
  const e = {};
  if (!form.value.prenom) e.prenom = 'Entre le prénom.';
  if (!form.value.nom) e.nom = 'Entre le nom.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.value.email)) e.email = 'Entre un courriel valide.';
  if (form.value.password.length < 8) e.password = MDP_COURT;
  erreurs.value = e;
  if (Object.keys(e).length) return;
  enCours.value = true;
  try {
    await axios.post('/api/admin/employes', form.value);
    toast.success(`Compte ${form.value.email} créé. Communique-lui son mot de passe.`);
    ajoutOuvert.value = false;
    execute();
  } catch (err) {
    erreurs.value = err.response?.status === 409
      ? { email: 'Un membre utilise déjà ce courriel.' }
      : { general: messageErreur(err, "Le compte n'a pas pu être créé. Réessaie.") };
  } finally {
    enCours.value = false;
  }
}

// --- Rôle ---
const roleEnCours = ref(null);
const retours = ref(0);
async function changerRole(e, role) {
  if (role === e.role) return;
  const oui = await confirmer({
    title: `Donner le rôle ${libelleRole(role)} à ${e.prenom} ${e.nom} ?`,
    confirmLabel: 'Changer le rôle',
    consequences: [DROITS[role], 'Ses sessions ouvertes sont fermées : il lui faudra se reconnecter.'],
  });
  if (!oui) { retours.value++; return; }
  roleEnCours.value = e.id;
  try {
    await axios.put(`/api/admin/employes/${e.id}`, { role });
    toast.success(`${e.prenom} a maintenant le rôle ${libelleRole(role)}.`);
  } catch (err) {
    toast.error(messageErreur(err, "Le rôle n'a pas pu être changé. Réessaie."));
  } finally {
    await execute();
    roleEnCours.value = null;
    retours.value++;
  }
}

// --- Mot de passe d'un membre (débloque quelqu'un sans lien par courriel) ---
const mdpOuvert = ref(false);
const mdpMembre = ref(null);
const mdpValeur = ref('');
function ouvrirMdp(e) { mdpMembre.value = e; mdpValeur.value = ''; erreurs.value = {}; mdpOuvert.value = true; }
async function definirMdp() {
  if (enCours.value) return;
  erreurs.value = mdpValeur.value.length < 8 ? { password: MDP_COURT } : {};
  if (erreurs.value.password) return;
  enCours.value = true;
  const e = mdpMembre.value;
  try {
    await axios.put(`/api/admin/employes/${e.id}`, { password: mdpValeur.value });
    mdpOuvert.value = false;
    toast.success(e.id === monId.value
      ? 'Mot de passe défini. Reconnecte-toi avec le nouveau.'
      : `Mot de passe défini pour ${e.prenom}. Communique-le-lui : il sert avec son courriel, sur tous ses appareils.`, { duration: 10000 });
    execute(); // pour soi-même : la session est fermée par l'API, d'où le retour à la connexion
  } catch (err) {
    erreurs.value = { password: messageErreur(err, "Le mot de passe n'a pas pu être défini. Réessaie.") };
  } finally {
    enCours.value = false;
  }
}

// --- Suppression ---
const suppression = ref(null);
async function supprimer(e) {
  // L'API refuse si des photos sont liées au compte : inutile de demander une confirmation.
  if (e._count.photosUploaded + e._count.photosApproved > 0) {
    toast.error(`Le compte de ${e.prenom} ne peut pas être supprimé : des photos envoyées ou traitées y sont liées. Pour lui couper l'accès, change son mot de passe.`);
    return;
  }
  const oui = await confirmer({
    title: `Supprimer le compte de ${e.prenom} ${e.nom} ?`,
    confirmLabel: 'Supprimer le compte',
    destructive: true,
    consequences: [`${e.prenom} n'aura plus accès à l'application.`, "Aucune photo n'est liée à ce compte.", 'La suppression est irréversible.'],
  });
  if (!oui) return;
  suppression.value = e.id;
  try {
    await axios.delete(`/api/admin/employes/${e.id}`);
    toast.success(`Compte de ${e.prenom} ${e.nom} supprimé.`);
    execute();
  } catch (err) {
    toast.error(messageErreur(err, "Le compte n'a pas pu être supprimé. Réessaie."));
  } finally {
    suppression.value = null;
  }
}

// --- Mon mot de passe ---
const pwdVide = () => ({ current: '', next: '', confirmation: '' });
const monMdpOuvert = ref(false);
const pwd = ref(pwdVide());
function ouvrirMonMdp() { pwd.value = pwdVide(); erreurs.value = {}; monMdpOuvert.value = true; }
async function changerMonMdp() {
  if (enCours.value) return;
  const e = {};
  if (!pwd.value.current) e.current = 'Entre ton mot de passe actuel.';
  if (pwd.value.next.length < 8) e.next = MDP_COURT;
  else if (pwd.value.next !== pwd.value.confirmation) e.confirmation = 'Les deux nouveaux mots de passe sont différents.';
  erreurs.value = e;
  if (Object.keys(e).length) return;
  enCours.value = true;
  try {
    // L'API répond 401 si le mot de passe ACTUEL est faux. L'intercepteur global y verrait
    // une session expirée et déconnecterait : cet appel passe par une instance sans intercepteur.
    const res = await axios.create({ headers: { Authorization: `Bearer ${auth.token}` } }).put('/api/employes/password', {
      currentPassword: pwd.value.current,
      newPassword: pwd.value.next,
    });
    // Le changement ferme les anciennes sessions : on adopte le nouveau jeton.
    if (res.data?.token) auth.setToken(res.data.token);
    toast.success('Mot de passe mis à jour.');
    monMdpOuvert.value = false;
  } catch (err) {
    const message = messageErreur(err, "Le mot de passe n'a pas pu être changé. Réessaie.");
    erreurs.value = /actuel incorrect/i.test(message) ? { current: 'Ce mot de passe est incorrect.' } : { general: message };
  } finally {
    enCours.value = false;
  }
}
</script>
