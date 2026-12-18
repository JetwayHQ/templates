from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from psycopg.rows import class_row
from pydantic import BaseModel, Field

from app.db import pool


@asynccontextmanager
async def lifespan(app: FastAPI):
    await pool.open()
    yield
    await pool.close()


app = FastAPI(title="Notes API", lifespan=lifespan)


class NoteIn(BaseModel):
    body: str = Field(min_length=1, max_length=500)


class Note(BaseModel):
    id: int
    body: str
    created_at: datetime


@app.get("/")
async def index():
    return {"message": "FastAPI and Postgres on Jetway", "docs": "/docs", "notes": "/notes"}


@app.get("/notes")
async def list_notes() -> list[Note]:
    async with pool.connection() as conn:
        cur = conn.cursor(row_factory=class_row(Note))
        await cur.execute("SELECT id, body, created_at FROM notes ORDER BY id DESC LIMIT 50")
        return await cur.fetchall()


@app.post("/notes", status_code=201)
async def create_note(note: NoteIn) -> Note:
    async with pool.connection() as conn:
        cur = conn.cursor(row_factory=class_row(Note))
        await cur.execute(
            "INSERT INTO notes (body) VALUES (%s) RETURNING id, body, created_at", (note.body,)
        )
        return await cur.fetchone()


@app.get("/notes/{note_id}")
async def get_note(note_id: int) -> Note:
    async with pool.connection() as conn:
        cur = conn.cursor(row_factory=class_row(Note))
        await cur.execute("SELECT id, body, created_at FROM notes WHERE id = %s", (note_id,))
        note = await cur.fetchone()
    if note is None:
        raise HTTPException(status_code=404, detail="Note not found")
    return note


# Jetway's health check: 200 while the app can reach Postgres.
@app.get("/health")
async def health():
    try:
        async with pool.connection(timeout=5) as conn:
            await conn.execute("SELECT 1")
    except Exception:
        return JSONResponse({"status": "database unreachable"}, status_code=503)
    return {"status": "ok"}
