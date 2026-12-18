(() => {
  "use strict";

  const CONFIG = window.PREDICTX_CONFIG;
  if (!CONFIG) {
    throw new Error("PREDICTX_CONFIG is missing. Ensure js/config.js loads before js/app.js.");
  }

  const PAGES = ["Home", "Dashboard", "Machines", "Predict", "Analytics", "History", "About"];
  const PROTECTED_PAGES = new Set(["Dashboard", "Machines", "Predict", "Analytics", "History"]);

  const MACHINE_CATEGORIES = [
    "CNC Milling Machine",
    "Electric Motor",
    "Hydraulic Press",
    "Industrial Pump",
    "Conveyor Drive",
    "Air Compressor",
    "Lathe / Turning Center",
    "Other",
  ];

  const state = {
    page: "Home",
    session: loadStorage(CONFIG.STORAGE_KEYS.SESSION, null),
    machines: normalizeMachines(loadStorage(CONFIG.STORAGE_KEYS.MACHINES, [])),
    predictions: normalizePredictions(loadStorage(CONFIG.STORAGE_KEYS.PREDICTIONS, [])),
    apiStatus: { state: "checking", message: "Checking FastAPI backend..." },
    menuOpen: false,
    authMode: "login",
    selectedMachineId: "",
    predictTab: "manual",
    isPredicting: false,
    predictionError: "",
    latestResult: null,
    machineNotice: null,
    csvUpload: {
      inProgress: false,
      cancelled: false,
      fileName: "",
      total: 0,
      processed: 0,
      succeeded: 0,
      failed: 0,
      errors: [],
      results: [],
      headerError: "",
      controller: null,
    },
    historyFilter: {
      search: "",
      machineId: "all",
      outcome: "all",
      ai4iType: "all",
      sort: "date_desc",
    },
    modal: null,
  };

  if (state.machines.length > 0) {
    state.selectedMachineId = state.machines[0].id;
  }

  const dom = {
    app: document.getElementById("app"),
    nav: document.getElementById("primary-nav"),
    headerActions: document.getElementById("header-actions"),
    menuToggle: document.getElementById("menu-toggle"),
    brandHome: document.getElementById("brand-home"),
    apiStatusBtn: document.getElementById("api-status-btn"),
    apiStatusText: document.getElementById("api-status-text"),
    modalRoot: document.getElementById("modal-root"),
  };

  /* -------------------- Storage & Normalization -------------------- */

  function loadStorage(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function saveStorage(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota or private browsing errors gracefully.
    }
  }

  function normalizeMachines(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((m) => m && typeof m === "object" && m.id && m.name)
      .map((m) => ({
        id: String(m.id),
        name: String(m.name),
        category: String(m.category || "Other"),
        location: String(m.location || ""),
        defaultType: ["L", "M", "H"].includes(m.defaultType) ? m.defaultType : "M",
        createdAt: typeof m.createdAt === "string" ? m.createdAt : new Date().toISOString(),
      }));
  }

  function normalizePredictions(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((p) => p && typeof p === "object" && typeof p.failure_probability === "number")
      .map((p) => ({
        id: String(p.id || generateId("pred")),
        machineId: String(p.machineId || ""),
        machineName: String(p.machineName || "Unknown machine"),
        source: String(p.source || "Manual"),
        createdAt: typeof p.createdAt === "string" ? p.createdAt : new Date().toISOString(),
        inputs: {
          Type: ["L", "M", "H"].includes(p.inputs?.Type) ? p.inputs.Type : "M",
          air_temperature: Number(p.inputs?.air_temperature),
          process_temperature: Number(p.inputs?.process_temperature),
          rotational_speed: Number(p.inputs?.rotational_speed),
          torque: Number(p.inputs?.torque),
          tool_wear: Number(p.inputs?.tool_wear),
        },
        failure_probability: clamp01(Number(p.failure_probability)),
        prediction: p.prediction === 1 ? 1 : 0,
        result: String(p.result || (p.prediction === 1 ? "Failure likely" : "Normal operation")),
      }));
  }

  function persistMachines() {
    saveStorage(CONFIG.STORAGE_KEYS.MACHINES, state.machines);
  }

  function persistPredictions() {
    saveStorage(CONFIG.STORAGE_KEYS.PREDICTIONS, state.predictions);
  }

  function persistSession() {
    if (state.session) {
      saveStorage(CONFIG.STORAGE_KEYS.SESSION, state.session);
    } else {
      try {
        window.localStorage.removeItem(CONFIG.STORAGE_KEYS.SESSION);
      } catch {
        // Ignore
      }
    }
  }

  /* -------------------- Utilities -------------------- */

  function generateId(prefix) {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return `${prefix}_${window.crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function clamp01(n) {
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(1, n));
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatPercent(prob, decimals = 1) {
    const pct = clamp01(Number(prob)) * 100;
    return `${pct.toFixed(decimals)}%`;
  }

  function formatDateTime(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Unknown date";
    return d.toLocaleString([], {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function getPredictionDisplayLabel(predictionValue) {
    return predictionValue === 1 ? "Failure predicted" : "Normal operation";
  }

  function getRiskTier(predictionRecord) {
    if (!predictionRecord) {
      return { label: "No readings", tone: "neutral", key: "none" };
    }
    if (predictionRecord.prediction === 1) {
      return { label: "High risk", tone: "bad", key: "bad" };
    }
    if (predictionRecord.failure_probability >= CONFIG.RISK_BANDS.ATTENTION_MIN_PROB) {
      return { label: "Requires attention", tone: "warn", key: "warn" };
    }
    return { label: "Healthy", tone: "ok", key: "ok" };
  }

  function getMachineById(id) {
    return state.machines.find((m) => m.id === id) || null;
  }

  function getLatestPredictionForMachine(machineId) {
    const matches = state.predictions.filter((p) => p.machineId === machineId);
    if (matches.length === 0) return null;
    matches.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return matches[0];
  }

  function getMachineNameForRecord(record) {
    const live = getMachineById(record.machineId);
    if (live) return live.name;
    return `${record.machineName} (Removed)`;
  }

  /* -------------------- Validation -------------------- */

  function validateAi4iPayload(raw) {
    const errors = [];
    const bounds = CONFIG.AI4I_FEATURE_BOUNDS;
    const typeVal = String(raw.Type ?? "").trim().toUpperCase();

    if (!bounds.Type.includes(typeVal)) {
      errors.push("Machine Type must be L, M, or H.");
    }

    const numericSpecs = [
      { key: "air_temperature", label: "Air Temperature" },
      { key: "process_temperature", label: "Process Temperature" },
      { key: "rotational_speed", label: "Rotational Speed" },
      { key: "torque", label: "Torque" },
      { key: "tool_wear", label: "Tool Wear" },
    ];

    const cleaned = { Type: typeVal };

    for (const spec of numericSpecs) {
      const rawVal = raw[spec.key];
      const strVal = rawVal === null || rawVal === undefined ? "" : String(rawVal).trim();
      if (strVal === "") {
        errors.push(`${spec.label} is required.`);
        continue;
      }
      const num = Number(strVal);
      const b = bounds[spec.key];
      if (!Number.isFinite(num)) {
        errors.push(`${spec.label} must be a valid number.`);
        continue;
      }
      if (num < b.min || num > b.max) {
        errors.push(`${spec.label} must be between ${b.min} and ${b.max} ${b.unit}.`);
        continue;
      }
      cleaned[spec.key] = num;
    }

    return {
      valid: errors.length === 0,
      errors,
      payload: cleaned,
    };
  }

  /* -------------------- FastAPI Client -------------------- */

  function buildUrl(endpoint) {
    return `${CONFIG.API_BASE_URL.replace(/\/+$/, "")}${endpoint}`;
  }

  async function fetchWithTimeout(url, options = {}, externalSignal = null) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), CONFIG.REQUEST_TIMEOUT_MS);

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    try {
      return await fetch(url, {
        ...options,
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }
  }

  function describeFetchError(error, statusCode = null, bodyText = "") {
    if (error && error.name === "AbortError") {
      return "Request timed out or was cancelled before the backend responded.";
    }
    if (statusCode !== null) {
      if (bodyText) {
        try {
          const parsed = JSON.parse(bodyText);
          if (parsed && parsed.detail) {
            const detailStr = typeof parsed.detail === "string" ? parsed.detail : JSON.stringify(parsed.detail);
            return `Backend returned HTTP ${statusCode}: ${detailStr}`;
          }
        } catch {
          // Fall through
        }
      }
      return `Backend returned HTTP ${statusCode}. Verify the FastAPI server logs and input payload.`;
    }
    return `Cannot connect to FastAPI backend at ${CONFIG.API_BASE_URL}. Confirm the backend server is running and CORS is enabled for ${window.location.origin}.`;
  }

  async function checkApiHealth() {
    state.apiStatus = { state: "checking", message: "Checking FastAPI backend..." };
    renderApiStatus();
    try {
      const response = await fetchWithTimeout(buildUrl(CONFIG.ENDPOINTS.HEALTH), {
        method: "GET",
      });
      if (!response.ok) {
        state.apiStatus = {
          state: "offline",
          message: `API error (${response.status})`,
        };
      } else {
        const data = await response.json();
        state.apiStatus = {
          state: "online",
          message: data && data.status ? "API: Connected" : "API: Online",
        };
      }
    } catch {
      state.apiStatus = {
        state: "offline",
        message: "API: Offline",
      };
    }
    renderApiStatus();
  }

  async function requestPrediction(payload, externalSignal = null) {
    let response;
    try {
      response = await fetchWithTimeout(
        buildUrl(CONFIG.ENDPOINTS.PREDICT),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            Type: payload.Type,
            air_temperature: payload.air_temperature,
            process_temperature: payload.process_temperature,
            rotational_speed: payload.rotational_speed,
            torque: payload.torque,
            tool_wear: payload.tool_wear,
          }),
        },
        externalSignal
      );
    } catch (err) {
      throw new Error(describeFetchError(err));
    }

    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      throw new Error(describeFetchError(null, response.status, bodyText));
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error("Backend returned invalid JSON from /predict.");
    }

    if (
      !data ||
      typeof data.failure_probability !== "number" ||
      !Number.isFinite(data.failure_probability) ||
      (data.prediction !== 0 && data.prediction !== 1) ||
      typeof data.result !== "string"
    ) {
      throw new Error("Backend response did not match expected schema (failure_probability, prediction, result).");
    }

    state.apiStatus = { state: "online", message: "API: Connected" };
    renderApiStatus();

    return {
      failure_probability: clamp01(data.failure_probability),
      prediction: data.prediction,
      result: data.result,
    };
  }

  /* -------------------- CSV Parser -------------------- */

  function parseCsv(text) {
    const clean = text.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field.trim());
        field = "";
      } else if (ch === "\r") {
        if (clean[i + 1] === "\n") i++;
        row.push(field.trim());
        if (row.some((cell) => cell !== "")) rows.push(row);
        row = [];
        field = "";
      } else if (ch === "\n") {
        row.push(field.trim());
        if (row.some((cell) => cell !== "")) rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }

    row.push(field.trim());
    if (row.some((cell) => cell !== "")) {
      rows.push(row);
    }

    return rows;
  }

  /* -------------------- Navigation & Rendering -------------------- */

  function navigateTo(nextPage, options = {}) {
    if (!PAGES.includes(nextPage)) nextPage = "Home";
    state.page = nextPage;
    state.menuOpen = false;
    if (options.machineId) {
      state.selectedMachineId = options.machineId;
    }
    if (options.clearResult) {
      state.latestResult = null;
      state.predictionError = "";
    }
    if (nextPage !== "Machines") {
      state.machineNotice = null;
    }
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderApiStatus() {
    if (!dom.apiStatusBtn || !dom.apiStatusText) return;
    dom.apiStatusBtn.classList.remove("is-online", "is-offline", "is-checking");
    dom.apiStatusBtn.classList.add(`is-${state.apiStatus.state}`);
    dom.apiStatusText.textContent = state.apiStatus.message;
  }

  function renderHeader() {
    const visiblePages = state.session ? PAGES : ["Home", "About"];
    dom.nav.innerHTML = visiblePages
      .map(
        (p) =>
          `<button type="button" data-nav="${escapeHtml(p)}" ${state.page === p ? 'aria-current="page"' : ""
          }>${escapeHtml(p)}</button>`
      )
      .join("");

    dom.nav.classList.toggle("is-open", state.menuOpen);
    dom.menuToggle.setAttribute("aria-expanded", state.menuOpen ? "true" : "false");

    if (state.session) {
      dom.headerActions.innerHTML = `
        <span class="operator-badge" title="Prototype local session">${escapeHtml(state.session.name)}</span>
        <button type="button" class="btn btn-secondary btn-sm" id="logout-btn">Exit Session</button>
      `;
    } else {
      dom.headerActions.innerHTML = `
        <button type="button" class="btn btn-sm" id="header-start-btn">Get Started</button>
      `;
    }
    dom.headerActions.classList.toggle("is-collapsed", !state.menuOpen);
    renderApiStatus();
  }

  function render() {
    renderHeader();

    const needsAuth = PROTECTED_PAGES.has(state.page) && !state.session;
    if (needsAuth) {
      dom.app.innerHTML = renderAuthView();
    } else {
      const viewMap = {
        Home: renderHomeView,
        Dashboard: renderDashboardView,
        Machines: renderMachinesView,
        Predict: renderPredictView,
        Analytics: renderAnalyticsView,
        History: renderHistoryView,
        About: renderAboutView,
      };
      dom.app.innerHTML = (viewMap[state.page] || renderHomeView)();
    }

    renderModal();
    observeReveals();
  }

  function observeReveals() {
    const targets = dom.app.querySelectorAll(".reveal");
    if (!targets.length) return;

    if (!("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );

    targets.forEach((el) => observer.observe(el));
  }

  /* -------------------- View Templates -------------------- */

  function renderHomeView() {
    const ctaLabel = state.session ? "Open Dashboard" : "Get Started";
    return `
      <section class="hero-section">
        <div>
          <span class="eyebrow">AI4I 2020 Random Forest · FastAPI Inference</span>
          <h1>Predict industrial machine failures before downtime strikes.</h1>
          <p class="hero-lead">
            PredictX combines a trained Random Forest pipeline with live telemetry analysis to estimate failure probability across critical rotating and thermal equipment—helping maintenance teams shift from reactive repairs to planned interventions.
          </p>
          <div class="btn-group">
            <button type="button" class="btn" data-action="get-started">${escapeHtml(ctaLabel)}</button>
            <button type="button" class="btn btn-secondary" data-nav="About">About the Model</button>
          </div>
          <div class="hero-meta">
            <div class="hero-meta-item">
              <strong>6 Features</strong>
              AI4I 2020 Sensor Inputs
            </div>
            <div class="hero-meta-item">
              <strong>Random Forest</strong>
              Scikit-learn Pipeline
            </div>
            <div class="hero-meta-item">
              <strong>POST /predict</strong>
              Live FastAPI Scoring
            </div>
          </div>
        </div>

        <div class="telemetry-visual" aria-label="Industrial machine monitoring telemetry illustration">
          <div class="telemetry-visual-head">
            <span class="mono">TELEMETRY PIPELINE · AI4I-RF</span>
            <span class="badge badge-info">6-Feature Vector</span>
          </div>
          <svg class="telemetry-svg" viewBox="0 0 460 300" role="img" aria-label="Diagram of industrial rotor monitoring and AI failure inference">
            <defs>
              <linearGradient id="pxGradLine" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#3b82f6"/>
                <stop offset="100%" stop-color="#22d3ee"/>
              </linearGradient>
              <linearGradient id="pxArea" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.28"/>
                <stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/>
              </linearGradient>
            </defs>

            <rect x="10" y="10" width="440" height="280" rx="14" fill="#060e1f" stroke="rgba(56,189,248,0.22)"/>
            <g stroke="rgba(56,189,248,0.08)" stroke-width="1">
              <line x1="10" y1="70" x2="450" y2="70"/>
              <line x1="10" y1="130" x2="450" y2="130"/>
              <line x1="10" y1="190" x2="450" y2="190"/>
              <line x1="160" y1="10" x2="160" y2="290"/>
              <line x1="310" y1="10" x2="310" y2="290"/>
            </g>

            <!-- Industrial Bearing / Rotor Node -->
            <circle cx="96" cy="112" r="48" fill="rgba(37,99,235,0.12)" stroke="#3b82f6" stroke-width="2"/>
            <circle cx="96" cy="112" r="30" fill="none" stroke="#22d3ee" stroke-width="2" stroke-dasharray="6 4"/>
            <circle cx="96" cy="112" r="10" fill="#22d3ee"/>
            <text x="96" y="182" text-anchor="middle" fill="#cbd5e1" font-size="11" font-family="JetBrains Mono, monospace">ROTOR UNIT</text>

            <!-- Feature Nodes -->
            <rect x="180" y="34" width="118" height="32" rx="7" fill="#0d1a33" stroke="rgba(56,189,248,0.3)"/>
            <text x="239" y="54" text-anchor="middle" fill="#e2e8f0" font-size="10.5" font-family="JetBrains Mono, monospace">Air / Process K</text>

            <rect x="180" y="78" width="118" height="32" rx="7" fill="#0d1a33" stroke="rgba(56,189,248,0.3)"/>
            <text x="239" y="98" text-anchor="middle" fill="#e2e8f0" font-size="10.5" font-family="JetBrains Mono, monospace">Speed · Torque</text>

            <rect x="180" y="122" width="118" height="32" rx="7" fill="#0d1a33" stroke="rgba(56,189,248,0.3)"/>
            <text x="239" y="142" text-anchor="middle" fill="#e2e8f0" font-size="10.5" font-family="JetBrains Mono, monospace">Tool Wear · Type</text>

            <!-- Connector lines -->
            <path d="M144 96 L180 50 M144 112 L180 94 M144 128 L180 138" stroke="#3b82f6" stroke-width="1.6" opacity="0.8"/>
            <path d="M298 50 L332 94 M298 94 L332 94 M298 138 L332 94" stroke="#22d3ee" stroke-width="1.6" opacity="0.85"/>

            <!-- Inference Node -->
            <rect x="332" y="64" width="102" height="60" rx="10" fill="rgba(6,182,212,0.14)" stroke="#22d3ee" stroke-width="1.6"/>
            <text x="383" y="90" text-anchor="middle" fill="#22d3ee" font-size="11" font-weight="700" font-family="JetBrains Mono, monospace">FASTAPI</text>
            <text x="383" y="108" text-anchor="middle" fill="#f8fafc" font-size="10.5" font-family="JetBrains Mono, monospace">/predict</text>

            <!-- Signal waveform -->
            <path d="M30 250 L85 245 L130 248 L175 234 L220 240 L265 220 L315 226 L365 204 L430 210 L430 272 L30 272 Z" fill="url(#pxArea)"/>
            <polyline points="30,250 85,245 130,248 175,234 220,240 265,220 315,226 365,204 430,210" fill="none" stroke="url(#pxGradLine)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="365" cy="204" r="4.5" fill="#22d3ee"/>
            <text x="30" y="210" fill="#94a3b8" font-size="10" font-family="JetBrains Mono, monospace">FAILURE PROBABILITY OUTPUT (0–100%)</text>
          </svg>
        </div>
      </section>

      <section class="section-block reveal">
        <div class="section-heading">
          <h2>What is Predictive Maintenance?</h2>
          <p>
            Unplanned industrial equipment breakdowns interrupt production schedules, damage tooling, and inflate emergency maintenance costs. Predictive maintenance evaluates operating conditions—such as thermal drift, torque load, rotational speed, and cumulative tool wear—to quantify failure risk before a component fails.
          </p>
        </div>
      </section>

      <section class="section-block reveal">
        <div class="section-heading">
          <h2>How PredictX Works</h2>
        </div>
        <div class="grid g-2">
          <div class="card">
            <ol class="step-list">
              <li class="step-item">
                <span class="step-num">1</span>
                <div>
                  <h3>Register Industrial Assets</h3>
                  <p class="muted text-sm">Add machines with their name, industrial category, plant location, and default AI4I quality tier (L, M, or H).</p>
                </div>
              </li>
              <li class="step-item">
                <span class="step-num">2</span>
                <div>
                  <h3>Submit 6 Telemetry Features or CSV</h3>
                  <p class="muted text-sm">Enter exact sensor readings manually or upload an AI4I 2020 formatted CSV file for row-by-row evaluation.</p>
                </div>
              </li>
              <li class="step-item">
                <span class="step-num">3</span>
                <div>
                  <h3>Real Random Forest Scoring</h3>
                  <p class="muted text-sm">The frontend sends JSON payloads to the FastAPI backend, which runs the trained scikit-learn Random Forest pipeline.</p>
                </div>
              </li>
              <li class="step-item">
                <span class="step-num">4</span>
                <div>
                  <h3>Monitor Trends & History</h3>
                  <p class="muted text-sm">Review failure probability percentages, machine-level risk tiers, analytics charts, and inspectable prediction logs.</p>
                </div>
              </li>
            </ol>
          </div>

          <div class="grid g-2">
            <div class="card card-interactive">
              <h3>Real ML Inference</h3>
              <p class="muted text-sm">All predictions come directly from the Python FastAPI model endpoint—no client-side mock formulas.</p>
            </div>
            <div class="card card-interactive">
              <h3>Row-Level CSV Pipeline</h3>
              <p class="muted text-sm">Validates required AI4I headers and sends each row individually to <code>POST /predict</code> with live progress.</p>
            </div>
            <div class="card card-interactive">
              <h3>Fleet Risk Visibility</h3>
              <p class="muted text-sm">Tracks healthy, attention-needed, and high-risk machines based strictly on recorded predictions.</p>
            </div>
            <div class="card card-interactive">
              <h3>Full Inspection Audit</h3>
              <p class="muted text-sm">Every prediction saves the exact 6 sensor inputs, timestamp, and API response in browser storage.</p>
            </div>
          </div>
        </div>
      </section>

      <section class="section-block reveal">
        <div class="card">
          <div class="card-header">
            <div>
              <h3>About the PredictX Project</h3>
              <p class="muted text-sm" style="margin:0;">Transparent engineering prototype built around the AI4I 2020 benchmark dataset.</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-nav="About">Read Full Documentation</button>
          </div>
          <p class="text-sm">
            PredictX uses a trained Random Forest classifier built with scikit-learn on the <strong>AI4I 2020 Predictive Maintenance Dataset</strong>—a simulated synthetic industrial dataset. Because the model is trained on simulated data rather than live factory telemetry, PredictX should be treated as a predictive maintenance prototype and has not been validated on physical factory machinery.
          </p>
        </div>
      </section>
    `;
  }

  function renderAuthView() {
    const isLogin = state.authMode === "login";
    return `
      <div class="auth-wrap">
        <div class="card">
          <span class="badge badge-info" style="margin-bottom:0.8rem;">Prototype Workspace Access</span>
          <h2>${isLogin ? "Open PredictX Workspace" : "Create Prototype Profile"}</h2>
          <p class="muted text-sm">
            This sign-in is a frontend prototype session. There is no backend authentication or cloud database—machines and prediction history are persisted locally in your browser's <code>localStorage</code>.
          </p>

          <form id="auth-form" class="stack-md">
            ${isLogin
        ? ""
        : `<div class="field">
                    <label class="field-label" for="auth-name">Operator Name</label>
                    <input id="auth-name" name="name" type="text" required autocomplete="name" placeholder="e.g. Alex Rivera">
                  </div>`
      }
            <div class="field">
              <label class="field-label" for="auth-email">Work Email</label>
              <input id="auth-email" name="email" type="email" required autocomplete="email" placeholder="operator@plant.local">
            </div>
            <div class="field">
              <label class="field-label" for="auth-password">Passcode (Prototype Only)</label>
              <input id="auth-password" name="password" type="password" required minlength="4" autocomplete="${isLogin ? "current-password" : "new-password"
      }" placeholder="Minimum 4 characters">
            </div>
            <div class="btn-group">
              <button type="submit" class="btn" style="flex:1;">${isLogin ? "Enter Workspace" : "Create Local Session"}</button>
              <button type="button" class="btn btn-secondary" id="demo-session-btn" style="flex:1;">Continue as Demo Operator</button>
            </div>
          </form>

          <p class="muted text-sm" style="margin:1rem 0 0;">
            ${isLogin ? "Need a named operator profile?" : "Already have a local profile?"}
            <a href="#switch-auth" id="switch-auth-link">${isLogin ? "Create prototype profile" : "Switch to sign in"}</a>
          </p>
        </div>
      </div>
    `;
  }

  function renderDashboardView() {
    const totalMachines = state.machines.length;
    const latestByMachine = state.machines.map((m) => ({
      machine: m,
      latest: getLatestPredictionForMachine(m.id),
    }));

    const healthyCount = latestByMachine.filter((x) => getRiskTier(x.latest).key === "ok").length;
    const attentionCount = latestByMachine.filter((x) => getRiskTier(x.latest).key === "warn").length;
    const highRiskCount = latestByMachine.filter((x) => getRiskTier(x.latest).key === "bad").length;
    const unmonitoredCount = latestByMachine.filter((x) => getRiskTier(x.latest).key === "none").length;

    const sortedPredictions = [...state.predictions].sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );
    const recentPredictions = sortedPredictions.slice(0, 6);
    const latestOverall = sortedPredictions[0] || null;

    const totalMonitored = healthyCount + attentionCount + highRiskCount;
    const pct = (count) => (totalMonitored > 0 ? Math.round((count / totalMonitored) * 100) : 0);

    return `
      <div class="page-header">
        <div>
          <h2>Operations Dashboard</h2>
          <p class="muted">Real-time fleet summary calculated strictly from registered machines and FastAPI prediction records.</p>
        </div>
        <div class="btn-group">
          <button type="button" class="btn btn-secondary btn-sm" data-nav="Machines">Manage Machines</button>
          <button type="button" class="btn btn-sm" data-nav="Predict">New Prediction</button>
        </div>
      </div>

      ${state.apiStatus.state === "offline"
        ? `<div class="alert alert-warn">
              FastAPI backend is currently unreachable at <code class="mono">${escapeHtml(CONFIG.API_BASE_URL)}</code>. Start the backend server to run new predictions.
            </div>`
        : ""
      }

      <div class="grid g-4">
        <div class="card kpi-card kpi-cyan">
          <div class="kpi-label">Total Machines</div>
          <div class="kpi-value">${totalMachines}</div>
          <div class="kpi-sub">${unmonitoredCount} awaiting first reading</div>
        </div>
        <div class="card kpi-card kpi-ok">
          <div class="kpi-label">Healthy Machines</div>
          <div class="kpi-value">${healthyCount}</div>
          <div class="kpi-sub">Normal operation (&lt;15% prob.)</div>
        </div>
        <div class="card kpi-card kpi-warn">
          <div class="kpi-label">Requiring Attention</div>
          <div class="kpi-value">${attentionCount}</div>
          <div class="kpi-sub">Elevated watch (15%–29.9%)</div>
        </div>
        <div class="card kpi-card kpi-bad">
          <div class="kpi-label">High Risk</div>
          <div class="kpi-value">${highRiskCount}</div>
          <div class="kpi-sub">Failure predicted (≥30% threshold)</div>
        </div>
      </div>

      <div class="grid g-asymmetric" style="margin-top:1.25rem;">
        <div class="card">
          <div class="card-header">
            <h3>Machine Monitoring Overview</h3>
            <span class="muted text-xs">Latest status per machine</span>
          </div>
          ${totalMachines === 0
        ? `<p class="muted text-sm">No machines registered yet. Add machines on the <a href="#machines" data-nav="Machines">Machines</a> page to start monitoring.</p>`
        : `<div class="table-wrap">
                  <table class="table-compact">
                    <thead>
                      <tr>
                        <th>Machine</th>
                        <th>Category / Location</th>
                        <th>Status</th>
                        <th>Failure Prob.</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${latestByMachine
          .map(({ machine, latest }) => {
            const tier = getRiskTier(latest);
            return `
                            <tr>
                              <td><strong>${escapeHtml(machine.name)}</strong></td>
                              <td class="muted text-sm">${escapeHtml(machine.category)}${machine.location ? ` · ${escapeHtml(machine.location)}` : ""
              }</td>
                              <td><span class="badge badge-${tier.tone}">${escapeHtml(tier.label)}</span></td>
                              <td class="mono">${latest ? formatPercent(latest.failure_probability) : "–"}</td>
                              <td>
                                <button type="button" class="btn btn-secondary btn-sm" data-predict-machine="${escapeHtml(
                machine.id
              )}">Predict</button>
                              </td>
                            </tr>
                          `;
          })
          .join("")}
                    </tbody>
                  </table>
                </div>`
      }
        </div>

        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <h3>Fleet Condition Distribution</h3>
              <span class="mono text-xs muted">${totalMonitored} monitored</span>
            </div>
            ${totalMonitored === 0
        ? `<p class="muted text-sm" style="margin:0;">Run at least one prediction to populate fleet distribution.</p>`
        : `
                  <div class="bar-row">
                    <span>Healthy</span>
                    <div class="bar-track"><div class="bar-fill" style="width:${pct(healthyCount)}%;background:var(--ok);"></div></div>
                    <span class="mono">${healthyCount} (${pct(healthyCount)}%)</span>
                  </div>
                  <div class="bar-row">
                    <span>Attention</span>
                    <div class="bar-track"><div class="bar-fill" style="width:${pct(attentionCount)}%;background:var(--warn);"></div></div>
                    <span class="mono">${attentionCount} (${pct(attentionCount)}%)</span>
                  </div>
                  <div class="bar-row">
                    <span>High Risk</span>
                    <div class="bar-track"><div class="bar-fill" style="width:${pct(highRiskCount)}%;background:var(--bad);"></div></div>
                    <span class="mono">${highRiskCount} (${pct(highRiskCount)}%)</span>
                  </div>
                `
      }
          </div>

          <div class="card">
            <div class="card-header">
              <h3>Latest Prediction Result</h3>
              ${latestOverall ? `<span class="mono text-xs muted">${escapeHtml(formatDateTime(latestOverall.createdAt))}</span>` : ""}
            </div>
            ${latestOverall
        ? (() => {
          const tier = getRiskTier(latestOverall);
          return `
                      <div class="btn-group" style="justify-content:space-between;margin-bottom:0.65rem;">
                        <strong>${escapeHtml(getMachineNameForRecord(latestOverall))}</strong>
                        <span class="badge badge-${tier.tone}">${escapeHtml(
            getPredictionDisplayLabel(latestOverall.prediction)
          )}</span>
                      </div>
                      <div class="kpi-value mono" style="font-size:1.75rem;">${formatPercent(
            latestOverall.failure_probability,
            2
          )}</div>
                      <div class="muted text-xs" style="margin-top:0.25rem;">
                        API result: <strong>${escapeHtml(latestOverall.result)}</strong> · Type ${escapeHtml(
            latestOverall.inputs.Type
          )}
                      </div>
                      <div class="meter-track">
                        <div class="meter-fill ${tier.tone === "neutral" ? "ok" : tier.tone}" style="width:${Math.round(
            latestOverall.failure_probability * 100
          )}%;"></div>
                      </div>
                    `;
        })()
        : `<p class="muted text-sm" style="margin:0;">No predictions recorded yet. Go to <a href="#predict" data-nav="Predict">Predict</a> to run your first model inference.</p>`
      }
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:1.25rem;">
        <div class="card-header">
          <h3>Recent Predictions</h3>
          <button type="button" class="btn btn-secondary btn-sm" data-nav="History">View All History</button>
        </div>
        ${recentPredictions.length === 0
        ? `<p class="muted text-sm" style="margin:0;">No prediction history available yet.</p>`
        : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date &amp; Time</th>
                      <th>Machine</th>
                      <th>AI4I Type</th>
                      <th>Classification</th>
                      <th>API Result</th>
                      <th>Probability</th>
                      <th>Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${recentPredictions
          .map((p) => {
            const tier = getRiskTier(p);
            return `
                          <tr>
                            <td class="mono text-xs">${escapeHtml(formatDateTime(p.createdAt))}</td>
                            <td>${escapeHtml(getMachineNameForRecord(p))}</td>
                            <td class="mono">${escapeHtml(p.inputs.Type)}</td>
                            <td><span class="badge badge-${tier.tone}">${escapeHtml(
              getPredictionDisplayLabel(p.prediction)
            )}</span></td>
                            <td>${escapeHtml(p.result)}</td>
                            <td class="mono">${formatPercent(p.failure_probability, 2)}</td>
                            <td class="muted text-xs">${escapeHtml(p.source)}</td>
                          </tr>
                        `;
          })
          .join("")}
                  </tbody>
                </table>
              </div>`
      }
      </div>
    `;
  }

  function renderMachinesView() {
    return `
      <div class="page-header">
        <div>
          <h2>Machine Management</h2>
          <p class="muted">Register machines, inspect asset details, and track latest model predictions. Saved in localStorage.</p>
        </div>
        ${state.machines.length === 0
        ? `<button type="button" class="btn btn-secondary btn-sm" id="add-starter-machines-btn">Add Sample Machine Profiles</button>`
        : ""
      }
      </div>

      ${state.machineNotice
        ? `<div class="alert alert-${escapeHtml(state.machineNotice.tone)}">${escapeHtml(
          state.machineNotice.text
        )}</div>`
        : ""
      }

      <div class="grid g-asymmetric">
        <div class="card">
          <div class="card-header">
            <h3>Registered Machines (${state.machines.length})</h3>
          </div>
          ${state.machines.length === 0
        ? `<p class="muted text-sm">No machines registered yet. Use the form to add your first machine.</p>`
        : `<div class="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Category</th>
                        <th>Location</th>
                        <th>Latest Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${state.machines
          .map((m) => {
            const latest = getLatestPredictionForMachine(m.id);
            const tier = getRiskTier(latest);
            return `
                            <tr>
                              <td>
                                <strong>${escapeHtml(m.name)}</strong>
                                <div class="muted text-xs">Default Type: <span class="mono">${escapeHtml(m.defaultType)}</span></div>
                              </td>
                              <td>${escapeHtml(m.category)}</td>
                              <td>${m.location ? escapeHtml(m.location) : '<span class="muted">–</span>'}</td>
                              <td>
                                <span class="badge badge-${tier.tone}">${escapeHtml(tier.label)}</span>
                                ${latest
                ? `<div class="mono text-xs muted" style="margin-top:0.2rem;">${formatPercent(
                  latest.failure_probability
                )}</div>`
                : ""
              }
                              </td>
                              <td>
                                <div class="btn-group">
                                  <button type="button" class="btn btn-secondary btn-sm" data-inspect-machine="${escapeHtml(
                m.id
              )}">Details</button>
                                  <button type="button" class="btn btn-sm" data-predict-machine="${escapeHtml(
                m.id
              )}">Predict</button>
                                  <button type="button" class="btn btn-danger btn-sm" data-delete-machine="${escapeHtml(
                m.id
              )}">Remove</button>
                                </div>
                              </td>
                            </tr>
                          `;
          })
          .join("")}
                    </tbody>
                  </table>
                </div>`
      }
        </div>

        <form class="card" id="add-machine-form" novalidate>
          <div class="card-header">
            <h3>Add Machine</h3>
          </div>
          <div class="field">
            <label class="field-label" for="machine-name">Machine Name</label>
            <input id="machine-name" name="name" type="text" required maxlength="80" placeholder="e.g. CNC Spindle Unit 04">
          </div>
          <div class="field">
            <label class="field-label" for="machine-category">Machine Category</label>
            <select id="machine-category" name="category" required>
              ${MACHINE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="machine-location">Machine Location</label>
            <input id="machine-location" name="location" type="text" required maxlength="80" placeholder="e.g. Plant A · Line 2">
          </div>
          <div class="field">
            <label class="field-label" for="machine-default-type">
              <span>Default AI4I Machine Type</span>
              <span class="field-unit">L / M / H</span>
            </label>
            <select id="machine-default-type" name="defaultType">
              <option value="L">L — Low quality variant</option>
              <option value="M" selected>M — Medium quality variant</option>
              <option value="H">H — High quality variant</option>
            </select>
            <span class="field-hint">Used as the default selection on the Predict page (can be changed per prediction).</span>
          </div>
          <button type="submit" class="btn" style="width:100%;">Register Machine</button>
        </form>
      </div>
    `;
  }

  function renderPredictView() {
    if (state.machines.length === 0) {
      return `
        <div class="page-header">
          <div>
            <h2>Failure Prediction</h2>
            <p class="muted">Run live Random Forest inference via FastAPI <code class="mono">POST /predict</code>.</p>
          </div>
        </div>
        <div class="card">
          <h3>No Machines Registered</h3>
          <p class="muted">Register at least one machine before running predictions so results can be tracked per machine.</p>
          <button type="button" class="btn" data-nav="Machines">Go to Machines</button>
        </div>
      `;
    }

    const activeMachine = getMachineById(state.selectedMachineId) || state.machines[0];
    state.selectedMachineId = activeMachine.id;
    const b = CONFIG.AI4I_FEATURE_BOUNDS;
    const csv = state.csvUpload;
    const csvPct = csv.total > 0 ? Math.round((csv.processed / csv.total) * 100) : 0;

    return `
      <div class="page-header">
        <div>
          <h2>Failure Prediction</h2>
          <p class="muted">Submit the exact 6 AI4I 2020 features to <code class="mono">${escapeHtml(
      buildUrl(CONFIG.ENDPOINTS.PREDICT)
    )}</code>.</p>
        </div>
      </div>

      <div class="grid g-2">
        <div class="card">
          <div class="field">
            <label class="field-label" for="predict-machine-select">Target Machine</label>
            <select id="predict-machine-select">
              ${state.machines
        .map(
          (m) =>
            `<option value="${escapeHtml(m.id)}" ${m.id === activeMachine.id ? "selected" : ""
            }>${escapeHtml(m.name)} (${escapeHtml(m.category)})</option>`
        )
        .join("")}
            </select>
          </div>

          <div class="tabs" role="tablist" aria-label="Prediction input method">
            <button type="button" role="tab" data-predict-tab="manual" aria-selected="${state.predictTab === "manual" ? "true" : "false"
      }">Manual 6-Feature Input</button>
            <button type="button" role="tab" data-predict-tab="csv" aria-selected="${state.predictTab === "csv" ? "true" : "false"
      }">CSV Row-by-Row Upload</button>
          </div>

          ${state.predictTab === "manual"
        ? `
                <form id="predict-form" novalidate>
                  <div class="form-grid">
                    <div class="field field-full">
                      <label class="field-label" for="input-type">
                        <span>1. Machine Type</span>
                        <span class="field-unit">L | M | H</span>
                      </label>
                      <select id="input-type" name="Type" required>
                        <option value="L" ${activeMachine.defaultType === "L" ? "selected" : ""}>L — Low quality variant</option>
                        <option value="M" ${activeMachine.defaultType === "M" ? "selected" : ""}>M — Medium quality variant</option>
                        <option value="H" ${activeMachine.defaultType === "H" ? "selected" : ""}>H — High quality variant</option>
                      </select>
                    </div>

                    <div class="field">
                      <label class="field-label" for="input-air-temp">
                        <span>2. Air Temperature</span>
                        <span class="field-unit">K</span>
                      </label>
                      <input id="input-air-temp" name="air_temperature" type="number" step="any" min="${b.air_temperature.min}" max="${b.air_temperature.max}" required placeholder="300.5" value="300.5">
                      <span class="field-hint">AI4I range: ${b.air_temperature.typicalMin}–${b.air_temperature.typicalMax} K</span>
                    </div>

                    <div class="field">
                      <label class="field-label" for="input-process-temp">
                        <span>3. Process Temperature</span>
                        <span class="field-unit">K</span>
                      </label>
                      <input id="input-process-temp" name="process_temperature" type="number" step="any" min="${b.process_temperature.min}" max="${b.process_temperature.max}" required placeholder="310.2" value="310.2">
                      <span class="field-hint">AI4I range: ${b.process_temperature.typicalMin}–${b.process_temperature.typicalMax} K</span>
                    </div>

                    <div class="field">
                      <label class="field-label" for="input-rpm">
                        <span>4. Rotational Speed</span>
                        <span class="field-unit">rpm</span>
                      </label>
                      <input id="input-rpm" name="rotational_speed" type="number" step="any" min="${b.rotational_speed.min}" max="${b.rotational_speed.max}" required placeholder="1500" value="1500">
                      <span class="field-hint">AI4I range: ${b.rotational_speed.typicalMin}–${b.rotational_speed.typicalMax} rpm</span>
                    </div>

                    <div class="field">
                      <label class="field-label" for="input-torque">
                        <span>5. Torque</span>
                        <span class="field-unit">Nm</span>
                      </label>
                      <input id="input-torque" name="torque" type="number" step="any" min="${b.torque.min}" max="${b.torque.max}" required placeholder="40" value="40">
                      <span class="field-hint">AI4I range: ${b.torque.typicalMin}–${b.torque.typicalMax} Nm</span>
                    </div>

                    <div class="field field-full">
                      <label class="field-label" for="input-tool-wear">
                        <span>6. Tool Wear</span>
                        <span class="field-unit">min</span>
                      </label>
                      <input id="input-tool-wear" name="tool_wear" type="number" step="any" min="${b.tool_wear.min}" max="${b.tool_wear.max}" required placeholder="100" value="100">
                      <span class="field-hint">AI4I range: ${b.tool_wear.typicalMin}–${b.tool_wear.typicalMax} min</span>
                    </div>
                  </div>

                  ${state.predictionError
          ? `<div class="alert alert-bad" style="margin-top:1rem;">${escapeHtml(state.predictionError)}</div>`
          : ""
        }

                  <div class="btn-group" style="margin-top:1.15rem;">
                    <button type="submit" class="btn" id="predict-submit-btn" ${state.isPredicting ? "disabled" : ""}>
                      ${state.isPredicting ? '<span class="spinner" aria-hidden="true"></span> Running Model...' : "Run Prediction"}
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" id="fill-normal-btn" ${state.isPredicting ? "disabled" : ""
        }>Normal Sample</button>
                    <button type="button" class="btn btn-secondary btn-sm" id="fill-stress-btn" ${state.isPredicting ? "disabled" : ""
        }>High-Stress Sample</button>
                  </div>
                </form>
              `
        : `
                <div>
                  <p class="text-sm">
                    Upload an AI4I 2020 CSV file containing the required columns below. Every valid row is validated and dispatched individually to <code class="mono">POST /predict</code>.
                  </p>
                  <div class="mini-box" style="margin-bottom:1rem;">
                    <div class="mini-box-label">Required CSV Headers (Exact)</div>
                    <div class="mono text-xs" style="line-height:1.7;">
                      ${CONFIG.CSV_REQUIRED_COLUMNS.map((c) => escapeHtml(c)).join(" · ")}
                    </div>
                  </div>

                  <div class="field">
                    <label class="field-label" for="csv-file-input">Select CSV File</label>
                    <input id="csv-file-input" type="file" accept=".csv,text/csv" ${csv.inProgress ? "disabled" : ""}>
                  </div>

                  <div class="btn-group">
                    <button type="button" class="btn btn-secondary btn-sm" id="download-sample-csv-btn">Download Sample AI4I CSV</button>
                    ${csv.inProgress
          ? `<button type="button" class="btn btn-danger btn-sm" id="cancel-csv-btn">Cancel Upload</button>`
          : ""
        }
                  </div>

                  ${csv.headerError
          ? `<div class="alert alert-bad" style="margin-top:1rem;">${escapeHtml(csv.headerError)}</div>`
          : ""
        }

                  ${csv.total > 0
          ? `
                        <div class="progress-box">
                          <div class="btn-group" style="justify-content:space-between;margin-bottom:0.4rem;">
                            <strong class="text-sm">${escapeHtml(csv.fileName)}</strong>
                            <span class="mono text-xs">${csv.processed} / ${csv.total} rows (${csvPct}%)</span>
                          </div>
                          <div class="meter-track" style="margin:0.4rem 0 0.7rem;">
                            <div class="meter-fill ok" style="width:${csvPct}%;"></div>
                          </div>
                          <div class="btn-group text-xs">
                            <span class="badge badge-ok">Succeeded: ${csv.succeeded}</span>
                            <span class="badge badge-${csv.failed > 0 ? "bad" : "neutral"}">Failed: ${csv.failed}</span>
                            ${csv.cancelled ? '<span class="badge badge-warn">Cancelled</span>' : ""}
                          </div>
                        </div>
                      `
          : ""
        }

                  ${csv.errors.length > 0
          ? `
                        <div class="alert alert-warn" style="margin-top:1rem;">
                          <strong>Row Errors (${csv.errors.length}):</strong>
                          <ul style="margin:0.45rem 0 0;padding-left:1.15rem;">
                            ${csv.errors
            .slice(0, 8)
            .map((err) => `<li class="text-xs">${escapeHtml(err)}</li>`)
            .join("")}
                            ${csv.errors.length > 8
            ? `<li class="text-xs muted">...and ${csv.errors.length - 8} more error(s).</li>`
            : ""
          }
                          </ul>
                        </div>
                      `
          : ""
        }
                </div>
              `
      }
        </div>

        <div class="card" aria-live="polite">
          <div class="card-header">
            <h3>Model Output</h3>
            <span class="badge badge-info">FastAPI Random Forest</span>
          </div>

          ${state.isPredicting
        ? `
                <div class="stack-md" style="padding:1.5rem 0;">
                  <div class="btn-group">
                    <span class="spinner" aria-hidden="true"></span>
                    <strong>Evaluating sensor vector on FastAPI backend...</strong>
                  </div>
                  <p class="muted text-sm">Sending JSON features to <code>POST /predict</code>.</p>
                </div>
              `
        : state.predictTab === "csv" && csv.results.length > 0
          ? `
                <p class="muted text-sm">Showing latest ${csv.results.length} CSV row predictions for <strong>${escapeHtml(
            activeMachine.name
          )}</strong> (all saved to History).</p>
                <div class="table-wrap">
                  <table class="table-compact">
                    <thead>
                      <tr>
                        <th>Row</th>
                        <th>Type</th>
                        <th>Classification</th>
                        <th>API Result</th>
                        <th>Prob.</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${csv.results
            .slice(0, 12)
            .map((r) => {
              const tier = getRiskTier(r);
              return `
                            <tr>
                              <td class="mono text-xs">${escapeHtml(r.source)}</td>
                              <td class="mono">${escapeHtml(r.inputs.Type)}</td>
                              <td><span class="badge badge-${tier.tone}">${escapeHtml(
                getPredictionDisplayLabel(r.prediction)
              )}</span></td>
                              <td>${escapeHtml(r.result)}</td>
                              <td class="mono">${formatPercent(r.failure_probability, 2)}</td>
                            </tr>
                          `;
            })
            .join("")}
                    </tbody>
                  </table>
                </div>
              `
          : state.latestResult
            ? (() => {
              const res = state.latestResult;
              const tier = getRiskTier(res);
              const probPct = Math.round(res.failure_probability * 100);
              return `
                    <div class="btn-group" style="justify-content:space-between;margin-bottom:0.85rem;">
                      <div>
                        <strong>${escapeHtml(getMachineNameForRecord(res))}</strong>
                        <div class="muted text-xs">${escapeHtml(res.source)} · ${escapeHtml(formatDateTime(res.createdAt))}</div>
                      </div>
                      <span class="badge badge-${tier.tone}">${escapeHtml(tier.label)}</span>
                    </div>

                    <div class="kpi-value mono" style="font-size:2.4rem;">${formatPercent(
                res.failure_probability,
                2
              )}</div>
                    <div class="muted text-xs">Failure probability returned by model</div>

                    <div class="meter-track">
                      <div class="meter-fill ${tier.tone === "neutral" ? "ok" : tier.tone}" style="width:${probPct}%;"></div>
                    </div>

                    <div class="result-summary-grid">
                      <div class="mini-box">
                        <div class="mini-box-label">Classification (prediction: ${res.prediction})</div>
                        <div class="mini-box-val">${escapeHtml(getPredictionDisplayLabel(res.prediction))}</div>
                      </div>
                      <div class="mini-box">
                        <div class="mini-box-label">Backend Result String</div>
                        <div class="mini-box-val">${escapeHtml(res.result)}</div>
                      </div>
                    </div>

                    <div class="mini-box">
                      <div class="mini-box-label">Submitted AI4I 2020 Payload</div>
                      <div class="mono text-xs" style="line-height:1.65;">
                        Type: ${escapeHtml(res.inputs.Type)} · Air: ${res.inputs.air_temperature} K · Process: ${res.inputs.process_temperature
                } K · Speed: ${res.inputs.rotational_speed} rpm · Torque: ${res.inputs.torque} Nm · Wear: ${res.inputs.tool_wear
                } min
                      </div>
                    </div>

                    <p class="muted text-xs" style="margin-top:0.85rem;margin-bottom:0;">
                      Prediction saved to local History. Note: Backend classifies failure when probability ≥ 30%.
                    </p>
                  `;
            })()
            : `
                <p class="muted text-sm">
                  Submit the 6 AI4I 2020 sensor inputs or upload a valid CSV file to view real Random Forest predictions returned by FastAPI.
                </p>
                <div class="mini-box">
                  <div class="mini-box-label">Expected JSON Payload</div>
                  <pre class="mono text-xs" style="margin:0.35rem 0 0;white-space:pre-wrap;color:var(--text-secondary);">{
  "Type": "M",
  "air_temperature": 300.5,
  "process_temperature": 310.2,
  "rotational_speed": 1500,
  "torque": 40,
  "tool_wear": 100
}</pre>
                </div>
              `
      }
        </div>
      </div>
    `;
  }

  function renderAnalyticsView() {
    const preds = [...state.predictions].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const total = preds.length;
    const normalCount = preds.filter((p) => p.prediction === 0).length;
    const failureCount = preds.filter((p) => p.prediction === 1).length;
    const avgProb = total > 0 ? preds.reduce((sum, p) => sum + p.failure_probability, 0) / total : 0;
    const maxProb = total > 0 ? Math.max(...preds.map((p) => p.failure_probability)) : 0;

    // Machine-wise comparison strictly from real prediction records
    const machineMap = new Map();
    state.machines.forEach((m) => {
      machineMap.set(m.id, {
        id: m.id,
        name: m.name,
        total: 0,
        normal: 0,
        failures: 0,
        sumProb: 0,
        maxProb: 0,
      });
    });

    preds.forEach((p) => {
      if (!machineMap.has(p.machineId)) {
        machineMap.set(p.machineId, {
          id: p.machineId,
          name: getMachineNameForRecord(p),
          total: 0,
          normal: 0,
          failures: 0,
          sumProb: 0,
          maxProb: 0,
        });
      }
      const entry = machineMap.get(p.machineId);
      entry.total += 1;
      if (p.prediction === 1) entry.failures += 1;
      else entry.normal += 1;
      entry.sumProb += p.failure_probability;
      entry.maxProb = Math.max(entry.maxProb, p.failure_probability);
    });

    const machineStats = Array.from(machineMap.values()).filter((x) => x.total > 0);

    // Chart geometry
    const chartW = 680;
    const chartH = 220;
    const padL = 44;
    const padR = 20;
    const padT = 18;
    const padB = 28;
    const plotW = chartW - padL - padR;
    const plotH = chartH - padT - padB;
    const thresholdY = padT + plotH * (1 - CONFIG.RISK_BANDS.FAILURE_THRESHOLD_PROB);

    const points = preds.map((p, idx) => {
      const x = preds.length === 1 ? padL + plotW / 2 : padL + (idx / (preds.length - 1)) * plotW;
      const y = padT + plotH * (1 - clamp01(p.failure_probability));
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), p };
    });

    const polylineStr = points.map((pt) => `${pt.x},${pt.y}`).join(" ");
    const areaStr =
      points.length > 1
        ? `${points[0].x},${padT + plotH} ${polylineStr} ${points[points.length - 1].x},${padT + plotH}`
        : "";

    return `
      <div class="page-header">
        <div>
          <h2>Analytics</h2>
          <p class="muted">Computed exclusively from your recorded FastAPI prediction history—zero simulated chart data.</p>
        </div>
        <button type="button" class="btn btn-sm" data-nav="Predict">Run Prediction</button>
      </div>

      <div class="grid g-4">
        <div class="card kpi-card kpi-cyan">
          <div class="kpi-label">Total Predictions</div>
          <div class="kpi-value">${total}</div>
          <div class="kpi-sub">Recorded model calls</div>
        </div>
        <div class="card kpi-card kpi-ok">
          <div class="kpi-label">Normal Predictions</div>
          <div class="kpi-value">${normalCount}</div>
          <div class="kpi-sub">Model prediction = 0</div>
        </div>
        <div class="card kpi-card kpi-bad">
          <div class="kpi-label">Failure Predictions</div>
          <div class="kpi-value">${failureCount}</div>
          <div class="kpi-sub">Model prediction = 1</div>
        </div>
        <div class="card kpi-card">
          <div class="kpi-label">Avg / Max Probability</div>
          <div class="kpi-value" style="font-size:1.55rem;">${formatPercent(avgProb, 1)} <span class="muted text-sm">/ ${formatPercent(
      maxProb,
      1
    )}</span></div>
          <div class="kpi-sub">Mean and peak returned risk</div>
        </div>
      </div>

      <div class="grid g-2" style="margin-top:1.25rem;">
        <div class="card">
          <div class="card-header">
            <h3>Prediction History Chart</h3>
            <span class="muted text-xs">Chronological (oldest → newest)</span>
          </div>
          ${total === 0
        ? `<p class="muted text-sm">No prediction records yet. Run manual or CSV predictions to render the probability trend chart.</p>`
        : `
                <svg class="chart-svg" viewBox="0 0 ${chartW} ${chartH}" role="img" aria-label="Line chart of returned failure probabilities over time">
                  <defs>
                    <linearGradient id="analyticsArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.32"/>
                      <stop offset="100%" stop-color="#22d3ee" stop-opacity="0.02"/>
                    </linearGradient>
                  </defs>
                  ${[0, 25, 50, 75, 100]
          .map((pctVal) => {
            const y = (padT + plotH * (1 - pctVal / 100)).toFixed(1);
            return `
                        <line x1="${padL}" y1="${y}" x2="${chartW - padR}" y2="${y}" stroke="rgba(148,163,184,0.16)" stroke-width="1"/>
                        <text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end" fill="#94a3b8" font-size="10.5" font-family="JetBrains Mono, monospace">${pctVal}%</text>
                      `;
          })
          .join("")}
                  <line x1="${padL}" y1="${thresholdY.toFixed(1)}" x2="${chartW - padR}" y2="${thresholdY.toFixed(
            1
          )}" stroke="#ef4444" stroke-dasharray="5 4" stroke-width="1.3" opacity="0.8"/>
                  <text x="${chartW - padR}" y="${(thresholdY - 5).toFixed(
            1
          )}" text-anchor="end" fill="#fca5a5" font-size="10" font-family="JetBrains Mono, monospace">30% failure threshold</text>

                  ${areaStr ? `<polygon points="${areaStr}" fill="url(#analyticsArea)"/>` : ""}
                  ${points.length > 1
          ? `<polyline points="${polylineStr}" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`
          : ""
        }
                  ${points
          .map(
            (pt) => `
                        <circle cx="${pt.x}" cy="${pt.y}" r="4.5" fill="${pt.p.prediction === 1 ? "#ef4444" : "#22d3ee"
              }" stroke="#050b16" stroke-width="1.5">
                          <title>${escapeHtml(getMachineNameForRecord(pt.p))}: ${formatPercent(
                pt.p.failure_probability,
                2
              )} (${escapeHtml(formatDateTime(pt.p.createdAt))})</title>
                        </circle>
                      `
          )
          .join("")}
                </svg>
              `
      }
        </div>

        <div class="card">
          <div class="card-header">
            <h3>Machine-Wise Comparison</h3>
            <span class="muted text-xs">Average failure probability</span>
          </div>
          ${machineStats.length === 0
        ? `<p class="muted text-sm">No machine-level prediction records exist yet.</p>`
        : `
                <div>
                  ${machineStats
          .map((ms) => {
            const avg = ms.sumProb / ms.total;
            const pctWidth = Math.max(2, Math.round(avg * 100));
            const barColor =
              avg >= CONFIG.RISK_BANDS.FAILURE_THRESHOLD_PROB
                ? "var(--bad)"
                : avg >= CONFIG.RISK_BANDS.ATTENTION_MIN_PROB
                  ? "var(--warn)"
                  : "var(--ok)";
            return `
                        <div class="bar-row">
                          <span class="text-sm" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(
              ms.name
            )}">${escapeHtml(ms.name)}</span>
                          <div class="bar-track"><div class="bar-fill" style="width:${pctWidth}%;background:${barColor};"></div></div>
                          <span class="mono text-xs">${formatPercent(avg, 1)}</span>
                        </div>
                      `;
          })
          .join("")}
                </div>
                <div class="table-wrap" style="margin-top:1rem;">
                  <table class="table-compact">
                    <thead>
                      <tr>
                        <th>Machine</th>
                        <th>Runs</th>
                        <th>Normal</th>
                        <th>Failures</th>
                        <th>Avg</th>
                        <th>Max</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${machineStats
          .map(
            (ms) => `
                            <tr>
                              <td>${escapeHtml(ms.name)}</td>
                              <td class="mono">${ms.total}</td>
                              <td class="mono">${ms.normal}</td>
                              <td class="mono">${ms.failures}</td>
                              <td class="mono">${formatPercent(ms.sumProb / ms.total, 1)}</td>
                              <td class="mono">${formatPercent(ms.maxProb, 1)}</td>
                            </tr>
                          `
          )
          .join("")}
                    </tbody>
                  </table>
                </div>
              `
      }
        </div>
      </div>
    `;
  }

  function renderHistoryView() {
    const f = state.historyFilter;
    const searchLower = f.search.trim().toLowerCase();

    let filtered = state.predictions.filter((p) => {
      const mName = getMachineNameForRecord(p);
      if (f.machineId !== "all" && p.machineId !== f.machineId) return false;
      if (f.outcome === "normal" && p.prediction !== 0) return false;
      if (f.outcome === "failure" && p.prediction !== 1) return false;
      if (f.ai4iType !== "all" && p.inputs.Type !== f.ai4iType) return false;
      if (searchLower) {
        const hay = `${mName} ${p.inputs.Type} ${p.result} ${getPredictionDisplayLabel(p.prediction)} ${p.source}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (f.sort === "date_asc") return new Date(a.createdAt) - new Date(b.createdAt);
      if (f.sort === "prob_desc") return b.failure_probability - a.failure_probability;
      if (f.sort === "prob_asc") return a.failure_probability - b.failure_probability;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    const machineOptions = Array.from(
      new Map(
        state.predictions.map((p) => [p.machineId, getMachineNameForRecord(p)])
      ).entries()
    );

    return `
      <div class="page-header">
        <div>
          <h2>Prediction History</h2>
          <p class="muted">Search, filter, sort, and inspect every stored prediction record (${state.predictions.length} total).</p>
        </div>
        ${state.predictions.length > 0
        ? `<button type="button" class="btn btn-danger btn-sm" id="clear-history-btn">Clear History</button>`
        : ""
      }
      </div>

      <div class="card">
        <div class="toolbar">
          <div>
            <label class="field-label text-xs" for="hist-search">Search</label>
            <input id="hist-search" type="search" placeholder="Machine, result, source..." value="${escapeHtml(f.search)}">
          </div>
          <div>
            <label class="field-label text-xs" for="hist-machine">Machine</label>
            <select id="hist-machine">
              <option value="all">All machines</option>
              ${machineOptions
        .map(
          ([id, name]) =>
            `<option value="${escapeHtml(id)}" ${f.machineId === id ? "selected" : ""}>${escapeHtml(name)}</option>`
        )
        .join("")}
            </select>
          </div>
          <div>
            <label class="field-label text-xs" for="hist-outcome">Prediction Result</label>
            <select id="hist-outcome">
              <option value="all" ${f.outcome === "all" ? "selected" : ""}>All results</option>
              <option value="normal" ${f.outcome === "normal" ? "selected" : ""}>Normal operation</option>
              <option value="failure" ${f.outcome === "failure" ? "selected" : ""}>Failure predicted</option>
            </select>
          </div>
          <div>
            <label class="field-label text-xs" for="hist-sort">Sort By</label>
            <select id="hist-sort">
              <option value="date_desc" ${f.sort === "date_desc" ? "selected" : ""}>Date (Newest first)</option>
              <option value="date_asc" ${f.sort === "date_asc" ? "selected" : ""}>Date (Oldest first)</option>
              <option value="prob_desc" ${f.sort === "prob_desc" ? "selected" : ""}>Probability (Highest first)</option>
              <option value="prob_asc" ${f.sort === "prob_asc" ? "selected" : ""}>Probability (Lowest first)</option>
            </select>
          </div>
        </div>

        <div class="btn-group" style="margin-bottom:1rem;justify-content:space-between;">
          <div class="btn-group">
            <label class="text-xs muted" for="hist-type">AI4I Type:</label>
            <select id="hist-type" style="width:auto;min-height:34px;padding:0.25rem 0.6rem;">
              <option value="all" ${f.ai4iType === "all" ? "selected" : ""}>All (L/M/H)</option>
              <option value="L" ${f.ai4iType === "L" ? "selected" : ""}>L</option>
              <option value="M" ${f.ai4iType === "M" ? "selected" : ""}>M</option>
              <option value="H" ${f.ai4iType === "H" ? "selected" : ""}>H</option>
            </select>
          </div>
          <span class="muted text-xs">Showing ${filtered.length} of ${state.predictions.length} record(s)</span>
        </div>

        ${filtered.length === 0
        ? `<p class="muted text-sm" style="margin:0;">${state.predictions.length === 0
          ? "No predictions have been recorded yet."
          : "No prediction records match your current filters."
        }</p>`
        : `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date &amp; Time</th>
                      <th>Machine Name</th>
                      <th>Type</th>
                      <th>Prediction Result</th>
                      <th>Failure Probability</th>
                      <th>Source</th>
                      <th>Inspect</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filtered
          .map((p) => {
            const tier = getRiskTier(p);
            return `
                          <tr>
                            <td class="mono text-xs">${escapeHtml(formatDateTime(p.createdAt))}</td>
                            <td><strong>${escapeHtml(getMachineNameForRecord(p))}</strong></td>
                            <td class="mono">${escapeHtml(p.inputs.Type)}</td>
                            <td>
                              <span class="badge badge-${tier.tone}">${escapeHtml(
              getPredictionDisplayLabel(p.prediction)
            )}</span>
                              <div class="text-xs muted" style="margin-top:0.2rem;">API: ${escapeHtml(p.result)}</div>
                            </td>
                            <td class="mono">${formatPercent(p.failure_probability, 2)}</td>
                            <td class="muted text-xs">${escapeHtml(p.source)}</td>
                            <td>
                              <button type="button" class="btn btn-secondary btn-sm" data-inspect-pred="${escapeHtml(
              p.id
            )}">Inspect</button>
                            </td>
                          </tr>
                        `;
          })
          .join("")}
                  </tbody>
                </table>
              </div>`
      }
      </div>
    `;
  }

  function renderAboutView() {
    return `
      <div class="page-header">
        <div>
          <h2>About PredictX &amp; Project Transparency</h2>
          <p class="muted">Architecture, dataset scope, model inputs, and prototype boundaries.</p>
        </div>
      </div>

      <div class="grid g-2">
        <div class="card">
          <h3>Random Forest Model &amp; AI4I 2020 Dataset</h3>
          <p class="text-sm">
            PredictX is an AI-powered predictive maintenance prototype built around a trained <strong>Random Forest classifier</strong> (scikit-learn pipeline with one-hot encoding for machine type and passthrough numerical features) trained on the <strong>AI4I 2020 Predictive Maintenance Dataset</strong>.
          </p>
          <div class="alert alert-warn" style="margin-top:0.75rem;">
            <strong>Dataset Transparency:</strong> AI4I 2020 is a <strong>simulated synthetic industrial dataset</strong>. PredictX has <strong>not</strong> been validated on real factory machines or live industrial PLC telemetry.
          </div>
          <p class="text-sm muted" style="margin-bottom:0;">
            The FastAPI backend loads the pre-trained model artifact, computes failure probability via <code>predict_proba()</code>, and applies a classification threshold of <code>0.30</code> (30%) to return <code>prediction</code> (<code>0</code> or <code>1</code>) and <code>result</code>.
          </p>
        </div>

        <div class="card">
          <h3>Prototype Architecture &amp; Storage</h3>
          <p class="text-sm">
            The frontend is pure HTML, CSS, and vanilla JavaScript communicating directly with your FastAPI server at <code class="mono">${escapeHtml(
      CONFIG.API_BASE_URL
    )}</code>.
          </p>
          <ul class="text-sm" style="padding-left:1.2rem;color:var(--text-secondary);">
            <li><code>GET /</code> — Verifies backend availability.</li>
            <li><code>POST /predict</code> — Accepts exact 6-feature JSON and returns <code>failure_probability</code>, <code>prediction</code>, and <code>result</code>.</li>
            <li><strong>Local Prototype Storage:</strong> Registered machines, prototype session info, and prediction history are stored in browser <code>localStorage</code>—not a backend database or multi-user authentication system.</li>
          </ul>
        </div>
      </div>

      <div class="card" style="margin-top:1.25rem;">
        <div class="card-header">
          <h3>Exact 6 Model Input Features</h3>
          <span class="badge badge-info">JSON Schema Contract</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>JSON Key</th>
                <th>CSV Column Header</th>
                <th>Unit / Domain</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="mono">Type</td>
                <td class="mono">Type</td>
                <td class="mono">L, M, H</td>
                <td>Product/machine quality variant (Low 50%, Medium 30%, High 20% in AI4I).</td>
              </tr>
              <tr>
                <td class="mono">air_temperature</td>
                <td class="mono">Air temperature [K]</td>
                <td class="mono">Kelvin (K)</td>
                <td>Ambient air temperature around the machine (~295.3–304.5 K in dataset).</td>
              </tr>
              <tr>
                <td class="mono">process_temperature</td>
                <td class="mono">Process temperature [K]</td>
                <td class="mono">Kelvin (K)</td>
                <td>Internal operating process temperature (~305.7–313.8 K in dataset).</td>
              </tr>
              <tr>
                <td class="mono">rotational_speed</td>
                <td class="mono">Rotational speed [rpm]</td>
                <td class="mono">RPM</td>
                <td>Spindle/shaft rotational velocity (~1168–2886 rpm in dataset).</td>
              </tr>
              <tr>
                <td class="mono">torque</td>
                <td class="mono">Torque [Nm]</td>
                <td class="mono">Nm</td>
                <td>Mechanical torque load applied (~3.8–76.6 Nm in dataset).</td>
              </tr>
              <tr>
                <td class="mono">tool_wear</td>
                <td class="mono">Tool wear [min]</td>
                <td class="mono">Minutes (min)</td>
                <td>Cumulative tool wear duration (0–253 min in dataset).</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* -------------------- Modal Templates -------------------- */

  function renderModal() {
    if (!state.modal) {
      dom.modalRoot.classList.add("hide");
      dom.modalRoot.innerHTML = "";
      return;
    }

    let content = "";

    if (state.modal.type === "machine") {
      const m = getMachineById(state.modal.id);
      if (!m) {
        state.modal = null;
        dom.modalRoot.classList.add("hide");
        return;
      }
      const machinePreds = state.predictions
        .filter((p) => p.machineId === m.id)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      const latest = machinePreds[0] || null;
      const tier = getRiskTier(latest);

      content = `
        <div class="modal-card">
          <div class="modal-head">
            <div>
              <span class="badge badge-${tier.tone}">${escapeHtml(tier.label)}</span>
              <h3 id="modal-title" style="margin-top:0.5rem;">${escapeHtml(m.name)}</h3>
              <p class="muted text-xs" style="margin:0;">Registered ${escapeHtml(formatDateTime(m.createdAt))}</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal="true" aria-label="Close details">Close</button>
          </div>

          <div class="detail-list">
            <div class="mini-box">
              <div class="mini-box-label">Category</div>
              <div class="mini-box-val">${escapeHtml(m.category)}</div>
            </div>
            <div class="mini-box">
              <div class="mini-box-label">Location</div>
              <div class="mini-box-val">${m.location ? escapeHtml(m.location) : "Not specified"}</div>
            </div>
            <div class="mini-box">
              <div class="mini-box-label">Default AI4I Type</div>
              <div class="mini-box-val mono">${escapeHtml(m.defaultType)}</div>
            </div>
            <div class="mini-box">
              <div class="mini-box-label">Total Predictions</div>
              <div class="mini-box-val mono">${machinePreds.length}</div>
            </div>
          </div>

          ${latest
          ? `
                <div class="mini-box" style="margin-bottom:1rem;">
                  <div class="mini-box-label">Latest Prediction (${escapeHtml(formatDateTime(latest.createdAt))})</div>
                  <div class="mini-box-val">
                    ${escapeHtml(getPredictionDisplayLabel(latest.prediction))} ·
                    <span class="mono">${formatPercent(latest.failure_probability, 2)}</span>
                    (API: ${escapeHtml(latest.result)})
                  </div>
                </div>
              `
          : `<p class="muted text-sm">No predictions have been run for this machine yet.</p>`
        }

          <div class="btn-group">
            <button type="button" class="btn btn-sm" data-predict-machine="${escapeHtml(m.id)}">Run Prediction</button>
            <button type="button" class="btn btn-danger btn-sm" data-delete-machine="${escapeHtml(m.id)}">Remove Machine</button>
          </div>
        </div>
      `;
    } else if (state.modal.type === "prediction") {
      const p = state.predictions.find((item) => item.id === state.modal.id);
      if (!p) {
        state.modal = null;
        dom.modalRoot.classList.add("hide");
        return;
      }
      const tier = getRiskTier(p);
      content = `
        <div class="modal-card">
          <div class="modal-head">
            <div>
              <span class="badge badge-${tier.tone}">${escapeHtml(getPredictionDisplayLabel(p.prediction))}</span>
              <h3 id="modal-title" style="margin-top:0.5rem;">${escapeHtml(getMachineNameForRecord(p))}</h3>
              <p class="muted text-xs" style="margin:0;">${escapeHtml(formatDateTime(p.createdAt))} · ${escapeHtml(p.source)}</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal="true" aria-label="Close record">Close</button>
          </div>

          <div class="detail-list">
            <div class="mini-box">
              <div class="mini-box-label">Failure Probability</div>
              <div class="mini-box-val mono">${formatPercent(p.failure_probability, 2)}</div>
            </div>
            <div class="mini-box">
              <div class="mini-box-label">API Result (prediction=${p.prediction})</div>
              <div class="mini-box-val">${escapeHtml(p.result)}</div>
            </div>
            <div class="mini-box">
              <div class="mini-box-label">Machine Type (Type)</div>
              <div class="mini-box-val mono">${escapeHtml(p.inputs.Type)}</div>
            </div>
            <div class="mini-box">
              <div class="mini-box-label">Air Temperature</div>
              <div class="mini-box-val mono">${p.inputs.air_temperature} K</div>
            </div>
            <div class="mini-box">
              <div class="mini-box-label">Process Temperature</div>
              <div class="mini-box-val mono">${p.inputs.process_temperature} K</div>
            </div>
            <div class="mini-box">
              <div class="mini-box-label">Rotational Speed</div>
              <div class="mini-box-val mono">${p.inputs.rotational_speed} rpm</div>
            </div>
            <div class="mini-box">
              <div class="mini-box-label">Torque</div>
              <div class="mini-box-val mono">${p.inputs.torque} Nm</div>
            </div>
            <div class="mini-box">
              <div class="mini-box-label">Tool Wear</div>
              <div class="mini-box-val mono">${p.inputs.tool_wear} min</div>
            </div>
          </div>
        </div>
      `;
    }

    dom.modalRoot.innerHTML = content;
    dom.modalRoot.classList.remove("hide");
  }

  /* -------------------- Actions -------------------- */

  async function handleManualPredict(form) {
    if (state.isPredicting) return;

    const formData = new FormData(form);
    const raw = {
      Type: formData.get("Type"),
      air_temperature: formData.get("air_temperature"),
      process_temperature: formData.get("process_temperature"),
      rotational_speed: formData.get("rotational_speed"),
      torque: formData.get("torque"),
      tool_wear: formData.get("tool_wear"),
    };

    const check = validateAi4iPayload(raw);
    if (!check.valid) {
      state.predictionError = check.errors.join(" ");
      render();
      return;
    }

    const machine = getMachineById(state.selectedMachineId) || state.machines[0];
    if (!machine) {
      state.predictionError = "Please select a registered machine first.";
      render();
      return;
    }

    state.isPredicting = true;
    state.predictionError = "";
    render();

    try {
      const apiRes = await requestPrediction(check.payload);
      const record = {
        id: generateId("pred"),
        machineId: machine.id,
        machineName: machine.name,
        source: "Manual",
        createdAt: new Date().toISOString(),
        inputs: check.payload,
        failure_probability: apiRes.failure_probability,
        prediction: apiRes.prediction,
        result: apiRes.result,
      };
      state.predictions.unshift(record);
      persistPredictions();
      state.latestResult = record;
    } catch (err) {
      state.predictionError = err instanceof Error ? err.message : "Prediction request failed.";
    } finally {
      state.isPredicting = false;
      render();
    }
  }

  async function handleCsvFileSelected(file) {
    if (!file || state.csvUpload.inProgress) return;

    const machine = getMachineById(state.selectedMachineId) || state.machines[0];
    if (!machine) {
      state.csvUpload.headerError = "Select a registered machine before uploading CSV readings.";
      render();
      return;
    }

    let text;
    try {
      text = await file.text();
    } catch {
      state.csvUpload.headerError = "Unable to read the selected CSV file.";
      render();
      return;
    }

    const rows = parseCsv(text);
    if (rows.length < 2) {
      state.csvUpload.headerError = "The CSV file must include a header row and at least one data row.";
      render();
      return;
    }

    const headers = rows[0];
    const headerIndex = new Map();
    headers.forEach((h, idx) => {
      if (!headerIndex.has(h)) headerIndex.set(h, idx);
    });

    const missing = CONFIG.CSV_REQUIRED_COLUMNS.filter((col) => !headerIndex.has(col));
    if (missing.length > 0) {
      state.csvUpload.headerError = `Missing required AI4I 2020 column(s): ${missing.join(", ")}.`;
      render();
      return;
    }

    const dataRows = rows.slice(1);
    const controller = new AbortController();

    state.csvUpload = {
      inProgress: true,
      cancelled: false,
      fileName: file.name,
      total: dataRows.length,
      processed: 0,
      succeeded: 0,
      failed: 0,
      errors: [],
      results: [],
      headerError: "",
      controller,
    };
    render();

    for (let i = 0; i < dataRows.length; i++) {
      if (state.csvUpload.cancelled || controller.signal.aborted) {
        break;
      }

      const csvRowNumber = i + 2;
      const cells = dataRows[i];
      const raw = {
        Type: cells[headerIndex.get("Type")],
        air_temperature: cells[headerIndex.get("Air temperature [K]")],
        process_temperature: cells[headerIndex.get("Process temperature [K]")],
        rotational_speed: cells[headerIndex.get("Rotational speed [rpm]")],
        torque: cells[headerIndex.get("Torque [Nm]")],
        tool_wear: cells[headerIndex.get("Tool wear [min]")],
      };

      const check = validateAi4iPayload(raw);
      if (!check.valid) {
        state.csvUpload.failed += 1;
        state.csvUpload.processed += 1;
        state.csvUpload.errors.push(`Row ${csvRowNumber}: ${check.errors.join(" ")}`);
        render();
        continue;
      }

      try {
        const apiRes = await requestPrediction(check.payload, controller.signal);
        const record = {
          id: generateId("pred"),
          machineId: machine.id,
          machineName: machine.name,
          source: `CSV Row ${csvRowNumber}`,
          createdAt: new Date().toISOString(),
          inputs: check.payload,
          failure_probability: apiRes.failure_probability,
          prediction: apiRes.prediction,
          result: apiRes.result,
        };
        state.predictions.unshift(record);
        state.csvUpload.results.unshift(record);
        state.csvUpload.succeeded += 1;
      } catch (err) {
        state.csvUpload.failed += 1;
        const msg = err instanceof Error ? err.message : "API request failed.";
        state.csvUpload.errors.push(`Row ${csvRowNumber}: ${msg}`);
        if (state.csvUpload.cancelled) {
          state.csvUpload.processed += 1;
          break;
        }
      }

      state.csvUpload.processed += 1;
      persistPredictions();
      render();
    }

    state.csvUpload.inProgress = false;
    state.csvUpload.controller = null;
    persistPredictions();
    render();
  }

  function downloadSampleCsv() {
    const csvLines = [
      CONFIG.CSV_REQUIRED_COLUMNS.join(","),
      "M,298.1,308.6,1551,42.8,0",
      "L,298.2,308.7,1408,46.3,18",
      "H,298.8,309.2,1306,54.5,50",
      "L,303.5,312.8,1220,69.5,220",
      "M,301.2,310.6,2750,12.4,210",
    ];
    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "predictx_ai4i_sample.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  /* -------------------- Event Delegation (Single Bind) -------------------- */

  function setupGlobalEvents() {
    dom.brandHome.addEventListener("click", () => navigateTo("Home"));
    dom.apiStatusBtn.addEventListener("click", () => checkApiHealth());

    dom.menuToggle.addEventListener("click", () => {
      state.menuOpen = !state.menuOpen;
      renderHeader();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (state.modal) {
          state.modal = null;
          renderModal();
        } else if (state.menuOpen) {
          state.menuOpen = false;
          renderHeader();
        }
      }
    });

    document.addEventListener("click", (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;

      const navBtn = target.closest("[data-nav]");
      if (navBtn) {
        e.preventDefault();
        navigateTo(navBtn.getAttribute("data-nav"));
        return;
      }

      if (target.closest("#header-start-btn") || target.closest('[data-action="get-started"]')) {
        navigateTo("Dashboard");
        return;
      }

      if (target.closest("#logout-btn")) {
        state.session = null;
        persistSession();
        navigateTo("Home");
        return;
      }

      if (target.closest("#demo-session-btn")) {
        state.session = { name: "Demo Operator", email: "demo@predictx.local", isDemo: true };
        persistSession();
        navigateTo("Dashboard");
        return;
      }

      if (target.closest("#switch-auth-link")) {
        e.preventDefault();
        state.authMode = state.authMode === "login" ? "register" : "login";
        render();
        return;
      }

      if (target.closest("#add-starter-machines-btn")) {
        state.machines.push(
          {
            id: generateId("mch"),
            name: "CNC Spindle Unit 01",
            category: "CNC Milling Machine",
            location: "Plant A · Bay 1",
            defaultType: "M",
            createdAt: new Date().toISOString(),
          },
          {
            id: generateId("mch"),
            name: "Hydraulic Press 03",
            category: "Hydraulic Press",
            location: "Plant A · Bay 4",
            defaultType: "H",
            createdAt: new Date().toISOString(),
          }
        );
        state.selectedMachineId = state.machines[0].id;
        persistMachines();
        state.machineNotice = {
          tone: "ok",
          text: "Added 2 sample machine profiles. Run predictions on the Predict page to populate status.",
        };
        render();
        return;
      }

      const inspectMachineBtn = target.closest("[data-inspect-machine]");
      if (inspectMachineBtn) {
        state.modal = { type: "machine", id: inspectMachineBtn.getAttribute("data-inspect-machine") };
        renderModal();
        return;
      }

      const predictMachineBtn = target.closest("[data-predict-machine]");
      if (predictMachineBtn) {
        state.modal = null;
        navigateTo("Predict", {
          machineId: predictMachineBtn.getAttribute("data-predict-machine"),
          clearResult: true,
        });
        return;
      }

      const deleteMachineBtn = target.closest("[data-delete-machine]");
      if (deleteMachineBtn) {
        const id = deleteMachineBtn.getAttribute("data-delete-machine");
        const removed = getMachineById(id);
        state.machines = state.machines.filter((m) => m.id !== id);
        if (state.selectedMachineId === id) {
          state.selectedMachineId = state.machines[0]?.id || "";
        }
        if (state.modal && state.modal.type === "machine" && state.modal.id === id) {
          state.modal = null;
        }
        persistMachines();
        state.machineNotice = {
          tone: "info",
          text: `Removed machine "${removed ? removed.name : "selected"}". Existing history records remain archived.`,
        };
        render();
        return;
      }

      const tabBtn = target.closest("[data-predict-tab]");
      if (tabBtn) {
        if (state.isPredicting || state.csvUpload.inProgress) return;
        state.predictTab = tabBtn.getAttribute("data-predict-tab");
        state.predictionError = "";
        render();
        return;
      }

      if (target.closest("#fill-normal-btn")) {
        const form = document.getElementById("predict-form");
        if (form) {
          form.elements.Type.value = "M";
          form.elements.air_temperature.value = "298.1";
          form.elements.process_temperature.value = "308.6";
          form.elements.rotational_speed.value = "1551";
          form.elements.torque.value = "42.8";
          form.elements.tool_wear.value = "15";
        }
        return;
      }

      if (target.closest("#fill-stress-btn")) {
        const form = document.getElementById("predict-form");
        if (form) {
          form.elements.Type.value = "L";
          form.elements.air_temperature.value = "303.5";
          form.elements.process_temperature.value = "312.8";
          form.elements.rotational_speed.value = "1220";
          form.elements.torque.value = "69.5";
          form.elements.tool_wear.value = "220";
        }
        return;
      }

      if (target.closest("#download-sample-csv-btn")) {
        downloadSampleCsv();
        return;
      }

      if (target.closest("#cancel-csv-btn")) {
        if (state.csvUpload.inProgress && state.csvUpload.controller) {
          state.csvUpload.cancelled = true;
          state.csvUpload.controller.abort();
        }
        return;
      }

      const inspectPredBtn = target.closest("[data-inspect-pred]");
      if (inspectPredBtn) {
        state.modal = { type: "prediction", id: inspectPredBtn.getAttribute("data-inspect-pred") };
        renderModal();
        return;
      }

      if (target.closest("#clear-history-btn")) {
        if (window.confirm("Clear all locally saved prediction records? This cannot be undone.")) {
          state.predictions = [];
          state.latestResult = null;
          persistPredictions();
          render();
        }
        return;
      }

      if (target.closest("[data-close-modal]") || target === dom.modalRoot) {
        state.modal = null;
        renderModal();
      }
    });

    document.addEventListener("submit", (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;

      if (form.id === "auth-form") {
        e.preventDefault();
        if (!form.checkValidity()) {
          form.reportValidity();
          return;
        }
        const fd = new FormData(form);
        const email = String(fd.get("email") || "").trim();
        const name = String(fd.get("name") || "").trim() || email.split("@")[0] || "Operator";
        state.session = { name, email, isDemo: false };
        persistSession();
        navigateTo("Dashboard");
        return;
      }

      if (form.id === "add-machine-form") {
        e.preventDefault();
        const fd = new FormData(form);
        const name = String(fd.get("name") || "").trim();
        const category = String(fd.get("category") || "Other").trim();
        const location = String(fd.get("location") || "").trim();
        const defaultType = String(fd.get("defaultType") || "M").trim();

        if (!name || !location) {
          state.machineNotice = {
            tone: "bad",
            text: "Machine Name and Machine Location are both required.",
          };
          render();
          return;
        }

        const newMachine = {
          id: generateId("mch"),
          name,
          category,
          location,
          defaultType: ["L", "M", "H"].includes(defaultType) ? defaultType : "M",
          createdAt: new Date().toISOString(),
        };
        state.machines.push(newMachine);
        state.selectedMachineId = newMachine.id;
        persistMachines();
        state.machineNotice = {
          tone: "ok",
          text: `Registered "${name}" successfully.`,
        };
        render();
        return;
      }

      if (form.id === "predict-form") {
        e.preventDefault();
        handleManualPredict(form);
      }
    });

    document.addEventListener("change", (e) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;

      if (target.id === "predict-machine-select") {
        state.selectedMachineId = target.value;
        const m = getMachineById(state.selectedMachineId);
        const typeSelect = document.getElementById("input-type");
        if (m && typeSelect) {
          typeSelect.value = m.defaultType;
        }
        return;
      }

      if (target.id === "csv-file-input" && target instanceof HTMLInputElement) {
        const file = target.files && target.files[0];
        if (file) {
          handleCsvFileSelected(file);
        }
        return;
      }

      if (target.id === "hist-machine") {
        state.historyFilter.machineId = target.value;
        render();
        return;
      }
      if (target.id === "hist-outcome") {
        state.historyFilter.outcome = target.value;
        render();
        return;
      }
      if (target.id === "hist-sort") {
        state.historyFilter.sort = target.value;
        render();
        return;
      }
      if (target.id === "hist-type") {
        state.historyFilter.ai4iType = target.value;
        render();
      }
    });

    document.addEventListener("input", (e) => {
      const target = e.target;
      if (target instanceof HTMLInputElement && target.id === "hist-search") {
        const caret = target.selectionStart;
        state.historyFilter.search = target.value;
        render();
        const fresh = document.getElementById("hist-search");
        if (fresh) {
          fresh.focus();
          if (caret !== null) fresh.setSelectionRange(caret, caret);
        }
      }
    });
  }

  /* -------------------- Bootstrap -------------------- */

  setupGlobalEvents();
  render();
  checkApiHealth();
})();
