import { BANK_ID, loadGame, money, saveGame, transact } from "../shared/game-state.js";
import { PROPERTIES } from "../shared/properties.js";

const noGameScreen = document.querySelector("#no-game");
const paymentScreen = document.querySelector("#payment-screen");
const payerSelect = document.querySelector("#payer");
const propertySelect = document.querySelector("#property");
const modeSelect = document.querySelector("#payment-mode");
const countSelect = document.querySelector("#installment-count");
const message = document.querySelector("#message");
let game = null;

function showMessage(text, success = false) {
  message.textContent = text;
  message.classList.toggle("success", success);
}

function playerById(id, source = game) {
  return source?.players.find((player) => player.id === id);
}

function propertyById(id) {
  return PROPERTIES.find((property) => property.id === id);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function scheduleFor(total, count) {
  const base = Math.floor(total / count);
  const remainder = total % count;
  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}

function renderPlayers() {
  const selected = payerSelect.value;
  payerSelect.replaceChildren();
  if (!game) {
    payerSelect.add(new Option("Créez d'abord une partie", ""));
    payerSelect.disabled = true;
    return;
  }
  payerSelect.disabled = false;
  game.players.forEach((player) => {
    payerSelect.add(new Option(`${player.name} · ${money(player.balance)}`, player.id));
  });
  payerSelect.value = game.players.some((player) => player.id === selected)
    ? selected
    : game.players[game.activePlayer]?.id || game.players[0].id;
}

function selectedPlayer() {
  return playerById(payerSelect.value);
}

function renderProperties() {
  const selected = propertySelect.value;
  propertySelect.replaceChildren(new Option("Choisir une propriété", ""));
  if (!game) {
    propertySelect.disabled = true;
    return;
  }
  propertySelect.disabled = false;
  const player = selectedPlayer();
  PROPERTIES.forEach((property) => {
    const ownerId = game.owners[property.id];
    const plan = game.installments[property.id];
    if (ownerId || (plan && plan.playerId !== player?.id)) return;
    const label = plan
      ? `${property.name} · échéance ${plan.payments.length + 1}/${plan.schedule.length}`
      : `${property.name} · ${money(property.price)}`;
    propertySelect.add(new Option(label, property.id));
  });
  if ([...propertySelect.options].some((option) => option.value === selected))
    propertySelect.value = selected;
}

function configurePaymentMode() {
  const plan = game?.installments[propertySelect.value];
  if (plan) {
    modeSelect.replaceChildren(new Option("Continuer l'échéancier", "installments"));
    return;
  }
  const hasBothModes = modeSelect.options.length === 2;
  if (!hasBothModes) {
    modeSelect.replaceChildren(
      new Option("Comptant", "full"),
      new Option("Paiement échelonné", "installments")
    );
    modeSelect.value = "full";
  }
}

function currentPayment() {
  const property = propertyById(propertySelect.value);
  const player = selectedPlayer();
  if (!game || !property || !player) return null;
  const plan = game.installments[property.id];
  if (plan && plan.playerId !== player.id) return null;
  const mode = plan ? "installments" : modeSelect.value;
  const schedule = plan
    ? plan.schedule
    : mode === "installments"
      ? scheduleFor(property.price, Number(countSelect.value))
      : [property.price];
  const paid = plan ? plan.payments.reduce((sum, payment) => sum + payment.amount, 0) : 0;
  const due = plan ? schedule[plan.payments.length] : mode === "installments" ? schedule[0] : property.price;
  return {
    property,
    player,
    plan,
    mode,
    schedule,
    paid,
    due,
    remaining: property.price - paid,
  };
}

function renderSummary() {
  const payment = currentPayment();
  const countField = document.querySelector("#installment-count-field");
  const activePlan = payment?.plan;
  const installmentMode = Boolean(activePlan) || modeSelect.value === "installments";
  countField.hidden = Boolean(activePlan) || !payment || !installmentMode;
  modeSelect.disabled = Boolean(activePlan) || !payment;
  countSelect.disabled = Boolean(activePlan) || !payment || !installmentMode;
  document.querySelector("#payment-heading").textContent = payment
    ? payment.property.name
    : "Choisir une propriété";
  document.querySelector("#total-price").textContent = payment ? money(payment.property.price) : money(0);
  document.querySelector("#amount-paid").textContent = payment ? money(payment.paid) : money(0);
  document.querySelector("#amount-remaining").textContent = payment ? money(payment.remaining) : money(0);
  document.querySelector("#amount-due").textContent = payment ? money(payment.due) : money(0);
  document.querySelector("#confirm-payment").disabled = !payment || payment.due > payment.player.balance;
  const note = document.querySelector("#payment-note");
  if (!payment) {
    note.textContent = game
      ? "Sélectionnez un titre libre ou un échéancier à poursuivre."
      : "Créez d'abord une partie dans CITADELLE Banque.";
  } else if (activePlan) {
    note.textContent = `Échéance ${activePlan.payments.length + 1} sur ${activePlan.schedule.length}. La propriété est réservée à ${payment.player.name}.`;
  } else if (installmentMode) {
    note.textContent = `Échéancier sans frais : ${payment.schedule.length} paiements. Le titre sera attribué au dernier règlement.`;
  } else {
    note.textContent = "Le paiement comptant attribue immédiatement le titre au joueur sélectionné.";
  }
}

function renderInstallments() {
  const list = document.querySelector("#installment-list");
  list.replaceChildren();
  const player = selectedPlayer();
  const plans = game ? Object.values(game.installments).filter((plan) => plan.playerId === player?.id) : [];
  plans.forEach((plan) => {
    const row = document.createElement("li");
    row.className = "standalone-row";
    const details = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = plan.propertyName;
    const nextAmount = plan.schedule[plan.payments.length] || 0;
    const summary = document.createElement("p");
    summary.textContent = `${money(plan.payments.reduce((sum, payment) => sum + payment.amount, 0))} réglés sur ${money(plan.total)} · prochaine échéance ${money(nextAmount)}`;
    details.append(title, summary);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quiet-button";
    button.dataset.continuePlan = plan.propertyId;
    button.textContent = "Continuer";
    row.append(details, button);
    list.append(row);
  });
  document.querySelector("#empty-installments").hidden = plans.length > 0;
}

function renderPayments() {
  const list = document.querySelector("#payment-history");
  list.replaceChildren();
  const payments = game
    ? [...game.history]
        .reverse()
        .filter((transaction) => transaction.metadata?.paymentSource === "citadelle-pay")
        .slice(0, 10)
    : [];
  payments.forEach((transaction) => {
    const row = document.createElement("li");
    row.className = "standalone-row";
    const details = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = transaction.description || "Paiement de propriété";
    const date = document.createElement("p");
    date.textContent = `${playerById(transaction.from)?.name || "Joueur"} · ${new Date(transaction.timestamp || Date.now()).toLocaleString("fr-FR")}`;
    details.append(title, date);
    const amount = document.createElement("span");
    amount.className = "balance";
    amount.textContent = money(transaction.amount);
    row.append(details, amount);
    list.append(row);
  });
  document.querySelector("#empty-payments").hidden = payments.length > 0;
}

function render() {
  noGameScreen.hidden = Boolean(game);
  paymentScreen.hidden = !game;
  if (!game) return;
  renderPlayers();
  renderProperties();
  configurePaymentMode();
  renderSummary();
  renderInstallments();
  renderPayments();
}

function payForProperty(event) {
  event.preventDefault();
  const payment = currentPayment();
  if (!payment) {
    showMessage("Choisissez un compte joueur et une propriété disponible.");
    return;
  }
  if (payment.due > payment.player.balance) {
    showMessage(`${payment.player.name} n'a pas assez de fonds pour cette échéance.`);
    return;
  }

  const date = new Date().toISOString();
  if (!payment.plan && payment.mode === "full") {
    try {
      transact(
        game,
        payment.player.id,
        BANK_ID,
        payment.property.price,
        `CITADELLE Pay · ${payment.property.name}`,
        { action: "property-purchase", propertyId: payment.property.id, paymentSource: "citadelle-pay" },
        (updatedGame) => {
          updatedGame.owners[payment.property.id] = payment.player.id;
        }
      );
      showMessage(`Paiement confirmé. ${payment.property.name} appartient à ${payment.player.name}.`, true);
      render();
    } catch (error) {
      showMessage(error.message);
    }
    return;
  }

  const previousPlan = payment.plan ? clone(payment.plan) : null;
  const previousOwner = game.owners[payment.property.id] || null;
  const nextPlan = payment.plan
    ? clone(payment.plan)
    : {
        id: crypto.randomUUID(),
        propertyId: payment.property.id,
        propertyName: payment.property.name,
        playerId: payment.player.id,
        total: payment.property.price,
        schedule: payment.schedule,
        payments: [],
        createdAt: date,
      };
  const installmentNumber = nextPlan.payments.length + 1;
  nextPlan.payments.push({ amount: payment.due, paidAt: date });
  nextPlan.updatedAt = date;
  const completed = nextPlan.payments.length === nextPlan.schedule.length;
  try {
    transact(
      game,
      payment.player.id,
      BANK_ID,
      payment.due,
      `CITADELLE Pay · ${payment.property.name} · échéance ${installmentNumber}/${nextPlan.schedule.length}`,
      {
        action: "property-installment",
        propertyId: payment.property.id,
        paymentSource: "citadelle-pay",
        previousPlan,
        previousOwner,
      },
      (updatedGame) => {
        if (completed) {
          delete updatedGame.installments[payment.property.id];
          updatedGame.owners[payment.property.id] = payment.player.id;
        } else {
          updatedGame.installments[payment.property.id] = nextPlan;
        }
      }
    );
    showMessage(
      completed
        ? `Dernière échéance réglée. ${payment.property.name} appartient maintenant à ${payment.player.name}.`
        : `Échéance ${installmentNumber} réglée. ${money(nextPlan.total - nextPlan.payments.reduce((sum, part) => sum + part.amount, 0))} restent à payer.`,
      true
    );
    render();
  } catch (error) {
    showMessage(error.message);
  }
}

try {
  game = loadGame();
} catch (error) {
  showMessage(`Impossible de charger la partie : ${error.message}`);
}

render();
document.querySelector("#payer").addEventListener("change", () => {
  renderProperties();
  configurePaymentMode();
  renderSummary();
  renderInstallments();
});
document.querySelector("#property").addEventListener("change", () => {
  const hasPlan = Boolean(game?.installments[propertySelect.value]);
  modeSelect.value = hasPlan ? "installments" : "full";
  configurePaymentMode();
  renderSummary();
});
document.querySelector("#payment-mode").addEventListener("change", renderSummary);
document.querySelector("#installment-count").addEventListener("change", renderSummary);
document.querySelector("#payment-form").addEventListener("submit", payForProperty);
document.querySelector("#installment-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-continue-plan]");
  if (!button) return;
  propertySelect.value = button.dataset.continuePlan;
  propertySelect.dispatchEvent(new Event("change"));
  document.querySelector("#payment-form").scrollIntoView({ behavior: "smooth", block: "center" });
});
