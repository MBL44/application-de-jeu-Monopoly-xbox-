import {
  BANK_ID,
  connectGameEvents,
  currentPlayerId,
  getScopedStorageKey,
  isSpectatorGame,
  loadGame,
  money,
  restoreLastGame,
  saveGame,
  transact,
} from "../shared/game-state.js";
import { PROPERTIES } from "../shared/properties.js";

const TRAVEL_OFFERS = [
  {
    id: "escale-paris",
    title: "Escapade parisienne",
    place: "Paris, France",
    nights: 2,
    price: 180,
    tag: "Séjour citadin",
  },
  {
    id: "train-lyon",
    title: "Cap sur Lyon",
    place: "Lyon, France",
    nights: 1,
    price: 120,
    tag: "Escale en train",
  },
  {
    id: "weekend-cote",
    title: "Week-end en bord de mer",
    place: "Côte d'Azur, France",
    nights: 3,
    price: 260,
    tag: "Coup de cœur",
  },
];
const TRAVEL_BOOKINGS_KEY = "citadelle-travel-bookings-v1";
const message = document.querySelector("#message");
let game = null;
let bookings = [];
let counteringOfferId = null;

function showMessage(text, success = false) {
  message.textContent = text;
  message.classList.toggle("success", success);
}

function playerById(id, source = game) {
  return source?.players.find((player) => player.id === id);
}

function selectedPropertyPlayer() {
  return playerById(document.querySelector("#property-player").value);
}

function propertyById(id) {
  return PROPERTIES.find((property) => property.id === id);
}

function groupProperties(property) {
  return PROPERTIES.filter((item) => item.group === property.group);
}

function groupOwned(property, ownerId) {
  return groupProperties(property).every((item) => game.owners[item.id] === ownerId);
}

function buildingFor(propertyId, source = game) {
  return source.buildings[propertyId] || { houses: 0, hotel: false };
}

function isUnbuilt(propertyId) {
  const building = buildingFor(propertyId);
  return !building.houses && !building.hotel;
}

function renderOffers() {
  const list = document.querySelector("#travel-list");
  const offerSelect = document.querySelector("#offer");
  const selected = offerSelect.value;
  list.replaceChildren();
  offerSelect.replaceChildren(new Option("Choisir un séjour", ""));
  TRAVEL_OFFERS.forEach((offer) => {
    const card = document.createElement("article");
    card.className = "travel-offer panel";
    const art = document.createElement("div");
    art.className = "travel-offer-art";
    const body = document.createElement("div");
    body.className = "travel-offer-body";
    const tag = document.createElement("span");
    tag.className = "travel-place";
    tag.textContent = `${offer.tag} · ${offer.place}`;
    const title = document.createElement("h2");
    title.textContent = offer.title;
    const meta = document.createElement("p");
    meta.textContent = `${offer.nights} nuit${offer.nights > 1 ? "s" : ""} · ${money(offer.price)}`;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quiet-button";
    button.textContent = "Choisir ce séjour →";
    button.addEventListener("click", () => {
      offerSelect.value = offer.id;
      updateBookingTotal();
      document.querySelector("#booking-form").scrollIntoView({ behavior: "smooth", block: "center" });
    });
    body.append(tag, title, meta, button);
    card.append(art, body);
    list.append(card);
    offerSelect.add(new Option(`${offer.title} · ${money(offer.price)}`, offer.id));
  });
  if (TRAVEL_OFFERS.some((offer) => offer.id === selected)) offerSelect.value = selected;
}

function fillPlayerSelect(id, placeholder, selectedValue = "", ownOnly = false) {
  const select = document.querySelector(`#${id}`);
  const selected = selectedValue || select.value;
  select.replaceChildren(new Option(placeholder, ""));
  if (!game) {
    select.disabled = true;
    return;
  }
  select.disabled = false;
  const sessionPlayer = game.gameId ? currentPlayerId(game.gameId) : null;
  game.players
    .filter((player) => !ownOnly || !game.gameId || player.id === sessionPlayer)
    .forEach((player) => select.add(new Option(player.name, player.id)));
  select.value = game.players.some((player) => player.id === selected)
    ? selected
    : game.players[game.activePlayer]?.id || game.players[0].id;
}

function renderPlayerSelects() {
  fillPlayerSelect("traveler", "Choisir un joueur", "", true);
  fillPlayerSelect("property-player", "Choisir un joueur", "", true);
  fillPlayerSelect("rent-player", "Joueur qui paie", "", true);
  fillPlayerSelect("trade-seller", "Joueur vendeur", "", true);
  fillPlayerSelect("trade-buyer", "Joueur destinataire");
  renderTradeProperties();
  renderRentProperties();
}

