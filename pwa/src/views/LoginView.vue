<template>
  <CadreConnexion :haut="view === 'parent'">
    <template #titre>
      <template v-if="view === 'parent'">Son été,<br />en photos.</template>
      <template v-else-if="view === 'employe'">Espace équipe</template>
      <template v-else>Mot de passe oublié</template>
    </template>

    <BaseCard v-if="avis" tone="ciel" padding="sm" role="status">
      <p class="m-0 flex items-start gap-2.5 text-[15px] font-medium leading-snug">
        <BaseIcon :name="tropDeTentatives ? 'horloge' : 'info'" :size="20" class="mt-px shrink-0" />
        <span>{{ avis }}</span>
      </p>
    </BaseCard>

    <!-- Parents : lien de connexion par courriel -->
    <template v-if="view === 'parent'">
      <form v-if="!sent" novalidate class="flex flex-col gap-4" @submit.prevent="submitParent">
        <BaseField
          ref="champCourriel" v-model.trim="email" label="Votre courriel" type="email" name="email"
          autocomplete="email" inputmode="email" placeholder="nom@exemple.com" required :error="error"
        />
        <BaseButton type="submit" variant="feu" block icon-end="fleche-droite" :loading="loading" loading-label="Envoi en cours">
          Recevoir mon lien d'accès
        </BaseButton>
        <p class="m-0 text-[15px] text-encre-60">
          Pas de mot de passe à retenir : vous recevez un lien d'accès par courriel.
        </p>
      </form>

      <div v-else class="flex flex-col gap-4">
        <div ref="confirmation" role="status" tabindex="-1" class="flex flex-col gap-2">
          <h2 class="m-0 text-xl font-extrabold tracking-titre">Regardez vos courriels</h2>
          <p class="m-0 text-base leading-normal text-encre-60">
            Si l'adresse <strong class="break-words text-encre">{{ email }}</strong> est inscrite au camp, vous y
            recevrez un lien de connexion d'ici quelques minutes. Pensez à vérifier les courriels indésirables.
          </p>
        </div>
        <p v-if="error" role="alert" class="m-0 text-[15px] font-bold text-feu-texte">{{ error }}</p>
        <BaseButton variant="fantome" block :loading="loading" loading-label="Envoi en cours" @click="submitParent">
          Envoyer un nouveau lien
        </BaseButton>
        <BaseButton variant="lien" size="sm" class="self-center" @click="goTo('parent')">Changer d'adresse</BaseButton>
      </div>
    </template>

    <!-- Équipe et administration -->
    <form v-else-if="view === 'employe'" novalidate class="flex flex-col gap-4" @submit.prevent="submitEmploye">
      <BaseField
        ref="champCourriel" v-model.trim="email" label="Courriel" type="email" name="email"
        autocomplete="username email" inputmode="email" required :error="erreurCourriel"
      />
      <BaseField
        ref="champMotDePasse" v-model="password" label="Mot de passe" type="password" name="password"
        autocomplete="current-password" required :error="error"
      />
      <BaseButton type="submit" block :loading="loading" loading-label="Connexion en cours">Se connecter</BaseButton>
      <BaseButton variant="lien" size="sm" class="self-center" @click="goTo('forgot')">Mot de passe oublié ?</BaseButton>
    </form>

    <!-- Mot de passe oublié (équipe) -->
    <template v-else>
      <form v-if="!sent" novalidate class="flex flex-col gap-4" @submit.prevent="submitForgot">
        <BaseField
          ref="champCourriel" v-model.trim="email" label="Courriel" type="email" name="email"
          autocomplete="username email" inputmode="email" required :error="error"
          help="Tu recevras un lien pour choisir un nouveau mot de passe."
        />
        <BaseButton type="submit" block :loading="loading" loading-label="Envoi en cours">Envoyer le lien</BaseButton>
      </form>
      <div v-else ref="confirmation" role="status" tabindex="-1" class="flex flex-col gap-2">
        <h2 class="m-0 text-xl font-extrabold tracking-titre">Regarde tes courriels</h2>
        <p class="m-0 text-base leading-normal text-encre-60">
          Si ce courriel correspond à un compte, un lien vient de t'être envoyé.
        </p>
      </div>
      <BaseButton variant="lien" size="sm" icon="fleche-gauche" class="self-center" @click="goTo('employe')">
        Retour à la connexion
      </BaseButton>
    </template>

    <div class="mt-auto flex flex-col gap-3 pt-4">
      <p class="m-0 flex items-start gap-2.5 text-[15px] leading-snug text-encre-60">
        <BaseIcon name="cadenas" :size="20" class="mt-px shrink-0 text-encre" />
        <span>
          Les photos restent au <strong class="text-encre">Camp Bruchési, au Québec</strong>. La reconnaissance
          faciale se fait sur place : rien n'est envoyé aux géants du web.
        </span>
      </p>
      <div class="flex flex-wrap items-center justify-between gap-x-4 border-t border-encre/30 pt-1">
        <!-- Bascule masquée dans l'application de l'équipe -->
        <BaseButton v-if="view !== 'forgot' && !staffApp" variant="lien" size="sm" @click="goTo(view === 'employe' ? 'parent' : 'employe')">
          {{ view === 'employe' ? 'Je suis un parent' : 'Je fais partie de l\'équipe' }}
        </BaseButton>
        <BaseButton variant="lien" size="sm" to="/confidentialite">Confidentialité</BaseButton>
      </div>
    </div>
  </CadreConnexion>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import axios from 'axios';
