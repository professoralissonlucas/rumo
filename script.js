const STORAGE_KEY = "rumo-progress-v1";
const SUBJECTS = [
  "Português", "Matemática", "História", "Geografia", "Filosofia", "Sociologia",
  "Biologia", "Física", "Química", "Literatura", "Inglês"
];
const LETTERS = ["A", "B", "C", "D"];
const EXAMS = ["ENEM", "UEL", "UEM", "UENP"];
const EMPTY_PROGRESS = () => ({
  studyAnswers: {},
  simulatorHistory: [],
  studySession: null,
  activeSimulator: null,
  lastVisit: null
});

let questions = [];
let messages = {};
let progress = EMPTY_PROGRESS();
let activeStudy = null;
let activeSimulator = null;
let timerInterval = null;
let toastTimeout = null;
let rngLastMessage = "";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove("visible"), 3300);
}

function randomMessage(type) {
  const options = messages[type] || [];
  if (!options.length) return "";
  const different = options.filter((message) => message !== rngLastMessage);
  const selected = (different.length ? different : options)[Math.floor(Math.random() * (different.length || options.length))];
  rngLastMessage = selected;
  return selected;
}

function saveProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch (error) {
    console.error("Não foi possível salvar o progresso local.", error);
    showToast("Não foi possível salvar seus dados neste navegador.");
    return false;
  }
}

function readProgress() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return EMPTY_PROGRESS();
    const parsed = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Formato de progresso inválido.");
    }
    return {
      ...EMPTY_PROGRESS(),
      ...parsed,
      studyAnswers: parsed.studyAnswers && typeof parsed.studyAnswers === "object" ? parsed.studyAnswers : {},
      simulatorHistory: Array.isArray(parsed.simulatorHistory) ? parsed.simulatorHistory : []
    };
  } catch (error) {
    console.error("Não foi possível recuperar o progresso salvo.", error);
    showToast("Não foi possível ler o progresso salvo. Esta sessão será iniciada sem o histórico anterior.");
    return EMPTY_PROGRESS();
  }
}

function switchView(name) {
  const view = $(`#view-${name}`);
  if (!view) return;
  $$(".view").forEach((section) => section.classList.toggle("active", section === view));
  $$(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.view === name));
  if (name === "performance") renderPerformance();
  if (name === "home") renderHome();
  if (name === "study") renderStudy();
  if (name === "simulator") renderSimulator();
  if (name === "bank") renderBank();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function matchingQuestions(exam = "all", subject = "all", topic = "all", level = "all", year = "all") {
  return questions.filter((question) =>
    (exam === "all" || question.exam === exam) &&
    (subject === "all" || question.subject === subject) &&
    (topic === "all" || question.topic === topic) &&
    (level === "all" || question.difficulty === level) &&
    (year === "all" || (year === "demo" && question.year === null) || question.year === Number(year))
  );
}

function populateSubjectSelect(select) {
  SUBJECTS.forEach((subject) => {
    const option = document.createElement("option");
    option.value = subject;
    option.textContent = subject;
    select.append(option);
  });
}

function setupFilters() {
  populateSubjectSelect($("#study-subject"));
  populateSubjectSelect($("#bank-subject"));
  $("#bank-subject").addEventListener("change", updateTopicFilter);
  $("#bank-exam").addEventListener("change", updateTopicFilter);
  $("#bank-level").addEventListener("change", renderBank);
  $("#bank-year").addEventListener("change", renderBank);
  $("#bank-topic").addEventListener("change", renderBank);
  $("#study-exam").addEventListener("change", () => {
    if (!activeStudy || !progress.studySession) return;
    renderStudy();
  });
  $("#study-subject").addEventListener("change", () => {
    if (!activeStudy || !progress.studySession) return;
    renderStudy();
  });

  const subjectFields = $("#sim-subjects");
  SUBJECTS.forEach((subject) => {
    const label = document.createElement("label");
    label.className = "check-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = subject;
    checkbox.checked = true;
    label.append(checkbox, document.createTextNode(subject));
    subjectFields.append(label);
  });
  updateTopicFilter();
}

