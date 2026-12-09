# Schéma de la base de données

La base MongoDB (variable `MONGODB_DB`, `citadelle` par défaut) contient deux collections : `rooms` (les parties) et `sessions` (les navigateurs). Aucune autre collection n'est utilisée par les API.

## Vue d'ensemble

```mermaid
erDiagram
    ROOMS ||--o{ SESSIONS : "memberships"
    ROOMS {
        string _id UUID "gameId"
        string code "invitation, unique"
        string visibility "private | public"
        string status "waiting | running | finished"
        string lifecycle "active | paused | closed | archived"
        string hostPlayerId "ref joueur hôte"
        object settings "règles de la partie"
        array players "membres et IA"
        object state "état complet du plateau"
        int revision "verrou optimiste"
        array results "classement final"
        array events "journal serveur (500 max)"
        array chat "messages (50 max)"
        number turnDeadlineAt "échéance du tour"
        number gameEndsAt "fin planifiée"
        number createdAt
        number updatedAt
    }
    SESSIONS {
        string _id "empreinte SHA-256 du jeton"
        array memberships "adhésions par partie"
        string gameId "partie courante"
        string playerId "joueur courant"
        string tokenHash "empreinte du jeton"
        string activeGameId "dernière partie utilisée"
        date lastUsedAt
        date expiresAt "30 jours"
        date createdAt
    }
```

## Collection `rooms`

Un document par partie, `_id` servant de `gameId` dans toutes les API (`/api/rooms`, `/api/games/[gameId]`, `/api/admin/instances`, cron).

| Champ                           | Contenu                                                                                                                                                                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `_id`                           | UUID de la partie (gameId)                                                                                                                                                                                                                                                    |
| `code`                          | Code d'invitation à 6 caractères, unique                                                                                                                                                                                                                                      |
| `visibility`                    | `private` ou `public` (salon listé dans le lobby)                                                                                                                                                                                                                             |
| `status`                        | `waiting` → `running` → `finished`                                                                                                                                                                                                                                            |
| `lifecycle`                     | `active`, `paused`, `closed`, `archived` (supervision admin)                                                                                                                                                                                                                  |
| `hostPlayerId`                  | Identifiant du joueur hôte                                                                                                                                                                                                                                                    |
| `settings`                      | `mode`, `maxPlayers`, `startingBalance`, `turnDurationSeconds`, `gameDurationMinutes`, `aiPlayers`, `visibility`, `allowSpectators`, `auctionsEnabled`, `freeParkingJackpot`, `loansAllowed`                                                                                  |
| `players[]`                     | `{ id, name, role, tokenHash, connected, abandoned, joinedAt, disconnectedAt, graceDeadlineAt }`                                                                                                                                                                              |
| `state`                         | État du plateau : `players[]` (id, name, balance, savingsBalance, projectBalance, isBot, isAbandoned), `positions`, `owners`, `buildings`, `mortgages`, `installments`, `tradeOffers`, `history[]` (transactions), `boardLog[]`, `activePlayer`, `turnNumber`, `syncRevision` |
| `revision`                      | Compteur incrémental, verrou optimiste des mises à jour                                                                                                                                                                                                                       |
| `results`                       | Classement final `{ playerId, name, balance, netWorth, abandoned, isBot, ownedProperties, connected }`                                                                                                                                                                        |
| `events`                        | Journal serveur des actions (limité à 500)                                                                                                                                                                                                                                    |
| `chat`                          | Messages du salon (limité à 50)                                                                                                                                                                                                                                               |
| `turnDeadlineAt` / `gameEndsAt` | Échéances utilisées par le cron de maintenance                                                                                                                                                                                                                                |

Requêtes typiques : `findOne({ code })`, `findOne({ _id: gameId })`, `find({ status: "running", lifecycle: { $ne: "archived" } })`, mises à jour conditionnelles `updateOne({ _id, revision }, ...)`.

## Collection `sessions`

Un document par navigateur (cookie `citadelle_session` signé HMAC-SHA256 ; `_id` = empreinte du jeton, jamais le jeton).

| Champ                                    | Contenu                                                                        |
| ---------------------------------------- | ------------------------------------------------------------------------------ |
| `_id`                                    | Empreinte SHA-256 de l'identifiant de session                                  |
| `memberships[]`                          | `{ gameId, playerId, tokenHash, joinedAt }` — plusieurs parties par navigateur |
| `gameId` / `playerId` / `tokenHash`      | Adhésion courante (reprise de partie)                                          |
| `activeGameId`                           | Dernière partie utilisée                                                       |
| `lastUsedAt` / `expiresAt` / `createdAt` | Expiration à 30 jours                                                          |

## Mise en ligne de la base (MongoDB Atlas)

1. Créez un cluster gratuit sur [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) et un utilisateur dédié.
2. Dans **Network Access**, autorisez `0.0.0.0/0` (nécessaire pour les fonctions Netlify) ou les plages recommandées par Netlify.
3. Copiez la chaîne de connexion `mongodb+srv://...` — **ne la commitez jamais**.
4. Configurez les variables d'environnement dans Netlify (Site configuration → Environment variables) : `MONGODB_URI`, `MONGODB_DB` (ex. `citadelle`), `SESSION_SECRET` (32+ caractères), `SESSION_COOKIE_DOMAIN`, `CRON_SECRET`, `ADMIN_SECRET`. En local, renseignez-les dans `.env.local` (déjà ignoré par git).
5. Vérifiez avec `npm run dev` en local connecté à Atlas, puis redéployez Netlify.
6. Planifiez l'appel quotidien de `GET /api/cron/maintenance` avec l'en-tête `Authorization: Bearer <CRON_SECRET>` (tâche planifiée Netlify ou planificateur externe).

Utilisez des identifiants Atlas distincts pour les environnements Preview et Production.
