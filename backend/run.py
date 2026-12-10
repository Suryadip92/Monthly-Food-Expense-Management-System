"""Convenience launcher: `python backend/main.py` runs the API server."""

from __future__ import annotations

import uvicorn


if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