function updateTopicFilter() {
  const selectedSubject = $("#bank-subject").value;
  const topicSelect = $("#bank-topic");
  const currentTopic = topicSelect.value;
  const topics = [...new Set(matchingQuestions($("#bank-exam").value, selectedSubject).map((question) => question.topic))].sort();
  topicSelect.replaceChildren(new Option("Todos os conteúdos", "all"));
  topics.forEach((topic) => topicSelect.append(new Option(topic, topic)));
  if (topics.includes(currentTopic)) topicSelect.value = currentTopic;
  renderBank();
}

function renderHome() {
  const uniqueAnswered = Object.keys(progress.studyAnswers).length;
  const simAnswered = progress.simulatorHistory.reduce((total, item) => total + item.total, 0);
  const total = uniqueAnswered + simAnswered;
  const correct = Object.values(progress.studyAnswers).filter((entry) => entry.correct).length +
    progress.simulatorHistory.reduce((sum, item) => sum + item.correct, 0);
  $("#home-answered").textContent = total;
  $("#home-accuracy").textContent = total ? `${Math.round((correct / total) * 100)}%` : "—";
}

function questionTags(question) {
  return `<span class="tag">${escapeHTML(question.subject)}</span>
    <span class="tag soft">${escapeHTML(question.topic)}</span>
    <span class="tag">${escapeHTML(question.exam === "Demonstrativa" ? "Demonstrativa" : question.exam)}</span>
    <span class="tag soft">${escapeHTML(question.difficulty)}</span>`;
}

function renderQuestion(question, selected, submitted, mode, index, total) {
  const answer = Number.isInteger(selected) ? selected : null;
  const choices = question.options.map((option, optionIndex) => {
    const isCorrect = submitted && optionIndex === question.answer;
    const isWrong = submitted && answer === optionIndex && answer !== question.answer;
    const classes = ["answer-option"];
    if (answer === optionIndex) classes.push("selected");
    if (isCorrect) classes.push("correct-answer");
    if (isWrong) classes.push("wrong-answer");
    return `<button type="button" class="${classes.join(" ")}" data-action="choose-answer" data-answer="${optionIndex}" aria-pressed="${answer === optionIndex}" ${submitted ? "disabled" : ""}>
      <span class="option-letter">${LETTERS[optionIndex] || optionIndex + 1}</span><span>${escapeHTML(option)}</span>
    </button>`;
  }).join("");

  const feedback = submitted
    ? `<div class="feedback ${answer === question.answer ? "" : "incorrect"}" role="status" aria-live="polite">
        <strong>${answer === question.answer ? "Resposta correta!" : `Resposta correta: ${LETTERS[question.answer]}. ${escapeHTML(question.options[question.answer])}`}</strong>
        <p>${escapeHTML(question.explanation)}</p>
        ${mode === "study" ? `<p class="encouragement">${escapeHTML(progress.studySession?.lastEncouragement || "")}</p>` : ""}
      </div>`
    : "";
  const actions = mode === "study"
    ? `<div class="question-actions">
        <button type="button" class="button secondary-button" data-action="exit-study">Guardar e sair</button>
        ${submitted
          ? `<button type="button" class="button button-primary" data-action="next-study">${index + 1 >= total ? "Concluir sessão" : "Próxima questão"} <span>→</span></button>`
          : `<button type="button" class="button button-primary" data-action="submit-study">Conferir resposta <span>→</span></button>`}
      </div>`
    : `<div class="question-actions">
        <span class="question-count">Sua resposta fica registrada automaticamente.</span>
        <button type="button" class="button secondary-button" data-action="toggle-mark" aria-pressed="${activeSimulator.marked.includes(question.id)}">${activeSimulator.marked.includes(question.id) ? "★ Marcada" : "☆ Marcar para revisar"}</button>
      </div>`;
  return `<article class="study-card">
    <div class="question-meta">${questionTags(question)}<span class="question-count">${index + 1} de ${total}</span></div>
    <h2 class="question-text">${escapeHTML(question.statement)}</h2>
    <div class="answer-list">${choices}</div>
    ${feedback}
    ${actions}
  </article>`;
}

function getStudyFilter() {
  return {
    exam: $("#study-exam").value,
    subject: $("#study-subject").value
  };
}

