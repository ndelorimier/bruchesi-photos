import type { CapacitorConfig } from '@capacitor/cli';

// App native ÉQUIPE (animateurs + gestionnaires). webDir = sortie de `vite build --mode capacitor`.
const config: CapacitorConfig = {
  appId: 'ca.campbruchesi.photos',
  appName: 'Bruchési Photos',
  webDir: 'dist',
};

export default config;