function renderBookings() {
  const list = document.querySelector("#bookings-list");
  list.replaceChildren();
  bookings.forEach((booking) => {
    const row = document.createElement("li");
    row.className = "standalone-row";
    const details = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = booking.offerTitle;
    const meta = document.createElement("p");
    meta.textContent = `${booking.playerName} · ${booking.date} · ${booking.nights} nuit${booking.nights > 1 ? "s" : ""}`;
    details.append(title, meta);
    const price = document.createElement("span");
    price.className = "balance";
    price.textContent = money(booking.price);
    row.append(details, price);
    list.append(row);
  });
  document.querySelector("#empty-bookings").hidden = bookings.length > 0;
}

function updateBookingTotal() {
  const offer = TRAVEL_OFFERS.find((item) => item.id === document.querySelector("#offer").value);
  document.querySelector("#booking-total").textContent = offer
    ? `Total fictif : ${money(offer.price)}`
    : "Sélectionnez un séjour.";
}

function propertyRent(property, diceTotal = 7) {
  const ownerId = game.owners[property.id];
  if (!ownerId || game.mortgages[property.id]) return 0;
  if (property.type === "utility") {
    const ownedCount = PROPERTIES.filter(
      (item) => item.type === "utility" && game.owners[item.id] === ownerId
    ).length;
    return property.rents[ownedCount - 1] * diceTotal;
  }
  if (property.type === "station") {
    const ownedCount = PROPERTIES.filter(
      (item) => item.type === "station" && game.owners[item.id] === ownerId
    ).length;
    return property.rents[ownedCount - 1];
  }
  const building = buildingFor(property.id);
  if (building.hotel) return property.rents[5];
  if (building.houses) return property.rents[building.houses];
  return property.rents[0] * (groupOwned(property, ownerId) ? 2 : 1);
}

function propertyRentLabel(property) {
  if (property.type === "utility") return "4× ou 10× les dés";
  if (property.type === "station") return "25–200 M selon les gares";
  return `${money(property.rents[0])} à ${money(property.rents[5])}`;
}

function stockCounts() {
  return Object.values(game.buildings).reduce(
    (stock, building) => ({
      houses: stock.houses + (building.houses || 0),
      hotels: stock.hotels + (building.hotel ? 1 : 0),
    }),
    { houses: 0, hotels: 0 }
  );
}

function renderProperties() {
  const list = document.querySelector("#property-list");
  list.replaceChildren();
  if (!game) {
    document.querySelector("#houses-stock").textContent = "32";
    document.querySelector("#hotels-stock").textContent = "12";
    document.querySelector("#property-portfolio-total").textContent = "0 titre possédé";
    renderRentProperties();
    renderTradeProperties();
    renderAuctionPropertySelect();
    return;
  }
  const activePlayer = selectedPropertyPlayer();
  let owned = 0;
  PROPERTIES.forEach((property) => {
    const ownerId = game.owners[property.id];
    const owner = playerById(ownerId);
    const installment = game.installments[property.id];
    const building = buildingFor(property.id);
    const card = document.createElement("article");
    card.className = "voyage-property-card panel";
    const strip = document.createElement("span");
    strip.className = `property-color ${property.color}`;
    const content = document.createElement("div");
    content.className = "voyage-property-content";
    const name = document.createElement("strong");
    name.textContent = property.name;
    const meta = document.createElement("p");
    const buildingLabel = building.hotel
      ? "1 hôtel"
      : `${building.houses} maison${building.houses === 1 ? "" : "s"}`;
    const mortgageLabel = game.mortgages[property.id] ? " · Hypothéquée" : "";
    meta.textContent = `${property.group} · ${owner ? `Propriétaire : ${owner.name}` : installment ? `Paiement en cours par ${playerById(installment.playerId)?.name || "un joueur"}` : "Disponible"} · ${buildingLabel}${mortgageLabel}`;
    const rent = document.createElement("small");
    rent.textContent = `Prix ${money(property.price)} · Loyer ${propertyRentLabel(property)}`;
    content.append(name, meta, rent);
    const actions = document.createElement("div");
    actions.className = "property-actions";
    if (owner) owned += 1;
    if (!owner && !installment) {
      actions.append(
        propertyButton(
          property,
          "buy",
          `Acheter · ${money(property.price)}`,
          !activePlayer || activePlayer.balance < property.price
        ),
        propertyButton(property, "auction", "Enchérir")
      );
    } else if (!owner && installment) {
      const reserved = document.createElement("span");
      reserved.className = "property-owner-label";
      reserved.textContent = "Réservée pendant le paiement";
      actions.append(reserved);
    } else if (activePlayer?.id === owner.id) {
      if (!property.type && groupOwned(property, owner.id) && !game.mortgages[property.id]) {
        const group = groupProperties(property);
        const levels = group.map((item) => {
          const current = buildingFor(item.id);
          return current.hotel ? 5 : current.houses;
        });
        const minimum = Math.min(...levels);
        const canHotel = building.houses === 4 && levels.every((level) => level >= 4);
        const canHouse = building.houses < 4 && building.houses === minimum;
        if (canHotel || canHouse) {
          const stock = stockCounts();
          const allowed = canHotel ? stock.hotels > 0 : stock.houses < 32;
          actions.append(
            propertyButton(
              property,
              "build",
              canHotel ? `Hôtel · ${money(property.houseCost)}` : `Maison · ${money(property.houseCost)}`,
              !allowed || owner.balance < property.houseCost
            )
          );
        }
      }
      if (building.hotel || building.houses > 0) {
        actions.append(propertyButton(property, "sell-building", "Revendre un bâtiment"));
      }
      if (isUnbuilt(property.id) && groupProperties(property).every((item) => isUnbuilt(item.id))) {
        const mortgage = Boolean(game.mortgages[property.id]);
        const mortgageValue = Math.floor(property.price / 2);
        const redeemValue = Math.ceil(mortgageValue * 1.1);
        actions.append(
          propertyButton(
            property,
            mortgage ? "redeem" : "mortgage",
            mortgage ? `Lever · ${money(redeemValue)}` : `Hypothéquer · +${money(mortgageValue)}`,
            mortgage ? owner.balance < redeemValue : false
          )
        );
      }
    } else {
      const ownerLabel = document.createElement("span");
      ownerLabel.className = "property-owner-label";
      ownerLabel.textContent = `Joueur : ${owner?.name || "inconnu"}`;
      actions.append(ownerLabel);
    }
    card.append(strip, content, actions);
    list.append(card);
  });
  const stock = stockCounts();
  document.querySelector("#houses-stock").textContent = String(32 - stock.houses);
  document.querySelector("#hotels-stock").textContent = String(12 - stock.hotels);
  document.querySelector("#property-portfolio-total").textContent =
    `${owned} titre${owned === 1 ? "" : "s"} possédé${owned === 1 ? "" : "s"}`;
  renderRentProperties();
  renderTradeProperties();
  renderAuctionPropertySelect();
}

