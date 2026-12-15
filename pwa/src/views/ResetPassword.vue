<template>
  <CadreConnexion surtitre="Espace équipe">
    <template #titre>Nouveau mot de passe</template>

    <ErrorState
      v-if="!token" :retry="false" title="Ce lien est incomplet"
      message="Recommence depuis « Mot de passe oublié » pour recevoir un nouveau lien."
    />

    <form v-else-if="!done" novalidate class="flex flex-col gap-4" @submit.prevent="submit">
      <BaseField
        ref="champPwd" v-model="pwd" label="Nouveau mot de passe" type="password" name="new-password"
        autocomplete="new-password" help="8 caractères au moins." required :error="erreurPwd"
      />
      <BaseField
        ref="champConfirm" v-model="confirmation" label="Confirme le mot de passe" type="password" name="confirm-password"
        autocomplete="new-password" required :error="erreurConfirm"
      />
      <p v-if="error" role="alert" class="m-0 flex items-start gap-2 text-[15px] font-bold leading-snug text-feu-texte">
        <BaseIcon name="alerte" :size="18" class="mt-0.5 shrink-0" /><span>{{ error }}</span>
      </p>
      <BaseButton type="submit" block :loading="loading" loading-label="Mise à jour en cours">Changer mon mot de passe</BaseButton>
    </form>

    <div v-else class="flex flex-col gap-4">
      <div ref="succes" role="status" tabindex="-1" class="flex flex-col gap-2">
        <h2 class="m-0 flex items-center gap-2 text-xl font-extrabold tracking-titre">
          <BaseIcon name="coche" /> Ton mot de passe est changé
        </h2>
        <p class="m-0 text-base text-encre-60">Tu peux maintenant te connecter avec le nouveau.</p>
      </div>
      <BaseButton variant="feu" block @click="router.push('/login')">Se connecter</BaseButton>
    </div>

    <BaseButton v-if="!done" variant="lien" size="sm" icon="fleche-gauche" to="/login" class="self-center">
      Retour à la connexion
    </BaseButton>
  </CadreConnexion>
</template>

<script setup>
import { nextTick, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import axios from 'axios';
import { messageErreur } from '../composables/useAsync';
import BaseButton from '../components/base/BaseButton.vue';
import BaseField from '../components/base/BaseField.vue';
import BaseIcon from '../components/base/BaseIcon.vue';
import ErrorState from '../components/base/ErrorState.vue';
import CadreConnexion from '../components/parents/CadreConnexion.vue';

const route = useRoute();
const router = useRouter();

const token = ref(route.query.token || '');
const pwd = ref('');
const confirmation = ref('');
const loading = ref(false);
const error = ref('');
const erreurPwd = ref('');
const erreurConfirm = ref('');
const done = ref(false);
const champPwd = ref(null);
const champConfirm = ref(null);
const succes = ref(null);

async function submit() {
  if (loading.value) return;
  error.value = '';
  erreurPwd.value = '';
  erreurConfirm.value = '';
  if (pwd.value.length < 8) {
    erreurPwd.value = 'Il faut 8 caractères au moins.';
    champPwd.value?.focus();
    return;
  }
  if (pwd.value !== confirmation.value) {
    erreurConfirm.value = 'Les deux mots de passe ne sont pas identiques.';
    champConfirm.value?.focus();
    return;
  }
  loading.value = true;
  try {
    await axios.post('/api/employes/reset-password', { token: token.value, newPassword: pwd.value });
    done.value = true;
    await nextTick();
    succes.value?.focus();
  } catch (err) {
    error.value = messageErreur(err, 'Le changement n\'a pas fonctionné. Le lien a peut-être expiré.');
  } finally {
    loading.value = false;
  }
}
</script>
