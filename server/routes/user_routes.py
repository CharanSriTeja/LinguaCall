"""Authenticated user directory, search, and profile routes."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from controllers.auth_controller import get_current_user
from controllers.call_controller import search_users
from database import get_db
from models.user import User
from schemas.auth_schema import UserPublic
from schemas.call_schema import ProfileUpdateRequest, UserSearchItem

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("/search", response_model=list[UserSearchItem])
async def search(
    q: str = Query(default="", max_length=100),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[UserSearchItem]:
    return await search_users(query=q, current_user_id=current_user.id, db=db)


@router.get("/profile", response_model=UserPublic)
async def get_profile(
    current_user: User = Depends(get_current_user),
) -> UserPublic:
    return UserPublic.model_validate(current_user)


@router.patch("/profile", response_model=UserPublic)
async def update_profile(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserPublic:
    if payload.name is None and payload.preferred_language is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide at least one field to update.",
        )

    if payload.name is not None:
        current_user.name = payload.name
    if payload.preferred_language is not None:
        current_user.preferred_language = payload.preferred_language

    await db.commit()
    await db.refresh(current_user)
    return UserPublic.model_validate(current_user)