function studySessionMatchesFilters(session, filters) {
  if (!session || !Array.isArray(session.ids)) return false;
  const candidates = matchingQuestions(filters.exam, filters.subject);
  const candidateIds = new Set(candidates.map((question) => question.id));
  return session.ids.length > 0 && session.ids.every((id) => candidateIds.has(id));
}

function renderStudy() {
  const area = $("#study-area");
  const filters = getStudyFilter();
  const session = progress.studySession;
  if (!activeStudy && session && studySessionMatchesFilters(session, filters)) activeStudy = session;
  if (activeStudy && !studySessionMatchesFilters(activeStudy, filters)) {
    activeStudy = null;
  }
  if (!activeStudy) {
    const filtered = matchingQuestions(filters.exam, filters.subject);
    area.innerHTML = filtered.length
      ? `<div class="empty-state"><strong>Quando quiser, começamos.</strong><p>Esta sessão não tem cronômetro. Escolha “Começar sessão” para ver uma questão por vez. Seu progresso anterior continua salvo.</p></div>`
      : `<div class="empty-state"><strong>Ainda não há questões para estes filtros.</strong><p>Por enquanto, o acervo é demonstrativo e não está vinculado a vestibulares específicos. Selecione “Todos” ou “Questões demonstrativas” para praticar.</p></div>`;
    return;
  }
  if (activeStudy.index >= activeStudy.ids.length) {
    area.innerHTML = `<div class="study-toolbar"><span>Sessão concluída · ${activeStudy.ids.length} questões</span><button type="button" data-action="exit-study">Guardar e sair</button></div>
      <div class="empty-state"><strong>Você completou esta sessão.</strong><p>${escapeHTML(randomMessage("streak"))}</p><p><button class="button button-primary" type="button" data-action="restart-study">Recomeçar sessão</button></p></div>`;
    return;
  }
  const question = questions.find((item) => item.id === activeStudy.ids[activeStudy.index]);
  if (!question) {
    activeStudy = null;
    progress.studySession = null;
    saveProgress();
    renderStudy();
    return;
  }
  area.innerHTML = `<div class="study-toolbar"><span>Sessão salva neste dispositivo · questão ${activeStudy.index + 1} de ${activeStudy.ids.length}</span><button type="button" data-action="exit-study">Guardar e sair</button></div>
    ${renderQuestion(question, activeStudy.selected, activeStudy.submitted, "study", activeStudy.index, activeStudy.ids.length)}`;
}

function startStudy() {
  const { exam, subject } = getStudyFilter();
  const eligible = matchingQuestions(exam, subject);
  if (!eligible.length) {
    activeStudy = null;
    renderStudy();
    showToast("Ainda não há questões demonstrativas para esses filtros.");
    return;
  }
  activeStudy = {
    ids: eligible.map((question) => question.id),
    index: 0,
    selected: null,
    submitted: false,
    lastEncouragement: ""
  };
  progress.studySession = activeStudy;
  saveProgress();
  renderStudy();
}

function recordStudyAnswer(question, answer) {
  const correct = answer === question.answer;
  const attempt = {
    questionId: question.id,
    subject: question.subject,
    answer,
    correct,
    answeredAt: new Date().toISOString()
  };
  progress.studyAnswers[question.id] = attempt;
  const streakCount = Object.keys(progress.studyAnswers).length;
  activeStudy.lastEncouragement = randomMessage(correct ? (streakCount % 3 === 0 ? "streak" : "correct") : "incorrect");
  activeStudy.selected = answer;
  activeStudy.submitted = true;
  progress.studySession = activeStudy;
  saveProgress();
}

function renderBank() {
  const list = $("#bank-list");
  if (!list) return;
  const results = matchingQuestions($("#bank-exam").value, $("#bank-subject").value, $("#bank-topic").value, $("#bank-level").value, $("#bank-year").value);
  $("#bank-count").textContent = `${results.length} ${results.length === 1 ? "questão" : "questões"}`;
  if (!results.length) {
    list.innerHTML = `<div class="empty-state bank-empty"><strong>Nenhuma questão encontrada.</strong><p>As questões atuais são exemplos de estudo e não estão associadas a ENEM, UEL, UEM ou UENP. Experimente selecionar “Todos” ou “Questões demonstrativas”.</p></div>`;
    return;
  }
  list.innerHTML = results.map((question) => `<article class="bank-item">
    <div class="bank-item-heading"><h2>${escapeHTML(question.subject)} · ${escapeHTML(question.topic)}</h2>${questionTags(question)}</div>
    <p>${escapeHTML(question.statement)}</p>
    <div class="bank-explanation"><strong>Resolução:</strong> ${escapeHTML(question.explanation)}</div>
  </article>`).join("");
}