function propertyButton(property, action, label, disabled = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "quiet-button";
  button.dataset.propertyAction = action;
  button.dataset.propertyId = property.id;
  button.textContent = label;
  button.disabled = disabled;
  return button;
}

function renderRentProperties() {
  const select = document.querySelector("#rent-property");
  const selected = select.value;
  const payerId = document.querySelector("#rent-player").value;
  select.replaceChildren(new Option("Choisir une propriété", ""));
  if (!game) {
    updateRentAmount();
    return;
  }
  PROPERTIES.forEach((property) => {
    const ownerId = game.owners[property.id];
    if (ownerId && ownerId !== payerId && !game.mortgages[property.id]) {
      select.add(
        new Option(
          `${property.name} · ${playerById(ownerId)?.name || "Propriétaire"} · ${money(propertyRent(property))}`,
          property.id
        )
      );
    }
  });
  if ([...select.options].some((option) => option.value === selected)) select.value = selected;
  updateRentAmount();
}

function updateRentAmount() {
  const property = propertyById(document.querySelector("#rent-property").value);
  const diceTotal = Number(document.querySelector("#rent-dice").value);
  const total = property ? propertyRent(property, diceTotal) : 0;
  document.querySelector("#rent-amount").textContent = total
    ? `Loyer simulé : ${money(total)}`
    : "Sélectionnez une propriété.";
}

function renderTradeProperties() {
  const select = document.querySelector("#trade-property");
  const sellerId = document.querySelector("#trade-seller").value;
  const selected = select.value;
  select.replaceChildren(new Option("Choisir un titre nu", ""));
  if (!game) return;
  PROPERTIES.forEach((property) => {
    if (game.owners[property.id] === sellerId && isUnbuilt(property.id)) {
      select.add(
        new Option(`${property.name}${game.mortgages[property.id] ? " · Hypothéquée" : ""}`, property.id)
      );
    }
  });
  if ([...select.options].some((option) => option.value === selected)) select.value = selected;
}

function renderAuctionPropertySelect() {
  const select = document.querySelector("#auction-property");
  const selected = select.value;
  select.replaceChildren(new Option("Choisir une propriété libre", ""));
  if (!game) {
    document.querySelector("#auction-form").hidden = false;
    return;
  }
  PROPERTIES.forEach((property) => {
    if (!game.owners[property.id] && !game.installments[property.id]) {
      select.add(new Option(`${property.name} · ${money(property.price)}`, property.id));
    }
  });
  if ([...select.options].some((option) => option.value === selected)) select.value = selected;
  document.querySelector("#auction-form").hidden = Boolean(game.auction);
}

