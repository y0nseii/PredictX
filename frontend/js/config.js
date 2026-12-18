/**
 * PredictX API and AI4I 2020 Dataset Configuration
 * Update API_BASE_URL below (or set window.PREDICTX_API_URL) to target a different FastAPI server.
 */
window.PREDICTX_CONFIG = Object.freeze({
  API_BASE_URL: window.PREDICTX_API_URL || "http://127.0.0.1:8000",
  ENDPOINTS: Object.freeze({
    HEALTH: "/",
    PREDICT: "/predict",
  }),
  REQUEST_TIMEOUT_MS: 12000,
  STORAGE_KEYS: Object.freeze({
    SESSION: "predictx_prototype_session_v1",
    MACHINES: "predictx_machines_v1",
    PREDICTIONS: "predictx_predictions_v1",
  }),
  AI4I_FEATURE_BOUNDS: Object.freeze({
    Type: ["L", "M", "H"],
    air_temperature: { min: 250, max: 400, typicalMin: 295.3, typicalMax: 304.5, unit: "K" },
    process_temperature: { min: 250, max: 450, typicalMin: 305.7, typicalMax: 313.8, unit: "K" },
    rotational_speed: { min: 0, max: 10000, typicalMin: 1168, typicalMax: 2886, unit: "rpm" },
    torque: { min: 0, max: 500, typicalMin: 3.8, typicalMax: 76.6, unit: "Nm" },
    tool_wear: { min: 0, max: 1000, typicalMin: 0, typicalMax: 253, unit: "min" },
  }),
  CSV_REQUIRED_COLUMNS: Object.freeze([
    "Type",
    "Air temperature [K]",
    "Process temperature [K]",
    "Rotational speed [rpm]",
    "Torque [Nm]",
    "Tool wear [min]",
  ]),
  // Backend threshold in backend/main.py is probability >= 0.3 for prediction = 1.
  RISK_BANDS: Object.freeze({
    ATTENTION_MIN_PROB: 0.15,
    FAILURE_THRESHOLD_PROB: 0.30,
  }),
});
