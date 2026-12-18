# PredictX Frontend

Industrial AI predictive maintenance frontend built with plain HTML, CSS, and vanilla JavaScript (no build step or framework dependencies), connected to the PredictX FastAPI Random Forest backend.

## Files

- `index.html`: Responsive application shell, header, navigation, main container, footer, and modal container.
- `css/styles.css`: Dark navy & midnight blue industrial AI SaaS styling with electric blue/cyan accents, glassmorphic cards, and responsive layouts (`360px` to `1440px+`).
- `js/config.js`: Centralized API endpoint configuration (`API_BASE_URL`), AI4I 2020 feature bounds, and required CSV column definitions.
- `js/app.js`: Single-page routing (`Home`, `Dashboard`, `Machines`, `Predict`, `Analytics`, `History`, `About`), prototype `localStorage` persistence, real `fetch()` integration with `GET /` and `POST /predict`, row-by-row CSV validation & scoring, SVG analytics charts, and searchable/sortable history.

## Running the Backend

From the `PredictX` backend project directory:

```powershell
.\.venv\Scripts\uvicorn.exe backend.main:app --host 127.0.0.1 --port 8000
```

## Running the Frontend

Because the FastAPI backend uses port `8000`, serve this frontend folder on port `5500` (allowed in `backend/main.py` CORS origins):

```powershell
python -m http.server 5500
```

Then open `http://127.0.0.1:5500` in your browser.

## Notes & Prototype Boundaries

- **AI4I 2020 Model Inputs**: All predictions send the exact 6 AI4I 2020 features (`Type`, `air_temperature`, `process_temperature`, `rotational_speed`, `torque`, `tool_wear`) to `POST /predict`.
- **Simulated Dataset**: The underlying Random Forest model was trained on the AI4I 2020 simulated industrial dataset and has not been validated on real factory machines.
- **Local Storage Prototype**: Sign-in is a frontend prototype session only. Registered machines and prediction history are stored in browser `localStorage`, not a backend database.