function startSimulator() {
  const subjects = $$("#sim-subjects input:checked").map((input) => input.value);
  if (!subjects.length) {
    showToast("Selecione ao menos uma disciplina para começar.");
    return;
  }
  const pool = questions.filter((question) => subjects.includes(question.subject));
  if (!pool.length) {
    showToast("Ainda não há questões disponíveis para essas disciplinas.");
    return;
  }
  const requested = Number($("#sim-count").value);
  const chosen = [...pool].sort(() => Math.random() - 0.5).slice(0, Math.min(requested, pool.length));
  activeSimulator = {
    exam: $("#sim-exam").value,
    ids: chosen.map((question) => question.id),
    answers: {},
    marked: [],
    index: 0,
    startedAt: Date.now()
  };
  progress.activeSimulator = activeSimulator;
  saveProgress();
  $("#sim-setup").hidden = true;
  renderSimulator();
  if (chosen.length < requested) showToast(`Há ${chosen.length} questões demonstrativas disponíveis com essas disciplinas.`);
}

function getElapsedSeconds(run) {
  return Math.max(0, Math.floor((Date.now() - run.startedAt) / 1000));
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function renderSimulator() {
  const area = $("#sim-area");
  const setup = $("#sim-setup");
  if (!activeSimulator) {
    setup.hidden = false;
    area.innerHTML = "";
    const savedRun = progress.activeSimulator;
    $("#sim-resume").hidden = !(savedRun && Array.isArray(savedRun.ids) && savedRun.ids.length);
    if (!$("#sim-resume").hidden) {
      $("#sim-resume").innerHTML = `Você tem um simulado em andamento. <button class="inline-link" type="button" data-action="resume-sim">Continuar de onde parou →</button>`;
    } else {
      $("#sim-resume").innerHTML = "";
    }
    window.clearInterval(timerInterval);
    timerInterval = null;
    return;
  }

  setup.hidden = true;
  $("#sim-resume").hidden = true;
  const question = questions.find((item) => item.id === activeSimulator.ids[activeSimulator.index]);
  if (!question) {
    activeSimulator = null;
    progress.activeSimulator = null;
    saveProgress();
    renderSimulator();
    return;
  }
  const answeredCount = Object.keys(activeSimulator.answers).length;
  area.innerHTML = `<div class="sim-workspace">
    <div class="sim-topline"><span class="tag soft">Treino demonstrativo · ${escapeHTML(activeSimulator.exam)}</span><span class="timer" id="sim-timer" aria-label="Tempo de simulado">${formatTime(getElapsedSeconds(activeSimulator))}</span></div>
    <div class="sim-question-wrap">${renderQuestion(question, activeSimulator.answers[question.id], false, "sim", activeSimulator.index, activeSimulator.ids.length)}
      <aside class="question-nav-card"><h3>Questões</h3><span class="question-count">${answeredCount} de ${activeSimulator.ids.length} respondidas</span>
        <div class="question-numbers">${activeSimulator.ids.map((id, index) => `<button type="button" class="question-number ${activeSimulator.index === index ? "current" : ""} ${Object.hasOwn(activeSimulator.answers, id) ? "answered" : ""} ${activeSimulator.marked.includes(id) ? "flagged" : ""}" data-action="sim-goto" data-index="${index}" aria-label="Ir para questão ${index + 1}" aria-current="${activeSimulator.index === index ? "step" : "false"}">${index + 1}</button>`).join("")}</div>
        <div class="sim-nav-actions"><button type="button" class="button secondary-button" data-action="sim-prev" ${activeSimulator.index === 0 ? "disabled" : ""}>← Anterior</button><button type="button" class="button secondary-button" data-action="sim-next" ${activeSimulator.index >= activeSimulator.ids.length - 1 ? "disabled" : ""}>Próxima →</button><button type="button" class="button button-primary" data-action="finish-sim">Revisar e finalizar</button><button type="button" class="button secondary-button" data-action="pause-sim">Sair e continuar depois</button></div>
      </aside>
    </div>
  </div>`;

  if (!timerInterval) {
    timerInterval = window.setInterval(() => {
      const timer = $("#sim-timer");
      if (timer && activeSimulator) timer.textContent = formatTime(getElapsedSeconds(activeSimulator));
    }, 1000);
  }
}

function openConfirm(title, copy, confirmLabel = "Confirmar") {
  const dialog = $("#confirm-dialog");
  if (typeof dialog.showModal !== "function") {
    return Promise.resolve(window.confirm(`${title}\n\n${copy}`));
  }
  $("#dialog-title").textContent = title;
  $("#dialog-copy").textContent = copy;
  $("#dialog-confirm").textContent = confirmLabel;
  dialog.returnValue = "cancel";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
  });
}

