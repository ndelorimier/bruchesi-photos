import { Capacitor } from '@capacitor/core';

// En natif (app Capacitor), l'application est un OUTIL ÉQUIPE :
// connexion employé/admin uniquement, le volet parent est masqué.
// Les parents continuent d'utiliser le site web (photobruchesi.ca).
export const isNative = () => Capacitor.isNativePlatform();
export const isStaffApp = () => Capacitor.isNativePlatform();
