import {
  BANK_ID,
  connectGameEvents,
  currentPlayerId,
  getScopedStorageKey,
  isSpectatorGame,
  loadGame,
  money,
  playerName,
  restoreLastGame,
  saveGame,
  transact,
  TRAVEL_BOOKINGS_KEY,
} from "../shared/game-state.js";

const setupScreen = document.querySelector("#setup-screen");
const gameScreen = document.querySelector("#game-screen");
const message = document.querySelector("#message");
const accountFields = {
  checking: "balance",
  savings: "savingsBalance",
  project: "projectBalance",
};
const accountNames = {
  checking: "Compte courant",
  savings: "Livret A",
  project: "Épargne projets",
};
const MONTHLY_CARD_LIMIT = 3000;
const PROJECT_GOAL = 10000;
let game = null;

function showMessage(text, success = false) {
  message.textContent = text;
  message.classList.toggle("success", success);
}

function playerById(id, source = game) {
  return source?.players.find((player) => player.id === id);
}

function initializePlayerAccounts(players) {
  players.forEach((player) => {
    player.savingsBalance = Number.isSafeInteger(player.savingsBalance) ? player.savingsBalance : 0;
    player.projectBalance = Number.isSafeInteger(player.projectBalance) ? player.projectBalance : 0;
    player.cardLocked = Boolean(player.cardLocked);
  });
}

function renderPlayers() {
  const list = document.querySelector("#players-list");
  list.replaceChildren();
  game.players.forEach((player, index) => {
    const row = document.createElement("li");
    row.className = "standalone-row";
    const identity = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = player.name;
    const label = document.createElement("p");
    label.textContent = `Joueur ${String(index + 1).padStart(2, "0")}`;
    identity.append(name, label);
    const balance = document.createElement("span");
    balance.className = "balance";
    balance.textContent = money(player.balance);
    row.append(identity, balance);
    list.append(row);
  });

  const payer = document.querySelector("#payer");
  const receiver = document.querySelector("#receiver");
  const selectedPayer = payer.value;
  const selectedReceiver = receiver.value;
  payer.replaceChildren();
  const sessionPlayer = game.gameId ? currentPlayerId(game.gameId) : null;
  if (!game.gameId) payer.add(new Option("Banque", BANK_ID));
  receiver.replaceChildren(new Option("Banque", BANK_ID));
  game.players.forEach((player) => {
    if (!game.gameId || (sessionPlayer && player.id === sessionPlayer)) {
      payer.add(new Option(`${player.name} · ${money(player.balance)}`, player.id));
    }
    receiver.add(new Option(`${player.name} · ${money(player.balance)}`, player.id));
  });
  payer.value = [...payer.options].some((option) => option.value === selectedPayer)
    ? selectedPayer
    : payer.options[0]?.value || "";
  receiver.value = [...receiver.options].some((option) => option.value === selectedReceiver)
    ? selectedReceiver
    : game.players[0].id;
  if (receiver.value === payer.value && payer.value !== BANK_ID) receiver.value = BANK_ID;
  if (receiver.value === BANK_ID && payer.value === BANK_ID) receiver.value = game.players[0].id;

  const accountPlayer = document.querySelector("#account-player");
  const selectedAccountPlayer = accountPlayer.value;
  accountPlayer.replaceChildren();
  game.players.forEach((player) => accountPlayer.add(new Option(player.name, player.id)));
  accountPlayer.value = game.players.some((player) => player.id === selectedAccountPlayer)
    ? selectedAccountPlayer
    : game.players[game.activePlayer]?.id || game.players[0].id;
  renderCardPaymentTargets();
}

function renderCardPaymentTargets() {
  const receiver = document.querySelector("#card-payment-receiver");
  if (!receiver || !game) return;
  const selectedReceiver = receiver.value;
  const payerId = document.querySelector("#account-player").value;
  receiver.replaceChildren(new Option("Banque", BANK_ID));
  game.players
    .filter((player) => player.id !== payerId)
    .forEach((player) => {
      receiver.add(new Option(player.name, player.id));
    });
  receiver.value = [...receiver.options].some((option) => option.value === selectedReceiver)
    ? selectedReceiver
    : BANK_ID;
}

