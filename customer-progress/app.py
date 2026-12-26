// Simple FastAPI server for customer progress API
from fastapi import FastAPI
from fastapi.responses import JSONResponse
import json
import os

app = FastAPI()

DATA_PATH = os.path.join(os.path.dirname(__file__), "data.json")

@app.get("/api/progress")
async def get_progress():
    try:
        with open(DATA_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        return JSONResponse(content=data)
    except Exception as e:
        return JSONResponse(content={"error": str(e)}, status_code=500)

# To run: uvicorn app:app --reload
