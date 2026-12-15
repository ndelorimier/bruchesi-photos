<template>
  <!-- La marge du bas tient en deux temps : `pb-20` (80 px) posée sur la racine de
       chaque vue, comme avant la refonte, et ici le complément quand la barre du bas
       est plus haute que 80 px (zone sûre des téléphones sans bouton). -->
  <div class="min-h-screen bg-creme" style="padding-bottom: max(0px, calc(var(--nav-haut, 0px) - 80px))">
    <router-view class="pb-20" />
    <NavBar />
    <!-- Hôtes uniques : messages de `useToast()` et fenêtres de `useConfirm()`. -->
    <ToastHost />
    <ConfirmHost />
  </div>
</template>

<script setup>
import NavBar from './components/NavBar.vue';
import ToastHost from './components/base/ToastHost.vue';
import ConfirmHost from './components/base/ConfirmHost.vue';
</script>
