<template>
  <BaseCard tone="ciel" padding="sm">
    <p class="m-0 text-[15px] font-bold leading-snug">
      Sur iPhone ou iPad, installez d'abord l'application pour recevoir les notifications :
    </p>
    <ol class="m-0 mt-2 list-decimal space-y-1.5 pl-5 text-[15px] leading-snug">
      <li>Ouvrez ce site dans <strong>Safari</strong> (les autres navigateurs ne le permettent pas).</li>
      <li>
        Touchez le bouton <strong>Partager</strong>
        <BaseIcon name="partager" :size="18" class="mx-0.5 inline-block align-text-bottom" />
        en bas de l'écran.
      </li>
      <li>Choisissez <strong>« Sur l'écran d'accueil »</strong>.</li>
      <li>Ouvrez <strong>Bruchési Photos</strong> depuis l'écran d'accueil, puis revenez ici activer les notifications.</li>
    </ol>
    <p class="m-0 mt-2 text-sm">Nécessite iOS 16.4 ou plus récent.</p>
  </BaseCard>
</template>

<script setup>
import BaseCard from './base/BaseCard.vue';
import BaseIcon from './base/BaseIcon.vue';
</script>