function renderTradeOffers() {
  const list = document.querySelector("#trade-offers");
  list.replaceChildren();
  (game?.tradeOffers || []).forEach((offer) => {
    const row = document.createElement("li");
    row.className = "standalone-row";
    const details = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = `${playerById(offer.sellerId)?.name || "Joueur"} propose ${offer.propertyName} à ${playerById(offer.buyerId)?.name || "Joueur"}`;
    const meta = document.createElement("p");
    meta.textContent = `${money(offer.price)} · ${offer.status} · ${offer.updatedAt}`;
    details.append(title, meta);
    if (offer.history?.length) {
      const history = document.createElement("details");
      history.className = "offer-history";
      const summary = document.createElement("summary");
      summary.textContent = `Historique (${offer.history.length})`;
      const entries = document.createElement("ol");
      offer.history.forEach((entry) => {
        const item = document.createElement("li");
        item.textContent = `${entry.date} · ${entry.status}${entry.note ? ` · ${entry.note}` : ""}`;
        entries.append(item);
      });
      history.append(summary, entries);
      details.append(history);
    }
    const actions = document.createElement("div");
    actions.className = "property-actions";
    if (offer.status === "En attente" || offer.status === "Contre-offre reçue") {
      if (offer.status === "En attente") {
        const accept = document.createElement("button");
        accept.type = "button";
        accept.className = "quiet-button";
        accept.dataset.offerAction = "accept";
        accept.dataset.offerId = offer.id;
        accept.textContent = "Accepter";
        const reject = document.createElement("button");
        reject.type = "button";
        reject.className = "quiet-button";
        reject.dataset.offerAction = "reject";
        reject.dataset.offerId = offer.id;
        reject.textContent = "Refuser";
        actions.append(accept, reject);
      }
      const counter = document.createElement("button");
      counter.type = "button";
      counter.className = "quiet-button";
      counter.dataset.offerAction = "counter";
      counter.dataset.offerId = offer.id;
      counter.textContent = offer.status === "En attente" ? "Contre-proposer" : "Reprendre la contre-offre";
      actions.append(counter);
    }
    row.append(details, actions);
    list.append(row);
  });
  document.querySelector("#empty-offers").hidden = Boolean(game?.tradeOffers?.length);
}

function setGame(updatedGame, messageText, success = true) {
  try {
    saveGame(updatedGame);
    game = updatedGame;
    renderAll();
    showMessage(messageText, success);
    return true;
  } catch (error) {
    showMessage(`La sauvegarde a échoué : ${error.message}`);
    return false;
  }
}

function renderAuction() {
  const container = document.querySelector("#auction-active");
  container.replaceChildren();
  if (!game) {
    container.hidden = true;
    return;
  }
  const auction = game.auction;
  if (!auction) {
    container.hidden = true;
    return;
  }
  container.hidden = false;
  const property = propertyById(auction.propertyId);
  const bidder = playerById(auction.bidderId);
  const heading = document.createElement("strong");
  heading.textContent = `Enchère en cours · ${property?.name || "Propriété"}`;
  const current = document.createElement("p");
  current.textContent = `Mise actuelle : ${auction.currentBid ? money(auction.currentBid) : "10 M"}${bidder ? ` · ${bidder.name}` : " · aucune offre"} · `;
  const timer = document.createElement("span");
  timer.id = "auction-countdown";
  timer.textContent = "60 s";
  current.append(timer);
  const form = document.createElement("form");
  form.className = "auction-form";
  const playerSelect = document.createElement("select");
  playerSelect.required = true;
  playerSelect.setAttribute("aria-label", "Joueur qui enchérit");
  game.players.forEach((player) =>
    playerSelect.add(new Option(`${player.name} · solde ${money(player.balance)}`, player.id))
  );
  const amountInput = document.createElement("input");
  amountInput.type = "number";
  amountInput.min = String(auction.currentBid ? auction.currentBid + 10 : 10);
  amountInput.max = "999999999";
  amountInput.step = "10";
  amountInput.required = true;
  amountInput.value = String(auction.currentBid ? auction.currentBid + 10 : 10);
  amountInput.setAttribute("aria-label", "Montant de la surenchère");
  const bidButton = document.createElement("button");
  bidButton.type = "submit";
  bidButton.className = "quiet-button";
  bidButton.textContent = "Surenchérir";
  form.append(playerSelect, amountInput, bidButton);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const bidderPlayer = playerById(playerSelect.value);
    const amount = Number(amountInput.value);
    const minAmount = auction.currentBid ? auction.currentBid + 10 : 10;
    if (
      !bidderPlayer ||
      !Number.isSafeInteger(amount) ||
      amount < minAmount ||
      amount % 10 !== 0 ||
      amount > bidderPlayer.balance
    ) {
      showMessage(
        "La mise doit dépasser l'offre actuelle d'au moins 10 M et rester dans le solde du joueur."
      );
      return;
    }
    const updatedGame = JSON.parse(JSON.stringify(game));
    updatedGame.auction.currentBid = amount;
    updatedGame.auction.bidderId = bidderPlayer.id;
    updatedGame.auction.bids.push({ playerId: bidderPlayer.id, amount, date: new Date().toISOString() });
    updatedGame.updatedAt = Date.now();
    setGame(updatedGame, `${bidderPlayer.name} mène l'enchère à ${money(amount)}.`);
  });
  container.append(heading, current, form);
  updateAuctionCountdown();
}

