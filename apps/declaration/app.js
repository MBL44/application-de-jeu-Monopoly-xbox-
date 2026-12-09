import {
  connectGameEvents,
  currentPlayerId,
  getScopedStorageKey,
  isSpectatorGame,
  loadGame,
  restoreLastGame,
} from "../shared/game-state.js";

const CASES_KEY = "citadelle-authority-cases-v1";
const DRAFT_KEY = "citadelle-authority-draft-v1";
const STATUS_IN_REVIEW = "En cours de traitement";
const STATUS_MORE_INFO = "À compléter";
const STATUS_COMPLETE = "Traitement terminé";
const STATUSES = [STATUS_IN_REVIEW, STATUS_MORE_INFO, STATUS_COMPLETE];
const steps = [...document.querySelectorAll(".declaration-step")];
const message = document.querySelector("#message");
let game = null;
let cases = [];
let draft = null;
let savedEvidence = [];
let editingCaseId = null;
let currentStep = 0;

function casesStorageKey() {
  return getScopedStorageKey(CASES_KEY);
}

function draftStorageKey() {
  return getScopedStorageKey(DRAFT_KEY);
}

function showMessage(text, success = false) {
  message.textContent = text;
  message.classList.toggle("success", success);
}

function renderPlayers() {
  const declarantSelect = document.querySelector("#declarant");
  const targetSelect = document.querySelector("#player");
  const selectedDeclarant = declarantSelect.value;
  const selectedTarget = targetSelect.value;
  declarantSelect.replaceChildren(new Option("Choisir un joueur", ""));
  targetSelect.replaceChildren(new Option("Choisir un joueur", ""));
  if (!game) {
    declarantSelect.disabled = true;
    targetSelect.disabled = true;
    return;
  }
  declarantSelect.disabled = false;
  targetSelect.disabled = false;
  const sessionPlayer = game.gameId ? currentPlayerId(game.gameId) : null;
  game.players.forEach((player) => {
    if (!game.gameId || (sessionPlayer && player.id === sessionPlayer))
      declarantSelect.add(new Option(player.name, player.id));
    targetSelect.add(new Option(player.name, player.id));
  });
  declarantSelect.value = game.players.some((player) => player.id === selectedDeclarant)
    ? selectedDeclarant
    : game.players[game.activePlayer]?.id || game.players[0].id;
  targetSelect.value = game.players.some((player) => player.id === selectedTarget)
    ? selectedTarget
    : game.players.find((player) => player.id !== declarantSelect.value)?.id || "";
}

function collectDraft() {
  const selectedFiles = [...document.querySelector("#evidence").files].map((file) => ({
    name: file.name,
    size: file.size,
    type: file.type,
  }));
  if (selectedFiles.length) savedEvidence = selectedFiles;
  return {
    caseId: editingCaseId,
    declarantId: document.querySelector("#declarant").value,
    contactAlias: document.querySelector("#contact-alias").value.trim(),
    market: document.querySelector("#market").value,
    playerId: document.querySelector("#player").value,
    details: document.querySelector("#details").value.trim(),
    evidence: savedEvidence,
    step: currentStep,
    updatedAt: new Date().toISOString(),
  };
}