async function finishSimulator() {
  if (!activeSimulator) return;
  const unanswered = activeSimulator.ids.length - Object.keys(activeSimulator.answers).length;
  const copy = unanswered
    ? `Você ainda não respondeu ${unanswered} ${unanswered === 1 ? "questão" : "questões"}. Deseja encerrar mesmo assim?`
    : "Depois de encerrar, você verá seus resultados e as resoluções. Tudo bem finalizar?";
  if (!await openConfirm("Finalizar simulado?", copy, "Finalizar")) return;
  completeSimulator();
}

function completeSimulator() {
  if (!activeSimulator) return;
  window.clearInterval(timerInterval);
  timerInterval = null;
  const results = activeSimulator.ids.map((id) => {
    const question = questions.find((item) => item.id === id);
    const selected = activeSimulator.answers[id];
    return { questionId: id, subject: question.subject, answer: Number.isInteger(selected) ? selected : null, correct: selected === question.answer };
  });
  const correct = results.filter((result) => result.correct).length;
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    exam: activeSimulator.exam,
    total: results.length,
    correct,
    incorrect: results.length - correct,
    seconds: getElapsedSeconds(activeSimulator),
    completedAt: new Date().toISOString(),
    answers: results
  };
  progress.simulatorHistory.push(entry);
  progress.activeSimulator = null;
  activeSimulator = null;
  saveProgress();
  renderSimulatorResult(entry);
  renderPerformance();
}

function renderSimulatorResult(entry) {
  $("#sim-setup").hidden = true;
  const bySubject = {};
  entry.answers.forEach((answer) => {
    if (!bySubject[answer.subject]) bySubject[answer.subject] = { total: 0, correct: 0 };
    bySubject[answer.subject].total += 1;
    if (answer.correct) bySubject[answer.subject].correct += 1;
  });
  const missed = entry.answers.filter((answer) => !answer.correct);
  const encouragement = randomMessage("finished");
  $("#sim-area").innerHTML = `<div class="sim-result">
    <div class="result-banner"><p class="eyebrow">SIMULADO CONCLUÍDO · ${escapeHTML(entry.exam)} · DEMONSTRATIVO</p><h2>Você chegou até aqui. Isso importa.</h2><p>${escapeHTML(encouragement)}</p></div>
    <div class="result-stats">
      <div class="result-stat"><span>ACERTOS</span><strong>${entry.correct}</strong></div>
      <div class="result-stat"><span>ERROS</span><strong>${entry.incorrect}</strong></div>
      <div class="result-stat"><span>APROVEITAMENTO</span><strong>${Math.round((entry.correct / entry.total) * 100)}%</strong></div>
      <div class="result-stat"><span>TEMPO UTILIZADO</span><strong>${formatTime(entry.seconds)}</strong></div>
    </div>
    <section class="result-detail"><h3>Desempenho por disciplina</h3>${Object.entries(bySubject).map(([subject, score]) => {
      const percentage = Math.round((score.correct / score.total) * 100);
      return `<div class="subject-result"><span>${escapeHTML(subject)}</span><span class="subject-result-bar"><i style="width:${percentage}%"></i></span><strong>${score.correct}/${score.total} · ${percentage}%</strong></div>`;
    }).join("")}</section>
    <section class="wrong-list"><h3>Questões para revisar (${missed.length})</h3>${missed.length
      ? missed.map((answer) => {
        const question = questions.find((item) => item.id === answer.questionId);
        const selected = answer.answer === null ? "Não respondida" : `${LETTERS[answer.answer]}. ${question.options[answer.answer]}`;
        return `<div class="wrong-item"><strong>${escapeHTML(question.subject)} · ${escapeHTML(question.topic)}</strong><p>${escapeHTML(question.statement)}</p><p>Sua resposta: ${escapeHTML(selected)} · Correta: ${LETTERS[question.answer]}. ${escapeHTML(question.options[question.answer])}</p><p><strong>Resolução:</strong> ${escapeHTML(question.explanation)}</p></div>`;
      }).join("")
      : `<p class="history-empty">Nenhuma questão para revisar. Parabéns pelo cuidado com cada resposta.</p>`}
    </section>
    <button class="button button-primary" type="button" data-action="new-sim">Preparar outro simulado <span>→</span></button>
  </div>`;
}