function updateAuctionCountdown() {
  if (!game?.auction) return;
  const remaining = Math.max(0, Math.ceil((game.auction.endsAt - Date.now()) / 1000));
  const countdown = document.querySelector("#auction-countdown");
  if (countdown) countdown.textContent = `${remaining} s`;
  if (remaining === 0) finishAuction();
}

function finishAuction() {
  if (!game?.auction) return;
  const auction = game.auction;
  if (auction.bidderId) {
    const property = propertyById(auction.propertyId);
    const winner = playerById(auction.bidderId);
    try {
      transact(
        game,
        winner.id,
        BANK_ID,
        auction.currentBid,
        `Enchère remportée · ${property.name}`,
        { action: "property-purchase", propertyId: property.id, auction: true },
        (updatedGame) => {
          updatedGame.owners[property.id] = winner.id;
          updatedGame.auction = null;
        }
      );
      showMessage(`${winner.name} remporte ${property.name} pour ${money(auction.currentBid)}.`, true);
    } catch (error) {
      const updatedGame = JSON.parse(JSON.stringify(game));
      updatedGame.auction = null;
      setGame(updatedGame, `L'enchère n'a pas pu être réglée : ${error.message}`, false);
      return;
    }
  } else {
    const updatedGame = JSON.parse(JSON.stringify(game));
    updatedGame.auction = null;
    setGame(updatedGame, "L'enchère est terminée sans mise.", true);
  }
  renderAll();
}

function renderAll() {
  renderPlayerSelects();
  const traveler = document.querySelector("#traveler");
  const selectedTraveler = traveler.value;
  traveler.replaceChildren();
  if (!game) {
    traveler.add(new Option("Créez une partie dans CITADELLE Banque", ""));
    traveler.disabled = true;
  } else {
    const sessionPlayer = game.gameId ? currentPlayerId(game.gameId) : null;
    traveler.disabled = Boolean(game.gameId);
    game.players
      .filter((player) => !game.gameId || player.id === sessionPlayer)
      .forEach((player) => traveler.add(new Option(`${player.name} · ${money(player.balance)}`, player.id)));
    traveler.value = game.players.some((player) => player.id === selectedTraveler)
      ? selectedTraveler
      : sessionPlayer || game.players[game.activePlayer]?.id || game.players[0].id;
  }
  renderProperties();
  renderTradeOffers();
  renderAuction();
  renderBookings();
  updateBookingTotal();
  if (isSpectatorGame(game?.gameId)) {
    document.querySelectorAll("main button, main input, main select, main textarea").forEach((control) => {
      control.disabled = true;
    });
  }
}

function buyProperty(property) {
  const buyer = selectedPropertyPlayer();
  if (!buyer || game.owners[property.id] || game.installments[property.id]) return;
  try {
    transact(
      game,
      buyer.id,
      BANK_ID,
      property.price,
      `Achat · ${property.name}`,
      {
        action: "property-purchase",
        propertyId: property.id,
      },
      (updatedGame) => {
        updatedGame.owners[property.id] = buyer.id;
      }
    );
    showMessage(`${property.name} appartient maintenant à ${buyer.name}.`, true);
    renderAll();
  } catch (error) {
    showMessage(error.message);
  }
}

function buildProperty(property) {
  const owner = selectedPropertyPlayer();
  if (
    !owner ||
    game.owners[property.id] !== owner.id ||
    !groupOwned(property, owner.id) ||
    game.mortgages[property.id]
  )
    return;
  const building = buildingFor(property.id);
  if (building.hotel) return;
  const group = groupProperties(property);
  if (group.some((item) => game.mortgages[item.id])) {
    showMessage("Levez les hypothèques du groupe avant de construire.");
    return;
  }
  const levels = group.map((item) => {
    const current = buildingFor(item.id);
    return current.hotel ? 5 : current.houses;
  });
  const minimum = Math.min(...levels);
  const canHotel = building.houses === 4 && levels.every((level) => level >= 4);
  const canHouse = building.houses < 4 && building.houses === minimum;
  const stock = stockCounts();
  if (!canHouse && !canHotel) {
    showMessage("Respectez la règle de construction équilibrée du groupe.");
    return;
  }
  if (canHotel && stock.hotels >= 12) {
    showMessage("La banque n'a plus d'hôtel disponible.");
    return;
  }
  if (canHouse && stock.houses >= 32) {
    showMessage("La banque n'a plus de maison disponible.");
    return;
  }
  const previousBuilding = { ...building };
  try {
    transact(
      game,
      owner.id,
      BANK_ID,
      property.houseCost,
      `Construction · ${property.name}`,
      {
        action: "property-build",
        propertyId: property.id,
        previousBuilding,
      },
      (updatedGame) => {
        const next = { ...previousBuilding };
        if (canHotel) {
          next.hotel = true;
          next.houses = 0;
        } else {
          next.houses += 1;
        }
        updatedGame.buildings[property.id] = next;
      }
    );
    showMessage(
      canHotel ? `Hôtel construit sur ${property.name}.` : `Maison construite sur ${property.name}.`,
      true
    );
    renderAll();
  } catch (error) {
    showMessage(error.message);
  }
}

