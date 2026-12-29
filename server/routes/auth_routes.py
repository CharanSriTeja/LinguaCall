"""Authentication API routes."""

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from controllers.auth_controller import (
    get_current_user,
    login_controller,
    logout_controller,
    signup_controller,
)
from database import get_db
from models.user import User
from schemas.auth_schema import LoginRequest, SignupRequest, TokenResponse, UserPublic

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post(
    "/signup",
    response_model=UserPublic,
    status_code=status.HTTP_201_CREATED,
)
async def signup(
    payload: SignupRequest,
    db: AsyncSession = Depends(get_db),
) -> UserPublic:
    return await signup_controller(payload, db)


@router.post("/login", response_model=TokenResponse)
async def login(
    payload: LoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    return await login_controller(payload, response, db)


@router.post("/logout")
async def logout(response: Response) -> dict[str, str]:
    return await logout_controller(response)


@router.get("/me", response_model=UserPublic)
async def me(current_user: User = Depends(get_current_user)) -> UserPublic:
    return UserPublic.model_validate(current_user)
