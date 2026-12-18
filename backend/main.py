
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import pandas as pd
import joblib

# Create the FastAPI application
app = FastAPI(title="PredictX API")

# Allow requests from explicit local frontend development origins
ALLOWED_ORIGINS = [
    "http://127.0.0.1:5500",
    "http://localhost:5500",
    "http://127.0.0.1:5501",
    "http://localhost:5501",
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:8080",
    "http://localhost:8080",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)

# Load our trained AI model
model = joblib.load("models/predictx_model.pkl")

# Define the sensor readings we expect
class MachineData(BaseModel):
    Type: str
    air_temperature: float
    process_temperature: float
    rotational_speed: float
    torque: float
    tool_wear: float

# Homepage
@app.get("/")
def home():
    return {
        "message": "Welcome to PredictX!",
        "status": "Backend is working!"
    }

# Prediction endpoint
@app.post("/predict")
def predict(data: MachineData):

    input_data = pd.DataFrame([{
        "Type": data.Type,
        "Air temperature [K]": data.air_temperature,
        "Process temperature [K]": data.process_temperature,
        "Rotational speed [rpm]": data.rotational_speed,
        "Torque [Nm]": data.torque,
        "Tool wear [min]": data.tool_wear
    }])

    probability = model.predict_proba(input_data)[0][1]

    prediction = int(probability >= 0.3)

    return {
        "failure_probability": round(float(probability), 4),
        "prediction": prediction,
        "result": "Failure likely" if prediction == 1 else "Normal operation"
    }