function sellBuilding(property) {
  const owner = selectedPropertyPlayer();
  const building = buildingFor(property.id);
  if (!owner || game.owners[property.id] !== owner.id || (!building.hotel && !building.houses)) return;
  const group = groupProperties(property);
  const levels = group.map((item) => {
    const current = buildingFor(item.id);
    return current.hotel ? 5 : current.houses;
  });
  if ((building.hotel ? 5 : building.houses) !== Math.max(...levels)) {
    showMessage("Revendez les bâtiments de façon équilibrée sur tout le groupe.");
    return;
  }
  if (building.hotel && stockCounts().houses + 4 > 32) {
    showMessage("La banque n'a pas quatre maisons pour remplacer cet hôtel.");
    return;
  }
  const previousBuilding = { ...building };
  const refund = Math.floor(property.houseCost / 2);
  try {
    transact(
      game,
      BANK_ID,
      owner.id,
      refund,
      `Revente de bâtiment · ${property.name}`,
      {
        action: "property-build",
        propertyId: property.id,
        previousBuilding,
      },
      (updatedGame) => {
        updatedGame.buildings[property.id] = building.hotel
          ? { houses: 4, hotel: false }
          : { houses: building.houses - 1, hotel: false };
      }
    );
    showMessage(`Bâtiment revendu à la banque pour ${money(refund)}.`, true);
    renderAll();
  } catch (error) {
    showMessage(error.message);
  }
}

function toggleMortgage(property, redeem = false) {
  const owner = selectedPropertyPlayer();
  if (!owner || game.owners[property.id] !== owner.id) return;
  if (!isUnbuilt(property.id) || groupProperties(property).some((item) => !isUnbuilt(item.id))) {
    showMessage("Vendez tous les bâtiments du groupe avant de l'hypothéquer.");
    return;
  }
  const mortgageValue = Math.floor(property.price / 2);
  const amount = redeem ? Math.ceil(mortgageValue * 1.1) : mortgageValue;
  if (redeem && !game.mortgages[property.id]) return;
  try {
    transact(
      game,
      redeem ? owner.id : BANK_ID,
      redeem ? BANK_ID : owner.id,
      amount,
      redeem ? `Levée d'hypothèque · ${property.name}` : `Hypothèque · ${property.name}`,
      { action: redeem ? "property-unmortgage" : "property-mortgage", propertyId: property.id },
      (updatedGame) => {
        updatedGame.mortgages[property.id] = !redeem;
      }
    );
    showMessage(redeem ? "Hypothèque levée." : `Hypothèque enregistrée : ${money(amount)} versés.`, true);
    renderAll();
  } catch (error) {
    showMessage(error.message);
  }
}

document.querySelector("#travel-list").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const card = button.closest(".travel-offer");
  const index = [...card.parentElement.children].indexOf(card);
  const offer = TRAVEL_OFFERS[index];
  if (!offer) return;
  document.querySelector("#offer").value = offer.id;
  updateBookingTotal();
  document.querySelector("#booking-form").scrollIntoView({ behavior: "smooth", block: "center" });
});

document.querySelector("#offer").addEventListener("change", updateBookingTotal);
document.querySelector("#booking-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const player = playerById(document.querySelector("#traveler").value);
  const offer = TRAVEL_OFFERS.find((item) => item.id === document.querySelector("#offer").value);
  if (!player || !offer) {
    showMessage("Créez une partie et choisissez un joueur ainsi qu'un séjour.");
    return;
  }
  const booking = {
    id: crypto.randomUUID(),
    offerId: offer.id,
    offerTitle: offer.title,
    playerId: player.id,
    playerName: player.name,
    price: offer.price,
    nights: offer.nights,
    date: new Date().toLocaleDateString("fr-FR"),
  };
  const previousBookings = bookings;
  try {
    bookings = [booking, ...bookings];
    localStorage.setItem(getScopedStorageKey(TRAVEL_BOOKINGS_KEY), JSON.stringify(bookings));
    try {
      transact(game, player.id, BANK_ID, offer.price, `Voyages · ${offer.title}`, {
        action: "travel-booking",
        bookingId: booking.id,
      });
    } catch (error) {
      bookings = previousBookings;
      localStorage.setItem(getScopedStorageKey(TRAVEL_BOOKINGS_KEY), JSON.stringify(bookings));
      throw error;
    }
    renderAll();
    showMessage(
      `Réservation fictive confirmée pour ${offer.title}. Aucun argent réel n'a été transféré.`,
      true
    );
  } catch (error) {
    showMessage(error.message);
  }
});

