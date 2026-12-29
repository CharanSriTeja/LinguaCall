"""HTTP-level authentication controllers and FastAPI auth dependency."""

from fastapi import Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from core.security import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    COOKIE_NAME,
    COOKIE_SAMESITE,
    COOKIE_SECURE,
    create_access_token,
    decode_access_token,
)
from database import get_db
from models.user import User
from schemas.auth_schema import LoginRequest, SignupRequest, TokenResponse, UserPublic
from services.auth_service import (
    DuplicateUserError,
    authenticate_user,
    create_user,
    get_user_by_id,
)

_bearer_scheme = HTTPBearer(auto_error=False)


async def signup_controller(
    payload: SignupRequest,
    db: AsyncSession,
) -> UserPublic:
    """Register a new user account and return public user data."""
    try:
        user = await create_user(db, payload)
    except DuplicateUserError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        ) from exc

    return UserPublic.model_validate(user)


async def login_controller(
    payload: LoginRequest,
    response: Response,
    db: AsyncSession,
) -> TokenResponse:
    """Authenticate by mobile number + password, set HttpOnly cookie, return JWT."""
    user = await authenticate_user(db, payload.mobile_number, payload.password)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid mobile number or password.",
        )

    access_token = create_access_token(user.id)

    response.set_cookie(
        key=COOKIE_NAME,
        value=access_token,
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite=COOKIE_SAMESITE,  # type: ignore[arg-type]
        path="/",
    )

    return TokenResponse(
        access_token=access_token,
        user=UserPublic.model_validate(user),
    )


async def logout_controller(response: Response) -> dict[str, str]:
    """Clear the authentication cookie."""
    response.delete_cookie(
        key=COOKIE_NAME,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite=COOKIE_SAMESITE,  # type: ignore[arg-type]
        path="/",
    )
    return {"message": "Signed out successfully."}


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Resolve the authenticated user from a Bearer token or HttpOnly cookie."""
    token: str | None = None

    if credentials is not None and credentials.scheme.lower() == "bearer":
        token = credentials.credentials
    else:
        token = request.cookies.get(COOKIE_NAME)

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        user_id = decode_access_token(token)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user = await get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return user
