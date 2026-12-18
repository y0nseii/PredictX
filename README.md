# PredictX – AI-Powered Predictive Maintenance
AI powered industrial machine faiure prediction prototype# PredictX – AI-Powered Predictive Maintenance

PredictX is a machine failure prediction prototype that uses machine learning to estimate the likelihood of industrial equipment failure based on machine operating conditions.

## Features

- Machine failure prediction using a trained machine learning model.
- Interactive dashboard.
- Manual machine-data input.
- CSV-based batch prediction.
- Prediction history and analytics.
- FastAPI backend integration.

## Dataset

This project uses the **AI4I 2020 Predictive Maintenance Dataset**.

The dataset is simulated and does not represent validation on actual factory machines.

## Machine Learning Approach

- Model: Random Forest
- Framework: Scikit-learn
- Classification threshold: 30%

### Evaluation Results

| Metric | Result |
|---|---:|
| Accuracy | 98.2% |
| Precision | 75% |
| Recall | 70.59% |
| F1-score | 72.73% |
| ROC-AUC | 0.9585 |
| PR-AUC | 0.7745 |

These results are based on a held-out test set from the dataset.

## Technology Stack

- Python
- Scikit-learn
- Pandas and NumPy
- FastAPI
- HTML, CSS and JavaScript

## Project Structure

```text
PredictX/
├── backend/
├── frontend/
├── dataset/
├── models/
├── notebook/
├── requirements.txt
├── README.md
└── .gitignore
```

## Running Locally

### 1. Install dependencies

```bash
pip install -r requirements.txt
```

### 2. Start the backend

From the project root:

```bash
python -m uvicorn backend.main:app --reload
```

Backend API: http://127.0.0.1:8000

API documentation: http://127.0.0.1:8000/docs

### 3. Start the frontend

Open a separate terminal:

```bash
cd frontend
python -m http.server 5500
```

Open http://127.0.0.1:5500 in your browser.

## Limitations

PredictX is an educational prototype. Its model was trained and evaluated using simulated AI4I 2020 data. It has not been validated on real industrial equipment.

Real-world deployment would require testing and validation using actual machine data.

## Future Scope

- Real-world industrial data integration.
- User authentication.
- Improved monitoring and analytics.
- Real-time predictive maintenance alerts.

## Acknowledgements

Dataset: AI4I 2020 Predictive Maintenance Dataset.