function monthlyCardSpend(playerId, now = new Date()) {
  return game.history.reduce((total, transaction) => {
    const date = new Date(transaction.timestamp || 0);
    return transaction.from === playerId &&
      transaction.metadata?.action === "card-payment" &&
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth()
      ? total + transaction.amount
      : total;
  }, 0);
}

function renderAccounts() {
  const player = playerById(document.querySelector("#account-player").value);
  const balances = document.querySelector("#account-balances");
  balances.replaceChildren();
  if (!player) return;

  const accounts = [
    { label: accountNames.checking, value: player.balance, masked: "•••• 2026" },
    { label: accountNames.savings, value: player.savingsBalance, masked: "Livret fictif" },
    { label: accountNames.project, value: player.projectBalance, masked: "Objectif 10 000 M" },
  ];
  accounts.forEach((account) => {
    const card = document.createElement("article");
    card.className = "account-balance-card";
    const label = document.createElement("span");
    label.textContent = account.label;
    const value = document.createElement("strong");
    value.textContent = money(account.value);
    const number = document.createElement("small");
    number.textContent = account.masked;
    card.append(label, value, number);
    balances.append(card);
  });

  const progress = Math.min(100, Math.floor((player.projectBalance / PROJECT_GOAL) * 100));
  document.querySelector("#project-progress").value = progress;
  document.querySelector("#project-progress-label").textContent = `${progress} %`;
  const cardLocked = player.cardLocked;
  document.querySelector("#card-status").textContent = cardLocked ? "Carte verrouillée" : "Carte active";
  document.querySelector("#card-status").classList.toggle("card-locked", cardLocked);
  document.querySelector("#toggle-card").textContent = cardLocked
    ? "Déverrouiller la carte fictive"
    : "Verrouiller la carte";

  const now = new Date();
  const monthlySpend = monthlyCardSpend(player.id, now);
  document.querySelector("#monthly-spend").textContent =
    `${money(monthlySpend)} / ${money(MONTHLY_CARD_LIMIT)}`;
  document.querySelector("#monthly-progress").value = Math.min(MONTHLY_CARD_LIMIT, monthlySpend);
  document.querySelector("#card-payment-submit").disabled = cardLocked || monthlySpend >= MONTHLY_CARD_LIMIT;
  renderCardPaymentTargets();
}

function transactionDescription(transaction) {
  if (transaction.metadata?.action === "account-transfer") {
    return `Virement interne · ${accountNames[transaction.metadata.fromAccount]} vers ${accountNames[transaction.metadata.toAccount]}`;
  }
  return transaction.description || "Opération";
}

function renderHistory() {
  const list = document.querySelector("#history-list");
  const query = document.querySelector("#history-search").value.trim().toLocaleLowerCase("fr-FR");
  const rows = [...game.history]
    .reverse()
    .map((transaction) => {
      const internal = transaction.metadata?.action === "account-transfer";
      const title = internal
        ? `Virement interne · ${playerName(game, transaction.metadata.playerId)}`
        : `${playerName(game, transaction.from)} → ${playerName(game, transaction.to)}`;
      return { transaction, title, description: transactionDescription(transaction) };
    })
    .filter(
      ({ transaction, title, description }) =>
        !query || `${title} ${description} ${transaction.amount}`.toLocaleLowerCase("fr-FR").includes(query)
    );

  list.replaceChildren();
  rows.slice(0, 40).forEach(({ transaction, title, description }) => {
    const row = document.createElement("li");
    row.className = "standalone-row";
    const copy = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = title;
    const details = document.createElement("p");
    details.textContent = `${description} · ${transaction.time || ""}`;
    copy.append(name, details);
    const amount = document.createElement("span");
    amount.className = "balance";
    amount.textContent = money(transaction.amount);
    row.append(copy, amount);
    list.append(row);
  });
  document.querySelector("#empty-history").hidden = rows.length > 0;
  document.querySelector("#empty-history").textContent = query
    ? "Aucune opération ne correspond à cette recherche."
    : "Les opérations apparaîtront ici.";
  document.querySelector("#undo").disabled = game.history.length === 0 || Boolean(game.gameId);
  document.querySelector("#new-game").disabled = Boolean(game.gameId);
}