document.querySelector("#property-player").addEventListener("change", () => {
  renderProperties();
  renderTradeProperties();
});
document.querySelector("#property-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-property-action]");
  if (!button) return;
  const property = propertyById(button.dataset.propertyId);
  if (!property) return;
  if (button.dataset.propertyAction === "buy") buyProperty(property);
  else if (button.dataset.propertyAction === "build") buildProperty(property);
  else if (button.dataset.propertyAction === "sell-building") sellBuilding(property);
  else if (button.dataset.propertyAction === "mortgage") toggleMortgage(property);
  else if (button.dataset.propertyAction === "redeem") toggleMortgage(property, true);
  else if (button.dataset.propertyAction === "auction") startAuction(property);
});

document.querySelector("#rent-player").addEventListener("change", renderRentProperties);
document.querySelector("#rent-property").addEventListener("change", updateRentAmount);
document.querySelector("#rent-dice").addEventListener("input", updateRentAmount);
document.querySelector("#rent-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const payer = playerById(document.querySelector("#rent-player").value);
  const property = propertyById(document.querySelector("#rent-property").value);
  const ownerId = property && game.owners[property.id];
  const owner = playerById(ownerId);
  const amount = property ? propertyRent(property, Number(document.querySelector("#rent-dice").value)) : 0;
  if (!payer || !owner || payer.id === owner.id || amount <= 0) {
    showMessage("Choisissez une propriété appartenant à un autre joueur.");
    return;
  }
  try {
    transact(game, payer.id, owner.id, amount, `Loyer · ${property.name}`, {
      action: "rent-payment",
      propertyId: property.id,
    });
    renderAll();
    showMessage(`${money(amount)} de loyer fictif versés à ${owner.name}.`, true);
  } catch (error) {
    showMessage(error.message);
  }
});

document.querySelector("#trade-seller").addEventListener("change", renderTradeProperties);
document.querySelector("#trade-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const seller = playerById(document.querySelector("#trade-seller").value);
  const buyer = playerById(document.querySelector("#trade-buyer").value);
  const property = propertyById(document.querySelector("#trade-property").value);
  const price = Number(document.querySelector("#trade-price").value);
  if (
    !seller ||
    !buyer ||
    !property ||
    seller.id === buyer.id ||
    game.owners[property.id] !== seller.id ||
    !isUnbuilt(property.id) ||
    !Number.isSafeInteger(price) ||
    price < 1
  ) {
    showMessage("Choisissez deux joueurs différents, un titre nu du vendeur et un prix valide.");
    return;
  }
  const offer = {
    id: crypto.randomUUID(),
    sellerId: seller.id,
    buyerId: buyer.id,
    propertyId: property.id,
    propertyName: property.name,
    price,
    status: "En attente",
    counterTo: counteringOfferId,
    createdAt: new Date().toLocaleString("fr-FR"),
    updatedAt: new Date().toLocaleString("fr-FR"),
    history: [{ status: "En attente", date: new Date().toLocaleString("fr-FR") }],
  };
  const updatedGame = JSON.parse(JSON.stringify(game));
  const original = counteringOfferId
    ? updatedGame.tradeOffers.find((item) => item.id === counteringOfferId)
    : null;
  if (
    counteringOfferId &&
    (!original ||
      original.status !== "Contre-offre reçue" ||
      original.sellerId !== seller.id ||
      original.buyerId !== buyer.id ||
      original.propertyId !== property.id)
  ) {
    showMessage("La proposition d'origine n'est plus disponible.");
    counteringOfferId = null;
    return;
  }
  if (original) {
    original.status = "Contre-offre en attente";
    original.updatedAt = offer.createdAt;
    original.history.push({ status: original.status, date: original.updatedAt });
  }
  updatedGame.tradeOffers.unshift(offer);
  updatedGame.updatedAt = Date.now();
  if (setGame(updatedGame, "Offre fictive envoyée au joueur choisi.", true)) {
    counteringOfferId = null;
    event.target.reset();
    renderPlayerSelects();
  }
});