function renderPerformance() {
  const attempts = [
    ...Object.values(progress.studyAnswers),
    ...progress.simulatorHistory.flatMap((simulation) => simulation.answers)
  ];
  const correct = attempts.filter((attempt) => attempt.correct).length;
  $("#stat-answered").textContent = attempts.length;
  $("#stat-correct").textContent = correct;
  $("#stat-incorrect").textContent = attempts.length - correct;
  $("#stat-accuracy").textContent = attempts.length ? `${Math.round((correct / attempts.length) * 100)}%` : "—";
  $("#stat-sims").textContent = progress.simulatorHistory.length;

  const bySubject = {};
  attempts.forEach((attempt) => {
    if (!bySubject[attempt.subject]) bySubject[attempt.subject] = { total: 0, correct: 0 };
    bySubject[attempt.subject].total += 1;
    if (attempt.correct) bySubject[attempt.subject].correct += 1;
  });
  const chart = $("#subject-chart");
  const subjectRows = SUBJECTS.filter((subject) => bySubject[subject]);
  chart.innerHTML = subjectRows.length
    ? subjectRows.map((subject) => {
      const result = bySubject[subject];
      const percentage = Math.round((result.correct / result.total) * 100);
      return `<div class="chart-row"><span>${escapeHTML(subject)}</span><span class="chart-track"><i style="width:${percentage}%"></i></span><strong>${percentage}%</strong></div>`;
    }).join("")
    : `<p class="history-empty">Seu gráfico vai ganhar forma conforme você praticar.</p>`;

  const ranked = subjectRows.map((subject) => ({
    subject,
    percentage: bySubject[subject].correct / bySubject[subject].total
  })).sort((a, b) => a.percentage - b.percentage);
  if (ranked.length) {
    const focus = ranked[0];
    $("#recommendation-title").textContent = `Um convite para ${focus.subject}`;
    $("#recommendation-copy").textContent = `Seu aproveitamento nessa área está em ${Math.round(focus.percentage * 100)}%. Se fizer sentido para você, vale explorar mais algumas questões de ${focus.subject}.`;
    const link = $(".recommendation-card [data-action]");
    link.dataset.subject = focus.subject;
    link.textContent = "Explorar questões →";
    link.setAttribute("aria-label", `Explorar questões de ${focus.subject}`);
  } else {
    $("#recommendation-title").textContent = "Seu espaço de aprendizado";
    $("#recommendation-copy").textContent = "Responda algumas questões para receber uma sugestão de estudo baseada na sua prática.";
    const link = $(".recommendation-card [data-action]");
    delete link.dataset.subject;
    link.removeAttribute("aria-label");
    link.innerHTML = "Explorar questões <span>→</span>";
  }

  const history = $("#sim-history");
  history.innerHTML = progress.simulatorHistory.length
    ? [...progress.simulatorHistory].reverse().map((item) => `<div class="history-row"><strong>${escapeHTML(item.exam)} · demonstrativo</strong><span>${item.correct}/${item.total} acertos · ${Math.round((item.correct / item.total) * 100)}%</span><span>${new Date(item.completedAt).toLocaleDateString("pt-BR")} · ${formatTime(item.seconds)}</span></div>`).join("")
    : `<p class="history-empty">Seus simulados concluídos aparecerão aqui. Sem pressa para começar.</p>`;

  const latestAttempts = new Map();
  Object.values(progress.studyAnswers).forEach((attempt) => {
    latestAttempts.set(attempt.questionId, { ...attempt, timestamp: attempt.answeredAt });
  });
  progress.simulatorHistory.forEach((simulation) => {
    simulation.answers.forEach((attempt) => {
      const current = latestAttempts.get(attempt.questionId);
      if (!current || new Date(simulation.completedAt) >= new Date(current.timestamp)) {
        latestAttempts.set(attempt.questionId, { ...attempt, timestamp: simulation.completedAt });
      }
    });
  });
  const toReview = [...latestAttempts.values()].filter((attempt) => !attempt.correct);
  $("#review-list").innerHTML = toReview.length
    ? toReview.map((attempt) => {
      const question = questions.find((item) => item.id === attempt.questionId);
      if (!question) return "";
      const selectedText = Number.isInteger(attempt.answer) ? `${LETTERS[attempt.answer]}. ${question.options[attempt.answer]}` : "Não respondida";
      return `<div class="wrong-item"><strong>${escapeHTML(question.subject)} · ${escapeHTML(question.topic)}</strong><p>${escapeHTML(question.statement)}</p><p>Sua resposta: ${escapeHTML(selectedText)} · Correta: ${LETTERS[question.answer]}. ${escapeHTML(question.options[question.answer])}</p><p><strong>Resolução:</strong> ${escapeHTML(question.explanation)}</p></div>`;
    }).join("")
    : `<p class="history-empty">Ainda não há questões para rever. Quando houver, você encontrará aqui explicações para seguir aprendendo.</p>`;
}

