"""Password hashing (Argon2) and JWT token utilities."""

from datetime import datetime, timedelta, timezone
import os
import uuid

from dotenv import load_dotenv
import jwt
from jwt.exceptions import InvalidTokenError
from pwdlib import PasswordHash

load_dotenv()

_password_hash = PasswordHash.recommended()

JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "60"))
COOKIE_NAME = "access_token"
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
COOKIE_SAMESITE = os.getenv("COOKIE_SAMESITE", "lax")


def _get_jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET_KEY", "").strip()
    if not secret:
        raise RuntimeError(
            "JWT_SECRET_KEY is not set. Add a strong random secret to server/.env."
        )
    return secret


def hash_password(password: str) -> str:
    """Hash a plain-text password with Argon2."""
    return _password_hash.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plain-text password against an Argon2 hash."""
    return _password_hash.verify(plain_password, password_hash)


def create_access_token(
    user_id: uuid.UUID,
    expires_delta: timedelta | None = None,
) -> str:
    """Create a signed JWT containing the user's UUID as ``sub``."""
    expire_at = datetime.now(timezone.utc) + (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    payload = {
        "sub": str(user_id),
        "exp": expire_at,
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(payload, _get_jwt_secret(), algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> uuid.UUID:
    """Validate a JWT and return the user UUID stored in ``sub``.

    Raises:
        ValueError: If the token is invalid, expired, or has a malformed subject.
    """
    try:
        payload = jwt.decode(
            token,
            _get_jwt_secret(),
            algorithms=[JWT_ALGORITHM],
        )
    except InvalidTokenError as exc:
        raise ValueError("Invalid or expired access token.") from exc

    subject = payload.get("sub")
    if not isinstance(subject, str):
        raise ValueError("Token subject is missing.")

    try:
        return uuid.UUID(subject)
    except ValueError as exc:
        raise ValueError("Token subject is not a valid UUID.") from exc