function render() {
  setupScreen.hidden = Boolean(game);
  gameScreen.hidden = !game;
  if (!game) return;
  document.querySelector("#player-count").textContent = `${game.players.length} joueurs`;
  const featuredPlayer = playerById(game.players[game.activePlayer]?.id) || game.players[0];
  document.querySelector("#welcome-heading").textContent =
    `Bonjour ${featuredPlayer.name}, vos finances en un coup d'œil.`;
  const lastActivity = game.history.reduce(
    (latest, item) => Math.max(latest, Number(item.timestamp) || 0),
    game.updatedAt || 0
  );
  document.querySelector("#last-updated").textContent =
    `Dernière mise à jour : ${new Date(lastActivity || Date.now()).toLocaleString("fr-FR")}`;
  renderPlayers();
  renderAccounts();
  renderHistory();
  if (isSpectatorGame(game.gameId)) {
    document.querySelectorAll("main button, main input, main select, main textarea").forEach((control) => {
      control.disabled = true;
    });
  }
}

try {
  game = loadGame();
  if (game) {
    initializePlayerAccounts(game.players);
    saveGame(game);
    if (game.gameId)
      connectGameEvents(game, (updatedGame) => {
        game = updatedGame;
        initializePlayerAccounts(game.players);
        render();
      }).catch((error) => showMessage(`Connexion à la partie impossible : ${error.message}`));
  }
} catch (error) {
  showMessage(`Impossible de charger la partie : ${error.message}`);
}
render();
if (!game)
  restoreLastGame((updatedGame) => {
    game = updatedGame;
    initializePlayerAccounts(game.players);
    render();
  }).catch((error) => showMessage(`Reprise de la partie impossible : ${error.message}`));

document.querySelector("#setup-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const names = document
    .querySelector("#player-names")
    .value.split(/\r?\n/)
    .map((name) => name.trim())
    .filter(Boolean);
  const balance = Number(document.querySelector("#starting-balance").value);
  if (
    names.length < 2 ||
    names.length > 6 ||
    names.some((name) => name.length > 24) ||
    new Set(names.map((name) => name.toLocaleLowerCase("fr-FR"))).size !== names.length
  ) {
    showMessage("Saisissez entre 2 et 6 noms de joueurs uniques.");
    return;
  }
  if (!Number.isSafeInteger(balance) || balance < 0 || balance > 999999999) {
    showMessage("Saisissez un capital de départ valide.");
    return;
  }
  game = {
    players: names.map((name) => ({
      id: crypto.randomUUID(),
      name,
      balance,
      savingsBalance: 0,
      projectBalance: 0,
      cardLocked: false,
    })),
    history: [],
    positions: {},
    activePlayer: 0,
    turnNumber: 0,
    doubles: {},
    owners: {},
    buildings: {},
    mortgages: {},
    installments: {},
    tradeOffers: [],
    boardLog: [],
    updatedAt: Date.now(),
  };
  game.players.forEach((player) => {
    game.positions[player.id] = 0;
  });
  try {
    saveGame(game);
    showMessage("La partie est créée et sauvegardée sur cet appareil.", true);
    render();
  } catch (error) {
    game = null;
    showMessage(`La sauvegarde a échoué : ${error.message}`);
  }
});

document.querySelector("#transaction-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (game?.gameId && document.querySelector("#payer").value !== currentPlayerId(game.gameId)) {
    showMessage("Vous ne pouvez utiliser que votre propre compte.");
    return;
  }
  try {
    transact(
      game,
      document.querySelector("#payer").value,
      document.querySelector("#receiver").value,
      Number(document.querySelector("#amount").value),
      document.querySelector("#description").value.trim()
    );
    event.target.reset();
    showMessage("Opération enregistrée.", true);
    render();
  } catch (error) {
    showMessage(error.message);
  }
});

document.querySelector("#payer").addEventListener("change", () => {
  const payer = document.querySelector("#payer");
  const receiver = document.querySelector("#receiver");
  [...receiver.options].forEach((option) => {
    option.disabled = option.value !== BANK_ID && option.value === payer.value;
  });
  if (receiver.value === payer.value && payer.value !== BANK_ID) receiver.value = BANK_ID;
});

document.querySelector("#account-player").addEventListener("change", renderAccounts);
document.querySelector("#history-search").addEventListener("input", renderHistory);

