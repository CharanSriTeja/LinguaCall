import os

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routes.auth_routes import router as auth_router
from routes.call_routes import router as call_router
from routes.language_routes import router as language_router
from routes.user_routes import router as user_router
from routes.voice_routes import router as voice_router

load_dotenv()

app = FastAPI(title="LinguaCall API")

cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "https://linguacall.amplify.app, http://localhost:5173,http://127.0.0.1:5173, https://distributions-mechanism-sends-quickly.trycloudflare.com",
    ).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health_check():
    return {"status": "ok"}


app.include_router(auth_router)
app.include_router(language_router)
app.include_router(user_router)
app.include_router(voice_router)
app.include_router(call_router)
