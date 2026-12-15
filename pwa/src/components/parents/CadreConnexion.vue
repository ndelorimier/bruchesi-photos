<template>
  <!-- Gabarit des écrans hors session : affiche encre, bande de couleurs, zone de saisie. -->
  <main class="flex min-h-[100dvh] flex-col bg-creme !pb-0 text-encre lg:grid lg:grid-cols-2">
    <div
      class="sur-encre relative flex flex-col justify-between gap-10 overflow-hidden bg-encre pt-4 text-creme lg:min-h-[100dvh] lg:px-8 lg:pb-10 lg:pt-8"
      :class="haut ? 'min-h-[min(420px,48dvh)]' : 'min-h-[240px]'"
      :style="{ paddingTop: 'calc(16px + env(safe-area-inset-top))' }"
    >
      <div
        aria-hidden="true"
        class="pointer-events-none absolute -right-4 select-none font-display leading-none text-encre-survol lg:bottom-auto lg:top-1/4 lg:text-[320px]"
        :class="haut ? 'top-[74px] text-[230px]' : 'top-10 text-[170px]'"
      >1928</div>
      <img
        src="/logo-signature-blanc.png" alt="Camp Bruchési" width="1042" height="417"
        class="relative ml-3 h-[72px] w-auto self-start"
      />
      <PageHeader variant="encre" :eyebrow="surtitre" class="relative !bg-transparent">
        <template #title>
          <span class="block" :class="haut ? 'text-[clamp(44px,16vw,64px)] lg:text-[88px]' : 'text-[42px] lg:text-[64px]'"><slot name="titre" /></span>
        </template>
      </PageHeader>
    </div>

    <div aria-hidden="true" class="grid h-3 shrink-0 grid-cols-4 lg:hidden">
      <div class="bg-feu" /><div class="bg-ciel" /><div class="bg-feu-doux" /><div class="bg-sable" />
    </div>

    <div class="flex flex-1 flex-col lg:justify-center">
      <div class="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pb-4 pt-7 lg:flex-none">
        <slot />
      </div>
    </div>
  </main>
</template>

<script setup>
import PageHeader from '../base/PageHeader.vue';

defineProps({
  surtitre: { type: String, default: 'Bruchési Photos' },
  /** Grande affiche (connexion des parents) ; sinon, bandeau réduit. */
  haut: { type: Boolean, default: false },
});
</script>
