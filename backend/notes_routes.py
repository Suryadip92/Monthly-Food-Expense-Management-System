"""FastAPI routes for FoodLedger global shared notes."""

from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .database import get_db
from .models import SharedNote
from .schemas import DeleteHistoryRequest, MessageResponse, SharedNoteCreateRequest, SharedNoteOut, SharedNoteUpdateRequest
from .password_utils import require_password_if_configured

router = APIRouter(prefix="/api/notes", tags=["notes"])


def _note_to_out(note: SharedNote) -> SharedNoteOut:
    return SharedNoteOut(
        id=note.id,
        title=note.title,
        content=note.content or "",
        created_at=note.created_at,
        updated_at=note.updated_at,
    )


def _next_untitled_title(db: Session) -> str:
    # Global naming based on existing Untitled N titles.
    rows = db.execute(select(SharedNote.title)).scalars().all()
    used: set[int] = set()
    for t in rows:
        if not t:
            continue
        name = t.strip()
        lower = name.lower()
        if lower.startswith("untitled"):
            suffix = name[len("untitled"):].strip()
            if suffix.isdigit():
                used.add(int(suffix))
    n = 1
    while n in used:
        n += 1
    return f"Untitled {n}"


@router.get("", response_model=list[SharedNoteOut])
def list_notes(db: Session = Depends(get_db)) -> list[SharedNoteOut]:
    notes = db.execute(select(SharedNote).order_by(SharedNote.updated_at.desc(), SharedNote.id.desc())).scalars().all()
    return [_note_to_out(n) for n in notes]


@router.post("", response_model=SharedNoteOut, status_code=201)
def create_note(payload: SharedNoteCreateRequest, db: Session = Depends(get_db)) -> SharedNoteOut:
    title = (payload.title or "").strip() or _next_untitled_title(db)
    note = SharedNote(title=title, content=payload.content or "")
    db.add(note)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Could not create note")
    except Exception:
        db.rollback()
        raise
    db.refresh(note)
    return _note_to_out(note)


@router.get("/{note_id}", response_model=SharedNoteOut)
def get_note(note_id: int, db: Session = Depends(get_db)) -> SharedNoteOut:
    note = db.get(SharedNote, note_id)
    if note is None:
        raise HTTPException(status_code=404, detail="Note not found")
    return _note_to_out(note)


@router.put("/{note_id}", response_model=SharedNoteOut)
def update_note(note_id: int, payload: SharedNoteUpdateRequest, db: Session = Depends(get_db)) -> SharedNoteOut:
    note = db.get(SharedNote, note_id)
    if note is None:
        raise HTTPException(status_code=404, detail="Note not found")
    note.title = payload.title.strip()
    note.content = payload.content or ""
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="Could not update note")
    except Exception:
        db.rollback()
        raise
    db.refresh(note)
    return _note_to_out(note)


@router.delete("/{note_id}", response_model=MessageResponse)
def delete_note(
    note_id: int,
    payload: DeleteHistoryRequest | None = Body(default=None),
    db: Session = Depends(get_db),
) -> MessageResponse:
    require_password_if_configured(db, (payload.password if payload else None))
    note = db.get(SharedNote, note_id)
    if note is None:
        raise HTTPException(status_code=404, detail="Note not found")
    db.delete(note)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return MessageResponse(message="Note deleted")
