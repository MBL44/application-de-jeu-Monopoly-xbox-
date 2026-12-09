# Packaging Microsoft Store (Xbox / PC)

Ce document décrit les étapes pour transformer le prototype CITADELLE en application installable depuis le Microsoft Store, jouable sur PC Windows et console Xbox via le navigateur Edge d'abord, puis via un packaging PWA.

## État actuel du dépôt

- Manifeste PWA complet (`manifest.webmanifest`) avec icônes (`assets/icons/`) et raccourcis vers les cinq applications.
- Service worker (`sw.js`) enregistré par `apps/shared/register-sw.js` : coquille hors ligne et cache des ressources statiques.
- Support manette (`apps/shared/gamepad.js`) : navigation au stick/croix, validation (A), retour (B), pour jouer dans Edge sur Xbox ou PC.

## Étape 1 — Vérifier l'installabilité

1. Déployez le site racine Netlify (HTTPS obligatoire pour l'installation PWA et le service worker).
2. Ouvrez le Hub dans Edge ou Chrome, puis « Installer l'application » : vérifiez icônes, mode autonome et raccourcis.
3. Contrôlez le manifeste et le service worker avec Lighthouse (audit « Installable ») ou [PWABuilder](https://www.pwabuilder.com/).

## Étape 2 — Créer les paquets Store

1. Sur PWABuilder, fournissez l'URL publique du Hub et générez le paquet **Windows (.msix)** et éventuellement le paquet **Xbox**.
2. Complétez les métadonnées Store : nom, description, captures d'écran, déclaration de classification (le jeu est une simulation sans argent réel).
3. Testez le `.msix` en local sur Windows avant soumission (`Add-AppxPackage`).

## Étape 3 — Compte et soumission Partner Center

1. Inscrivez un compte développeur Microsoft Partner Center (individuel ou entreprise) et réservez le nom de l'application.
2. Créez la soumission, importez les paquets générés et renseignez les classifications d'âge.
3. Pour la distribution Xbox, activez la plateforme Xbox dans la soumission ; les consoles Xbox du commerce peuvent servir d'appareils de test.

## Étape 4 — Outils Xbox pour développeurs

- Xbox CLI (préview technique) : `winget install XBOX.cli` — voir [github.com/xbox/cli](https://github.com/xbox/cli) pour l'authentification (`xbox auth login`), la gestion des sandboxes, comptes de test et playtests.
- La documentation Xbox s'intègre aux agents de code via MCP ; restez en mode lecture seule tant qu'aucune soumission n'est validée manuellement.

## Limites connues

- Le prototype valide les règles côté navigateur et n'est pas une autorité anti-triche : ne l'exposez pas sur Internet sans avoir renforcé les mécanismes de confiance côté serveur.
- Le service worker met en cache la version statique ; les fonctions multijoueur restent dépendantes du réseau (polling HTTP ou WebSocket).
