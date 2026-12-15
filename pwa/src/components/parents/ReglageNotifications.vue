<template>
  <div class="flex flex-col gap-4">
    <p class="m-0 text-base leading-normal text-encre-60">
      Soyez averti dès qu'une nouvelle photo de votre enfant est approuvée. Le réglage vaut pour cet appareil seulement.
    </p>
    <IosInstallHint v-if="iosNonInstallee" />
    <BaseCard v-else-if="iosTropVieux" tone="ciel" padding="sm">
      <p class="m-0 text-[15px] font-medium leading-snug">
        Les notifications demandent iOS 16.4 ou plus récent : mettez votre iPhone ou votre iPad à jour.
      </p>
    </BaseCard>
    <template v-else>
      <p v-if="subscribed" class="m-0" role="status">
        <StatusBadge size="md" tone="ok" icon="coche" label="Activées sur cet appareil" />
      </p>
      <BaseButton v-if="!subscribed" block icon="cloche" :loading="busy" loading-label="Activation en cours" @click="enable">
        Activer les notifications
      </BaseButton>
      <BaseButton v-else block variant="fantome" :loading="busy" loading-label="Désactivation en cours" @click="disable">
        Désactiver les notifications
      </BaseButton>
    </template>
    <p v-if="error" role="alert" class="m-0 flex items-start gap-2 text-[15px] font-bold leading-snug text-feu-texte">
      <BaseIcon name="alerte" :size="18" class="mt-0.5 shrink-0" /><span>{{ error }}</span>
    </p>
  </div>
</template>

<script setup>
import BaseButton from '../base/BaseButton.vue';
import BaseCard from '../base/BaseCard.vue';
import BaseIcon from '../base/BaseIcon.vue';
import StatusBadge from '../base/StatusBadge.vue';
import IosInstallHint from '../IosInstallHint.vue';

const props = defineProps({
  /** L'objet rendu par `usePush()` : la vue le garde pour connaître l'état de l'abonnement. */
  push: { type: Object, required: true },
});
const { subscribed, busy, error, enable, disable, iosNonInstallee, iosTropVieux } = props.push;
</script>
