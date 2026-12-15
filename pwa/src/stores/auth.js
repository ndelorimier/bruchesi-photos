import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import axios from 'axios';

export const useAuthStore = defineStore('auth', () => {
  const token = ref(localStorage.getItem('token'));
  const user = computed(() => {
    if (!token.value) return null;
    try { return JSON.parse(atob(token.value.split('.')[1])); } catch { return null; }
  });

  function setToken(t) {
    token.value = t;
    localStorage.setItem('token', t);
    axios.defaults.headers.common['Authorization'] = `Bearer ${t}`;
  }

  function logout() {
    // Meilleur effort : couper le push AVANT de perdre la session, sinon les
    // notifications (avec le prénom de l'enfant) continueraient d'arriver sur
    // cet appareil après déconnexion. fetch brut (pas axios) pour ne pas
    // repasser par l'intercepteur 401 → logout → boucle.
    const t = token.value;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then(async reg => {
        const sub = await reg?.pushManager?.getSubscription();
        if (!sub) return;
        fetch((axios.defaults.baseURL || '') + '/api/push/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        sub.unsubscribe().catch(() => {});
      }).catch(() => {});
    }
    token.value = null;
    localStorage.removeItem('token');
    delete axios.defaults.headers.common['Authorization'];
  }

  if (token.value) axios.defaults.headers.common['Authorization'] = `Bearer ${token.value}`;

  return { token, user, setToken, logout };
});
