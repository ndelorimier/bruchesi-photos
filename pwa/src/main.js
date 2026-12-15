import { createApp } from 'vue';
import { createPinia } from 'pinia';
import axios from 'axios';
import App from './App.vue';
import router from './router';
import { useAuthStore } from './stores/auth';
// Polices hébergées avec l'application : aucun appel à Google Fonts
// (la politique de confidentialité promet qu'aucune donnée ne part chez Google).
import '@fontsource/anton/400.css';
import '@fontsource-variable/red-hat-display/wght.css';
import './style.css';

// En build natif (mode capacitor), VITE_API_URL = l'ORIGINE de l'API
// (https://photobruchesi.ca, SANS /api — les appels gardent leur préfixe « /api/… »).
// Sur le web, la variable est absente → appels relatifs inchangés (même origine).
if (import.meta.env.VITE_API_URL) {
  axios.defaults.baseURL = import.meta.env.VITE_API_URL;
}

const app = createApp(App);
app.use(createPinia());
app.use(router);

// Session expirée ou invalide (401) → déconnexion propre + retour à la connexion,
// plutôt qu'une erreur « Token expiré » au milieu d'une action (ex. créer un utilisateur).
axios.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      const auth = useAuthStore();
      if (auth.token) {
        auth.logout();
        if (router.currentRoute.value.path !== '/login') {
          router.replace({ path: '/login', query: { expired: '1' } });
        }
      }
    }
    return Promise.reject(err);
  }
);

app.mount('#app');