document.querySelector("#card-payment-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const player = playerById(document.querySelector("#account-player").value);
  const receiver = document.querySelector("#card-payment-receiver").value;
  const amount = Number(document.querySelector("#card-payment-amount").value);
  if (!player) {
    showMessage("Choisissez le titulaire de la carte.");
    return;
  }
  if (player.cardLocked) {
    showMessage("Déverrouillez la carte avant d'effectuer un paiement.");
    return;
  }
  const remaining = MONTHLY_CARD_LIMIT - monthlyCardSpend(player.id);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > remaining) {
    showMessage(
      `Le paiement doit être valide et ne pas dépasser le plafond restant de ${money(Math.max(0, remaining))}.`
    );
    return;
  }
  try {
    transact(
      game,
      player.id,
      receiver,
      amount,
      document.querySelector("#card-payment-description").value.trim() || "Paiement par carte fictive",
      { action: "card-payment" }
    );
    event.target.reset();
    showMessage("Paiement fictif effectué.", true);
    render();
  } catch (error) {
    showMessage(error.message);
  }
});

document.querySelector("#savings-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const playerId = document.querySelector("#account-player").value;
  const from = document.querySelector("#savings-from").value;
  const to = document.querySelector("#savings-to").value;
  const amount = Number(document.querySelector("#savings-amount").value);
  const sourceField = accountFields[from];
  const targetField = accountFields[to];
  const player = playerById(playerId);
  if (
    !player ||
    !sourceField ||
    !targetField ||
    from === to ||
    !Number.isSafeInteger(amount) ||
    amount <= 0
  ) {
    showMessage("Choisissez deux comptes différents et un montant valide.");
    return;
  }
  if (player[sourceField] < amount) {
    showMessage(`Le solde du ${accountNames[from]} est insuffisant.`);
    return;
  }
  if (!Number.isSafeInteger(player[targetField] + amount)) {
    showMessage(`Le solde du ${accountNames[to]} dépasserait la limite autorisée.`);
    return;
  }

  const updatedGame = JSON.parse(JSON.stringify(game));
  const updatedPlayer = playerById(playerId, updatedGame);
  updatedPlayer[sourceField] -= amount;
  updatedPlayer[targetField] += amount;
  updatedGame.history.push({
    from: playerId,
    to: playerId,
    amount,
    description: `Épargne · ${accountNames[from]} vers ${accountNames[to]}`,
    time: new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
    timestamp: Date.now(),
    changes: { [playerId]: 0 },
    metadata: { action: "account-transfer", playerId, fromAccount: from, toAccount: to },
  });
  updatedGame.updatedAt = Date.now();
  try {
    saveGame(updatedGame);
    game = updatedGame;
    event.target.reset();
    showMessage("Virement interne effectué.", true);
    render();
  } catch (error) {
    showMessage(`Le virement n'a pas été sauvegardé : ${error.message}`);
  }
});

document.querySelector("#toggle-card").addEventListener("click", () => {
  const updatedGame = JSON.parse(JSON.stringify(game));
  const player = playerById(document.querySelector("#account-player").value, updatedGame);
  if (!player) return;
  player.cardLocked = !player.cardLocked;
  updatedGame.updatedAt = Date.now();
  try {
    saveGame(updatedGame);
    game = updatedGame;
    renderAccounts();
    showMessage(player.cardLocked ? "Carte fictive verrouillée." : "Carte fictive déverrouillée.", true);
  } catch (error) {
    showMessage(`Le changement de carte n'a pas été sauvegardé : ${error.message}`);
  }
});

document.querySelector("#export-history").addEventListener("click", () => {
  const rows = [["Date", "Joueur ou origine", "Opération", "Montant fictif"]];
  game.history.forEach((transaction) => {
    rows.push([
      new Date(transaction.timestamp || Date.now()).toLocaleString("fr-FR"),
      transaction.metadata?.action === "account-transfer"
        ? playerName(game, transaction.metadata.playerId)
        : playerName(game, transaction.from),
      transactionDescription(transaction),
      String(transaction.amount),
    ]);
  });
  const csv = rows
    .map((row) => row.map((field) => `"${String(field).replace(/"/g, '""')}"`).join(";"))
    .join("\r\n");
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "citadelle-operations.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
});