function renderStudyAnswerSelection(button) {
  if (!activeStudy || activeStudy.submitted) return;
  activeStudy.selected = Number(button.dataset.answer);
  progress.studySession = activeStudy;
  saveProgress();
  renderStudy();
}

function renderSimAnswerSelection(button) {
  if (!activeSimulator) return;
  const id = activeSimulator.ids[activeSimulator.index];
  activeSimulator.answers[id] = Number(button.dataset.answer);
  progress.activeSimulator = activeSimulator;
  saveProgress();
  renderSimulator();
}

async function resetProgress() {
  if (!await openConfirm("Reiniciar seu progresso?", "Seu histórico de questões e simulados salvos neste navegador será apagado. Esta ação não pode ser desfeita.", "Apagar progresso")) return;
  window.clearInterval(timerInterval);
  timerInterval = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.error("Não foi possível apagar os dados locais.", error);
    showToast("Não foi possível apagar os dados deste navegador.");
    return;
  }
  progress = EMPTY_PROGRESS();
  activeStudy = null;
  activeSimulator = null;
  renderHome();
  renderPerformance();
  renderStudy();
  renderSimulator();
  showToast("Seu progresso foi reiniciado neste dispositivo.");
}

document.addEventListener("click", async (event) => {
  const viewButton = event.target.closest("[data-view]");
  if (viewButton) {
    switchView(viewButton.dataset.view);
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button) return;
  switch (button.dataset.action) {
    case "start-study":
      startStudy();
      break;
    case "choose-answer":
      if (button.closest("#study-area") && activeStudy) renderStudyAnswerSelection(button);
      else if (button.closest("#sim-area") && activeSimulator) renderSimAnswerSelection(button);
      break;
    case "submit-study": {
      if (!activeStudy || !Number.isInteger(activeStudy.selected)) {
        showToast("Escolha uma alternativa antes de conferir.");
        break;
      }
      const question = questions.find((item) => item.id === activeStudy.ids[activeStudy.index]);
      recordStudyAnswer(question, activeStudy.selected);
      renderStudy();
      renderHome();
      break;
    }
    case "next-study":
      if (!activeStudy) break;
      activeStudy.index += 1;
      activeStudy.selected = null;
      activeStudy.submitted = false;
      progress.studySession = activeStudy;
      saveProgress();
      renderStudy();
      break;
    case "restart-study":
      if (activeStudy) {
        activeStudy.index = 0;
        activeStudy.selected = null;
        activeStudy.submitted = false;
        activeStudy.lastEncouragement = "";
        progress.studySession = activeStudy;
        saveProgress();
        renderStudy();
      }
      break;
    case "exit-study":
      if (activeStudy) {
        progress.studySession = activeStudy;
        saveProgress();
        activeStudy = null;
        renderStudy();
        showToast("Sessão salva. Você poderá retomar quando quiser.");
      }
      break;
    case "start-sim":
      startSimulator();
      break;
    case "sim-goto":
      if (activeSimulator) {
        activeSimulator.index = Number(button.dataset.index);
        progress.activeSimulator = activeSimulator;
        saveProgress();
        renderSimulator();
      }
      break;
    case "sim-prev":
    case "sim-next":
      if (activeSimulator) {
        activeSimulator.index += button.dataset.action === "sim-next" ? 1 : -1;
        activeSimulator.index = Math.max(0, Math.min(activeSimulator.index, activeSimulator.ids.length - 1));
        progress.activeSimulator = activeSimulator;
        saveProgress();
        renderSimulator();
      }
      break;
    case "toggle-mark":
      if (activeSimulator) {
        const id = activeSimulator.ids[activeSimulator.index];
        activeSimulator.marked = activeSimulator.marked.includes(id)
          ? activeSimulator.marked.filter((markedId) => markedId !== id)
          : [...activeSimulator.marked, id];
        progress.activeSimulator = activeSimulator;
        saveProgress();
        renderSimulator();
      }
      break;
    case "finish-sim":
      await finishSimulator();
      break;
    case "pause-sim":
      progress.activeSimulator = activeSimulator;
      saveProgress();
      window.clearInterval(timerInterval);
      timerInterval = null;
      activeSimulator = null;
      renderSimulator();
      showToast("Simulado salvo. Você poderá continuar depois.");
      break;
    case "resume-sim":
      activeSimulator = progress.activeSimulator;
      renderSimulator();
      break;
    case "new-sim":
      $("#sim-area").innerHTML = "";
      $("#sim-setup").hidden = false;
      switchView("simulator");
      break;
    case "recommend-study":
      $("#study-exam").value = "all";
      $("#study-subject").value = button.dataset.subject || "all";
      activeStudy = null;
      switchView("study");
      break;
    case "reset":
      await resetProgress();
      break;
  }
});