function renderEvidence() {
  const list = document.querySelector("#evidence-list");
  list.replaceChildren();
  savedEvidence.forEach((file, index) => {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${file.name} · ${Math.ceil(file.size / 1024)} Ko`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "text-button";
    remove.dataset.removeEvidence = String(index);
    remove.textContent = "Retirer";
    item.append(label, remove);
    list.append(item);
  });
}

function renderReview() {
  const data = collectDraft();
  const declarant = game?.players.find((player) => player.id === data.declarantId);
  const target = game?.players.find((player) => player.id === data.playerId);
  const summary = document.querySelector("#review-summary");
  summary.replaceChildren();
  [
    ["Déclarant", declarant?.name || "Non sélectionné"],
    ["Coordonnée de jeu", data.contactAlias || "Non renseignée"],
    ["Marché", data.market || "Non sélectionné"],
    ["Joueur mis en cause", target?.name || "Non sélectionné"],
    ["Faits", data.details || "Non renseignés"],
    ["Pièces", data.evidence.map((file) => file.name).join(", ") || "Aucune"],
  ].forEach(([label, value]) => {
    const term = document.createElement("dt");
    term.textContent = label;
    const description = document.createElement("dd");
    description.textContent = value;
    summary.append(term, description);
  });
}

function showStep(step) {
  currentStep = Math.max(0, Math.min(steps.length - 1, step));
  steps.forEach((section, index) => {
    section.hidden = index !== currentStep;
  });
  document.querySelectorAll("[data-step-indicator]").forEach((item, index) => {
    item.classList.toggle("is-current", index === currentStep);
    if (index === currentStep) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  document.querySelector("#previous-step").hidden = currentStep === 0;
  document.querySelector("#next-step").hidden = currentStep === steps.length - 1;
  document.querySelector("#submit-declaration").hidden = currentStep !== steps.length - 1;
  document.querySelector("#save-draft").hidden = Boolean(editingCaseId);
  document.querySelector("#discard-draft").hidden = !draft && !editingCaseId;
  document.querySelector("#draft-indicator").hidden = !draft && !editingCaseId;
  document.querySelector("#resume-draft").hidden = !draft;
  document.querySelector("#form-heading").textContent = editingCaseId
    ? "Compléter une déclaration"
    : "Déclarer une situation";
  renderEvidence();
  if (currentStep === steps.length - 1) renderReview();
}

function validateCurrentStep() {
  const requiredFields = steps[currentStep].querySelectorAll(
    "input[required], select[required], textarea[required]"
  );
  for (const field of requiredFields) {
    if (!field.checkValidity()) {
      field.reportValidity();
      return false;
    }
  }
  if (
    currentStep === 1 &&
    document.querySelector("#declarant").value === document.querySelector("#player").value
  ) {
    showMessage("Choisissez un joueur différent du déclarant.");
    return false;
  }
  return true;
}

function nextReference() {
  const year = new Date().getFullYear();
  const sequence =
    cases.reduce((max, item) => {
      const match = item.reference?.match(new RegExp(`^DM-${year}-(\\d+)$`));
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;
  return `DM-${year}-${String(sequence).padStart(4, "0")}`;
}

function renderCases() {
  const list = document.querySelector("#cases-list");
  list.replaceChildren();
  cases.forEach((item) => {
    const row = document.createElement("li");
    row.className = "case-card";
    const heading = document.createElement("div");
    heading.className = "case-card-heading";
    const title = document.createElement("strong");
    title.textContent = `${item.market} · ${item.targetPlayerName}`;
    const status = document.createElement("span");
    status.className = "status-chip";
    status.textContent = item.status;
    heading.append(title, status);
    const reference = document.createElement("p");
    reference.className = "case-reference";
    reference.textContent = `${item.reference} · ${item.updatedAt || item.date}`;
    const details = document.createElement("p");
    details.className = "case-details";
    details.textContent = item.details;
    const contact = document.createElement("p");
    contact.className = "case-contact";
    contact.textContent = `Déclarant : ${item.declarantName}${item.contactAlias ? ` · ${item.contactAlias}` : ""}`;
    const actions = document.createElement("div");
    actions.className = "case-actions";
    if (item.status === STATUS_MORE_INFO) {
      const completeButton = document.createElement("button");
      completeButton.type = "button";
      completeButton.className = "quiet-button";
      completeButton.dataset.completeCase = item.id;
      completeButton.textContent = "Compléter le dossier";
      actions.append(completeButton);
    }
    const statusSelect = document.createElement("select");
    statusSelect.className = "case-status-select";
    statusSelect.setAttribute("aria-label", `Statut simulé de ${item.reference}`);
    STATUSES.forEach((value) => statusSelect.add(new Option(value, value)));
    statusSelect.value = item.status;
    statusSelect.dataset.caseStatus = item.id;
    const saveStatus = document.createElement("button");
    saveStatus.type = "button";
    saveStatus.className = "quiet-button";
    saveStatus.dataset.saveStatus = item.id;
    saveStatus.textContent = "Appliquer (simulation)";
    actions.append(statusSelect, saveStatus);

    const history = document.createElement("details");
    history.className = "case-history";
    const historySummary = document.createElement("summary");
    historySummary.textContent = `Historique (${item.history?.length || 0})`;
    const historyList = document.createElement("ol");
    (item.history || []).forEach((entry) => {
      const event = document.createElement("li");
      event.textContent = `${entry.date} · ${entry.status}${entry.note ? ` · ${entry.note}` : ""}`;
      historyList.append(event);
    });
    history.append(historySummary, historyList);
    row.append(heading, reference, details, contact, actions, history);
    list.append(row);
  });
  document.querySelector("#empty-cases").hidden = cases.length > 0;
  const draftCount = draft ? 1 : 0;
  document.querySelector("#case-total").textContent = String(cases.length + draftCount);
  document.querySelector("#case-in-progress").textContent = String(
    cases.filter((item) => item.status === STATUS_IN_REVIEW).length
  );
  document.querySelector("#case-to-complete").textContent = String(
    cases.filter((item) => item.status === STATUS_MORE_INFO).length
  );
  document.querySelector("#case-completed").textContent = String(
    cases.filter((item) => item.status === STATUS_COMPLETE).length
  );
  const attention = cases.filter((item) => item.status === STATUS_MORE_INFO);
  const banner = document.querySelector("#attention-banner");
  banner.hidden = attention.length === 0;
  document.querySelector("#attention-message").textContent = attention.length
    ? `${attention.length} dossier${attention.length > 1 ? "s" : ""} demande${attention.length > 1 ? "nt" : ""} une action : ${attention.map((item) => item.reference).join(", ")}.`
    : "";
}

function saveDraft(showConfirmation = true) {
  try {
    draft = collectDraft();
    localStorage.setItem(draftStorageKey(), JSON.stringify(draft));
    renderCases();
    showStep(currentStep);
    if (showConfirmation) showMessage("Brouillon enregistré sur cet appareil.", true);
    return true;
  } catch (error) {
    showMessage(`Le brouillon n'a pas pu être sauvegardé : ${error.message}`);
    return false;
  }
}

function loadDraft(data) {
  draft = data;
  editingCaseId = data.caseId || null;
  savedEvidence = Array.isArray(data.evidence) ? data.evidence : [];
  document.querySelector("#declarant").value = data.declarantId || "";
  document.querySelector("#contact-alias").value = data.contactAlias || "";
  document.querySelector("#market").value = data.market || "";
  document.querySelector("#player").value = data.playerId || "";
  document.querySelector("#details").value = data.details || "";
  document.querySelector("#evidence").value = "";
  showStep(Number.isInteger(data.step) ? data.step : 0);
}

function saveCases(nextCases) {
  localStorage.setItem(casesStorageKey(), JSON.stringify(nextCases));
  cases = nextCases;
  renderCases();
}

function completeDeclaration(event) {
  event.preventDefault();
  const data = collectDraft();
  const declarant = game?.players.find((player) => player.id === data.declarantId);
  const target = game?.players.find((player) => player.id === data.playerId);
  if (!declarant || !target || !data.market || !data.details) {
    showMessage("Vérifiez les coordonnées, le marché et la description des faits.");
    showStep(0);
    return;
  }
  if (declarant.id === target.id) {
    showMessage("Le déclarant et le joueur mis en cause doivent être différents.");
    showStep(1);
    return;
  }

  const turn = Number.isSafeInteger(game.turnNumber) ? game.turnNumber : 0;
  const duplicate = cases.find(
    (item) => item.playerId === target.id && item.turn === turn && item.id !== editingCaseId
  );
  if (duplicate) {
    showMessage("Vous avez déjà déposé une déclaration contre ce joueur durant ce tour.");
    showStep(1);
    return;
  }

  const date = new Date().toLocaleString("fr-FR");
  const nextCases = [...cases];
  if (editingCaseId) {
    const index = nextCases.findIndex((item) => item.id === editingCaseId);
    if (index === -1) {
      showMessage("Le dossier à compléter est introuvable.");
      return;
    }
    const updated = {
      ...nextCases[index],
      declarantId: declarant.id,
      declarantName: declarant.name,
      contactAlias: data.contactAlias,
      market: data.market,
      playerId: target.id,
      targetPlayerName: target.name,
      details: data.details,
      evidence: data.evidence,
      status: STATUS_IN_REVIEW,
      updatedAt: date,
      history: [
        ...(nextCases[index].history || []),
        { date, status: STATUS_IN_REVIEW, note: "Complément transmis" },
      ],
    };
    nextCases[index] = updated;
  } else {
    const item = {
      id: crypto.randomUUID(),
      reference: nextReference(),
      declarantId: declarant.id,
      declarantName: declarant.name,
      contactAlias: data.contactAlias,
      market: data.market,
      playerId: target.id,
      targetPlayerName: target.name,
      details: data.details,
      evidence: data.evidence,
      status: STATUS_IN_REVIEW,
      turn,
      date,
      updatedAt: date,
      history: [{ date, status: STATUS_IN_REVIEW, note: "Déclaration déposée" }],
    };
    nextCases.unshift(item);
  }

  try {
    localStorage.setItem(casesStorageKey(), JSON.stringify(nextCases));
    localStorage.removeItem(draftStorageKey());
    cases = nextCases;
    draft = null;
    editingCaseId = null;
    savedEvidence = [];
    event.target.reset();
    renderPlayers();
    renderCases();
    showStep(0);
    showMessage("Déclaration enregistrée localement. Le traitement est simulé.", true);
  } catch (error) {
    showMessage(`Le dossier n'a pas pu être enregistré : ${error.message}`);
  }
}

try {
  game = loadGame();
  const savedCases = localStorage.getItem(casesStorageKey());
  cases = savedCases ? JSON.parse(savedCases) : [];
  if (!Array.isArray(cases)) throw new Error("Les dossiers sauvegardés sont invalides.");
  const savedDraft = localStorage.getItem(draftStorageKey());
  draft = savedDraft ? JSON.parse(savedDraft) : null;
  if (draft && (typeof draft !== "object" || Array.isArray(draft)))
    throw new Error("Le brouillon sauvegardé est invalide.");
} catch (error) {
  showMessage(`Impossible de charger les données : ${error.message}`);
  game = null;
  cases = [];
  draft = null;
}
renderPlayers();
renderCases();
if (draft) loadDraft(draft);
else showStep(0);
if (isSpectatorGame(game?.gameId)) {
  document.querySelectorAll("main button, main input, main select, main textarea").forEach((control) => {
    control.disabled = true;
  });
}
if (game?.gameId)
  connectGameEvents(game, (updatedGame) => {
    game = updatedGame;
    renderPlayers();
    renderCases();
    if (isSpectatorGame(game.gameId)) {
      document.querySelectorAll("main button, main input, main select, main textarea").forEach((control) => {
        control.disabled = true;
      });
    }
  }).catch((error) => showMessage(`Connexion à la partie impossible : ${error.message}`));
else if (!game)
  restoreLastGame((updatedGame) => {
    game = updatedGame;
    renderPlayers();
    renderCases();
  }).catch((error) => showMessage(`Reprise de la partie impossible : ${error.message}`));

document.querySelector("#next-step").addEventListener("click", () => {
  if (!validateCurrentStep()) return;
  showStep(currentStep + 1);
  if (!saveDraft(false)) return;
  showMessage("");
});
document.querySelector("#previous-step").addEventListener("click", () => {
  showStep(currentStep - 1);
  if (!saveDraft(false)) return;
  showMessage("");
});
document.querySelector("#save-draft").addEventListener("click", () => saveDraft());
document.querySelector("#discard-draft").addEventListener("click", () => {
  if (!window.confirm("Supprimer le brouillon enregistré sur cet appareil ?")) return;
  try {
    localStorage.removeItem(draftStorageKey());
    draft = null;
    editingCaseId = null;
    savedEvidence = [];
    document.querySelector("#declaration-form").reset();
    document.querySelector("#evidence").value = "";
    renderPlayers();
    showStep(0);
    renderCases();
    showMessage("Brouillon supprimé.", true);
  } catch (error) {
    showMessage(`Le brouillon n'a pas pu être supprimé : ${error.message}`);
  }
});
document.querySelector("#resume-draft").addEventListener("click", () => {
  if (!draft) return;
  loadDraft(draft);
  showMessage("Brouillon repris.", true);
});
document.querySelector("#evidence").addEventListener("change", (event) => {
  const files = [...event.target.files];
  if (savedEvidence.length + files.length > 5 || files.some((file) => file.size > 5 * 1024 * 1024)) {
    event.target.value = "";
    showMessage("Choisissez au maximum 5 fichiers de 5 Mo chacun.");
    return;
  }
  savedEvidence.push(...files.map((file) => ({ name: file.name, size: file.size, type: file.type })));
  event.target.value = "";
  renderEvidence();
});
document.querySelector("#evidence-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-evidence]");
  if (!button) return;
  savedEvidence.splice(Number(button.dataset.removeEvidence), 1);
  renderEvidence();
});
document.querySelector("#declaration-form").addEventListener("submit", completeDeclaration);
document.querySelector("#cases-list").addEventListener("click", (event) => {
  const completeButton = event.target.closest("[data-complete-case]");
  const saveButton = event.target.closest("[data-save-status]");
  if (completeButton) {
    const item = cases.find((candidate) => candidate.id === completeButton.dataset.completeCase);
    if (!item) return;
    loadDraft({
      caseId: item.id,
      declarantId: item.declarantId,
      contactAlias: item.contactAlias,
      market: item.market,
      playerId: item.playerId,
      details: item.details,
      evidence: item.evidence,
      step: 2,
    });
    showMessage(`Dossier ${item.reference} ouvert pour complément.`);
    document.querySelector("#declaration-form").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (!saveButton) return;
  const nextCases = cases.map((item) => {
    if (item.id !== saveButton.dataset.saveStatus) return item;
    const newStatus = document.querySelector(`[data-case-status="${item.id}"]`).value;
    if (newStatus === item.status) return item;
    const date = new Date().toLocaleString("fr-FR");
    return {
      ...item,
      status: newStatus,
      updatedAt: date,
      history: [...(item.history || []), { date, status: newStatus, note: "Mise à jour de simulation" }],
    };
  });
  try {
    saveCases(nextCases);
    showMessage("Statut de démonstration mis à jour.", true);
  } catch (error) {
    showMessage(`Le statut n'a pas pu être sauvegardé : ${error.message}`);
  }
});