document.querySelector("#trade-offers").addEventListener("click", (event) => {
  const button = event.target.closest("[data-offer-action]");
  if (!button) return;
  const offer = game.tradeOffers.find((item) => item.id === button.dataset.offerId);
  if (!offer || offer.status !== "En attente") return;
  if (button.dataset.offerAction === "counter") {
    counteringOfferId = offer.id;
    document.querySelector("#trade-seller").value = offer.sellerId;
    document.querySelector("#trade-buyer").value = offer.buyerId;
    renderTradeProperties();
    document.querySelector("#trade-property").value = offer.propertyId;
    document.querySelector("#trade-price").value = String(offer.price + 10);
    if (offer.status === "En attente") {
      const updatedGame = JSON.parse(JSON.stringify(game));
      const original = updatedGame.tradeOffers.find((item) => item.id === offer.id);
      original.status = "Contre-offre reçue";
      original.updatedAt = new Date().toLocaleString("fr-FR");
      original.history.push({ status: original.status, date: original.updatedAt });
      setGame(updatedGame, "Ajustez le prix puis envoyez la contre-offre.");
    } else {
      showMessage("Contre-offre reprise. Ajustez le prix puis envoyez-la.");
    }
    document.querySelector("#trade-price").focus();
    return;
  }
  if (button.dataset.offerAction === "reject") {
    const updatedGame = JSON.parse(JSON.stringify(game));
    const rejected = updatedGame.tradeOffers.find((item) => item.id === offer.id);
    rejected.status = "Refusée";
    rejected.updatedAt = new Date().toLocaleString("fr-FR");
    rejected.history.push({ status: rejected.status, date: rejected.updatedAt });
    const original = updatedGame.tradeOffers.find((item) => item.id === rejected.counterTo);
    if (original) {
      original.status = "Contre-offre refusée";
      original.updatedAt = rejected.updatedAt;
      original.history.push({ status: original.status, date: rejected.updatedAt });
    }
    setGame(updatedGame, "Offre refusée dans cette simulation.");
    return;
  }
  if (button.dataset.offerAction === "accept") {
    if (game.owners[offer.propertyId] !== offer.sellerId || !isUnbuilt(offer.propertyId)) {
      showMessage("Cette propriété n'est plus disponible pour l'échange.");
      return;
    }
    try {
      transact(
        game,
        offer.buyerId,
        offer.sellerId,
        offer.price,
        `Échange accepté · ${offer.propertyName}`,
        {
          action: "property-trade",
          propertyId: offer.propertyId,
          previousOwner: offer.sellerId,
          offerId: offer.id,
          counterTo: offer.counterTo,
        },
        (updatedGame) => {
          updatedGame.owners[offer.propertyId] = offer.buyerId;
          const accepted = updatedGame.tradeOffers.find((item) => item.id === offer.id);
          accepted.status = "Acceptée";
          accepted.updatedAt = new Date().toLocaleString("fr-FR");
          accepted.history.push({ status: accepted.status, date: accepted.updatedAt });
          const original = updatedGame.tradeOffers.find((item) => item.id === offer.counterTo);
          if (original) {
            original.status = "Contre-offre acceptée";
            original.history.push({ status: original.status, date: accepted.updatedAt });
          }
        }
      );
      showMessage("Échange validé et soldes mis à jour.", true);
      renderAll();
    } catch (error) {
      showMessage(error.message);
    }
  }
});

function startAuction(property) {
  if (!game || game.auction || game.owners[property.id] || game.installments[property.id]) return;
  const updatedGame = JSON.parse(JSON.stringify(game));
  const now = Date.now();
  updatedGame.auction = {
    propertyId: property.id,
    startedAt: now,
    endsAt: now + 60000,
    currentBid: 0,
    bidderId: null,
    bids: [],
  };
  setGame(updatedGame, `Enchère ouverte pour ${property.name} pendant 60 secondes.`, true);
}

document.querySelector("#auction-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const property = propertyById(document.querySelector("#auction-property").value);
  if (!property) {
    showMessage("Choisissez une propriété libre pour ouvrir une enchère.");
    return;
  }
  startAuction(property);
});

try {
  game = loadGame();
  const saved = localStorage.getItem(getScopedStorageKey(TRAVEL_BOOKINGS_KEY));
  bookings = saved ? JSON.parse(saved) : [];
  if (!Array.isArray(bookings)) throw new Error("Les réservations sauvegardées sont invalides.");
  if (game) {
    game.owners = game.owners || {};
    game.buildings = game.buildings || {};
    game.mortgages = game.mortgages || {};
    game.tradeOffers = Array.isArray(game.tradeOffers) ? game.tradeOffers : [];
  }
} catch (error) {
  showMessage(`Impossible de charger les données : ${error.message}`);
  game = null;
  bookings = [];
}
renderOffers();
renderAll();
if (game?.gameId)
  connectGameEvents(game, (updatedGame) => {
    game = updatedGame;
    renderAll();
  }).catch((error) => showMessage(`Connexion à la partie impossible : ${error.message}`));
else if (!game)
  restoreLastGame((updatedGame) => {
    game = updatedGame;
    renderAll();
  }).catch((error) => showMessage(`Reprise de la partie impossible : ${error.message}`));
setInterval(updateAuctionCountdown, 1000);
updateAuctionCountdown();
