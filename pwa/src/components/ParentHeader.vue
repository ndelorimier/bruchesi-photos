<template>
  <!-- Barre de marque des écrans parents. Le titre de la page (h1) est posé par PageHeader, dans la vue. -->
  <div
    class="flex items-center justify-between gap-3 border-b-filet border-encre py-1 pl-3.5 pr-4"
    :style="{ paddingTop: 'calc(4px + env(safe-area-inset-top))' }"
  >
    <img src="/logo-horizontal-noir.png" alt="Camp Bruchési" width="1042" height="625" class="h-14 w-auto shrink-0" />
    <slot name="action" />
  </div>
</template>