document.querySelector("#undo").addEventListener("click", () => {
  if (!game || !game.history.length) return;
  const updatedGame = JSON.parse(JSON.stringify(game));
  const transaction = updatedGame.history.pop();
  const metadata = transaction.metadata || {};
  if (metadata.action === "account-transfer") {
    const player = playerById(metadata.playerId, updatedGame);
    player[accountFields[metadata.fromAccount]] += transaction.amount;
    player[accountFields[metadata.toAccount]] -= transaction.amount;
  } else {
    updatedGame.players.forEach((player) => {
      if (transaction.changes?.[player.id]) player.balance -= transaction.changes[player.id];
    });
    if (metadata.action === "property-purchase") delete updatedGame.owners[metadata.propertyId];
    if (metadata.action === "property-build")
      updatedGame.buildings[metadata.propertyId] = metadata.previousBuilding;
    if (metadata.action === "property-mortgage") delete updatedGame.mortgages[metadata.propertyId];
    if (metadata.action === "property-unmortgage") updatedGame.mortgages[metadata.propertyId] = true;
    if (metadata.action === "property-trade") {
      updatedGame.owners[metadata.propertyId] = metadata.previousOwner;
      const offer = updatedGame.tradeOffers.find((item) => item.id === metadata.offerId);
      if (offer) {
        offer.status = "En attente";
        offer.history.push({
          status: offer.status,
          date: new Date().toLocaleString("fr-FR"),
          note: "Échange annulé",
        });
      }
      const counter = metadata.counterTo
        ? updatedGame.tradeOffers.find((item) => item.id === metadata.counterTo)
        : null;
      if (counter) {
        counter.status = "Contre-offre reçue";
        counter.history.push({
          status: counter.status,
          date: new Date().toLocaleString("fr-FR"),
          note: "Échange annulé",
        });
      }
    }
    if (metadata.action === "property-installment") {
      if (metadata.previousPlan) updatedGame.installments[metadata.propertyId] = metadata.previousPlan;
      else delete updatedGame.installments[metadata.propertyId];
      if (metadata.previousOwner) updatedGame.owners[metadata.propertyId] = metadata.previousOwner;
      else delete updatedGame.owners[metadata.propertyId];
    }
  }
  if (
    updatedGame.players.some(
      (player) =>
        !Number.isSafeInteger(player.balance) ||
        !Number.isSafeInteger(player.savingsBalance) ||
        !Number.isSafeInteger(player.projectBalance)
    )
  ) {
    showMessage("Cette annulation est incompatible avec les soldes actuels.");
    return;
  }

  let previousBookings = null;
  try {
    if (metadata.action === "travel-booking") {
      const bookingKey = getScopedStorageKey(TRAVEL_BOOKINGS_KEY);
      previousBookings = localStorage.getItem(bookingKey);
      const savedBookings = previousBookings ? JSON.parse(previousBookings) : [];
      if (!Array.isArray(savedBookings)) throw new Error("Les réservations sauvegardées sont invalides.");
      const updatedBookings = savedBookings.filter((booking) => booking.id !== metadata.bookingId);
      localStorage.setItem(bookingKey, JSON.stringify(updatedBookings));
    }
    updatedGame.updatedAt = Date.now();
    saveGame(updatedGame);
  } catch (error) {
    if (previousBookings !== null) {
      try {
        localStorage.setItem(getScopedStorageKey(TRAVEL_BOOKINGS_KEY), previousBookings);
      } catch (restoreError) {
        showMessage(
          `L'annulation a échoué (${error.message}) et la réservation n'a pas pu être restaurée (${restoreError.message}).`
        );
        return;
      }
    }
    showMessage(`La sauvegarde a échoué : ${error.message}`);
    return;
  }
  game = updatedGame;
  showMessage("Dernière opération annulée.", true);
  render();
});

document.querySelector("#new-game").addEventListener("click", () => {
  if (game?.gameId) {
    showMessage("Quittez la partie depuis le salon multijoueur.");
    return;
  }
  if (!window.confirm("Terminer cette partie et effacer ses données locales ?")) return;
  try {
    saveGame(null);
    game = null;
    showMessage("La partie a été effacée.", true);
    render();
  } catch (error) {
    showMessage(`Impossible d'effacer la partie : ${error.message}`);
  }
});
