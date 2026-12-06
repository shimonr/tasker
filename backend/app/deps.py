import ipaddress

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from . import auth, crud, database, models

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/token")


def get_db():
    db = database.SessionLocal()
    try:
        yield db
    finally:
        db.close()


def client_ip(request: Request) -> str:
    """The caller's address. Behind nginx the direct peer is the proxy (a private, loopback or link-local address),
    and X-Real-IP holds the real client. From any other peer that header is ignored, so it cannot be spoofed."""
    peer = request.client.host if request.client else "unknown"
    try:
        address = ipaddress.ip_address(peer)
        if address.is_private or address.is_loopback or address.is_link_local:
            return str(ipaddress.ip_address(request.headers.get("x-real-ip", "").strip()))
    except ValueError:  # the peer is not an IP (a test client) or X-Real-IP is missing or not an address
        pass
    return peer


def get_current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)) -> models.User:
    credentials_error = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = auth.decode_token(token, "access")
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise credentials_error
    user = crud.get_user(db, user_id)
    if user is None or payload.get("ver") != user.token_version:
        raise credentials_error
    return user


def require_role(role: models.UserRole):
    def role_checker(current_user: models.User = Depends(get_current_user)) -> models.User:
        if current_user.role != role:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Operation not permitted")
        return current_user

    return role_checker