import { useAuthStore } from '../stores/auth';
import { isStaffApp } from '../platform';
import { messageErreur } from '../composables/useAsync';
import BaseButton from '../components/base/BaseButton.vue';
import BaseCard from '../components/base/BaseCard.vue';
import BaseField from '../components/base/BaseField.vue';
import BaseIcon from '../components/base/BaseIcon.vue';
import CadreConnexion from '../components/parents/CadreConnexion.vue';

const HORS_LIGNE = 'L\'envoi n\'a pas fonctionné. Vérifiez votre connexion internet, puis réessayez.';

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();
const tropDeTentatives = computed(() => route.query.attente === '1');
const avis = computed(() => {
  if (tropDeTentatives.value) {
    return 'Trop de tentatives de connexion. Patientez quelques minutes, puis touchez de nouveau le lien reçu : inutile d\'en demander un autre.';
  }
  if (route.query.lien === '1') {
    return 'Votre lien a expiré ou a déjà été utilisé. Entrez votre courriel pour en recevoir un nouveau.';
  }
  if (route.query.expired === '1') return 'Votre session a expiré. Reconnectez-vous pour continuer.';
  return '';
});

// App native = espace équipe : on démarre directement sur la connexion employé.
const staffApp = isStaffApp();
const view = ref(staffApp ? 'employe' : 'parent'); // 'parent' | 'employe' | 'forgot'
const email = ref('');
const password = ref('');
const loading = ref(false);
const sent = ref(false);
const error = ref('');
const erreurCourriel = ref('');
const champCourriel = ref(null);
const champMotDePasse = ref(null);
const confirmation = ref(null);

async function goTo(v) {
  view.value = v;
  email.value = '';
  password.value = '';
  error.value = '';
  erreurCourriel.value = '';
  sent.value = false;
  // Le bouton touché vient de disparaître : le focus va au premier champ.
  await nextTick();
  champCourriel.value?.focus();
}

const courrielPlausible = () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value);

async function montrerConfirmation() {
  sent.value = true;
  await nextTick();
  confirmation.value?.focus();
}

async function submitParent() {
  if (loading.value) return;
  error.value = '';
  if (!courrielPlausible()) {
    error.value = 'Entrez une adresse courriel complète, par exemple nom@exemple.com.';
    champCourriel.value?.focus();
    return;
  }
  loading.value = true;
  try {
    await axios.post('/api/auth/magic-link', { email: email.value });
    await montrerConfirmation();
  } catch (err) {
    error.value = messageErreur(err, HORS_LIGNE);
  } finally {
    loading.value = false;
  }
}

async function submitEmploye() {
  if (loading.value) return;
  error.value = '';
  erreurCourriel.value = '';
  if (!courrielPlausible()) {
    erreurCourriel.value = 'Entre une adresse courriel complète.';
    champCourriel.value?.focus();
    return;
  }
  if (!password.value) {
    error.value = 'Entre ton mot de passe.';
    champMotDePasse.value?.focus();
    return;
  }
  loading.value = true;
  try {
    const res = await axios.post('/api/employes/login', { email: email.value, password: password.value });
    auth.setToken(res.data.token);
    const role = res.data.role;
    if (role === 'ADMIN') router.push('/admin');
    else if (role === 'APPROBATEUR') router.push('/approbation');
    else router.push('/upload');
  } catch (err) {
    error.value = messageErreur(err, 'La connexion n\'a pas fonctionné. Vérifie ta connexion internet, puis réessaie.');
  } finally {
    loading.value = false;
  }
}

async function submitForgot() {
  if (loading.value) return;
  error.value = '';
  if (!courrielPlausible()) {
    error.value = 'Entre une adresse courriel complète.';
    champCourriel.value?.focus();
    return;
  }
  loading.value = true;
  try {
    await axios.post('/api/employes/forgot-password', { email: email.value });
    await montrerConfirmation();
  } catch (err) {
    error.value = messageErreur(err, 'L\'envoi n\'a pas fonctionné. Vérifie ta connexion internet, puis réessaie.');
  } finally {
    loading.value = false;
  }
}
</script>