async function initialize() {
  try {
    const [questionResponse, messageResponse] = await Promise.all([
      fetch("data/questions.json"),
      fetch("data/messages.json")
    ]);
    if (!questionResponse.ok || !messageResponse.ok) {
      throw new Error("Não foi possível carregar os arquivos JSON da plataforma.");
    }
    const [loadedQuestions, loadedMessages] = await Promise.all([questionResponse.json(), messageResponse.json()]);
    if (!Array.isArray(loadedQuestions) || !loadedQuestions.length || !loadedMessages || typeof loadedMessages !== "object") {
      throw new Error("Os arquivos de questões ou mensagens têm formato inválido.");
    }
    questions = loadedQuestions;
    messages = loadedMessages;
    setupFilters();
    progress = readProgress();
    if (progress.studySession && studySessionMatchesFilters(progress.studySession, { exam: "all", subject: "all" })) {
      activeStudy = progress.studySession;
    }
    if (progress.activeSimulator && Array.isArray(progress.activeSimulator.ids) && progress.activeSimulator.ids.length) {
      $("#sim-resume").hidden = false;
      $("#sim-resume").innerHTML = `Você tem um simulado em andamento. <button class="inline-link" type="button" data-action="resume-sim">Continuar de onde parou →</button>`;
    }
    const returning = Boolean(progress.lastVisit);
    progress.lastVisit = new Date().toISOString();
    saveProgress();
    renderHome();
    renderBank();
    renderPerformance();
    if (returning) $("#home-message").textContent = randomMessage("returning");
  } catch (error) {
    console.error("Falha ao iniciar a plataforma.", error);
    const notice = document.createElement("div");
    notice.className = "empty-state";
    notice.innerHTML = `<strong>Não foi possível abrir o material de estudo.</strong><p>${escapeHTML(error.message)} Confira se os arquivos de dados estão disponíveis e recarregue a página.</p>`;
    $("#view-home").append(notice);
  }
}

initialize();
