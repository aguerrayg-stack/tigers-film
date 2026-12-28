"""Wait for the internet instead of failing: Wi-Fi drops in the middle of jobs that take an hour."""
from __future__ import annotations

import logging
import time

from supabase import Client

log = logging.getLogger("tigers_engine")
# By name, because which copy of httpx Supabase uses depends on its version
OFFLINE = ("ConnectError", "ConnectTimeout")
CUT_OFF = ("ReadTimeout", "ReadError", "WriteTimeout", "WriteError", "RemoteProtocolError")
TRIES = 8  # for requests that were cut off; being offline is waited out for as long as it takes


def _kind(e: Exception) -> str:
    return type(e).__name__


def dropped(e: Exception) -> bool:
    return _kind(e) in OFFLINE + CUT_OFF


def _safe_again(request) -> bool:
    """Whether sending it twice does no harm, when the first may have arrived. Adding rows isn't."""
    return (request.method != "POST" or "resolution=" in request.headers.get("prefer", "")
            or request.headers.get("x-upsert") == "true")


def wait_when_offline(db: Client) -> Client:
    """Make every database and storage request of this client wait out a lost connection."""
    for session in (db.postgrest.session, db.storage.session):
        session.send = _patient(session.send)
    return db


def _patient(send):
    def patient_send(request, *args, **kwargs):
        tries, began = 0, time.time()
        while True:
            try:
                response = send(request, *args, **kwargs)
                if tries:
                    log.info("Back online after %.0f s", time.time() - began)
                return response
            except Exception as e:
                tries += 1
                if not (_kind(e) in OFFLINE or (_kind(e) in CUT_OFF and _safe_again(request) and tries < TRIES)):
                    raise
                if tries == 1:
                    log.warning("No connection (%s); waiting for it to come back", e or _kind(e))
                time.sleep(min(30, 2 ** tries))
    return patient_send
