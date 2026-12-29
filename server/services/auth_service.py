"""Database operations for user registration, login, and retrieval."""

import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from core.security import hash_password, verify_password
from models.user import User
from schemas.auth_schema import SignupRequest


class DuplicateUserError(Exception):
    """Raised when registering with a mobile number or email already in use."""


async def get_user_by_id(
    db: AsyncSession,
    user_id: uuid.UUID,
) -> User | None:
    """Return the user matching ``user_id``, or ``None``."""
    result = await db.execute(select(User).where(User.id == user_id))
    return result.scalar_one_or_none()


async def get_user_by_mobile(
    db: AsyncSession,
    mobile_number: str,
) -> User | None:
    """Return the user matching ``mobile_number``, or ``None``."""
    result = await db.execute(
        select(User).where(User.mobile_number == mobile_number)
    )
    return result.scalar_one_or_none()


async def get_user_by_email(
    db: AsyncSession,
    email: str,
) -> User | None:
    """Return the user matching ``email``, or ``None``."""
    result = await db.execute(select(User).where(User.email == email))
    return result.scalar_one_or_none()


async def create_user(db: AsyncSession, data: SignupRequest) -> User:
    """Create a new user with an Argon2-hashed password.

    Raises:
        DuplicateUserError: If the mobile number or optional email already exists.
    """
    if await get_user_by_mobile(db, data.mobile_number) is not None:
        raise DuplicateUserError("An account with this mobile number already exists.")

    if data.email is not None and await get_user_by_email(db, data.email) is not None:
        raise DuplicateUserError("An account with this email already exists.")

    user = User(
        name=data.name,
        mobile_number=data.mobile_number,
        email=data.email,
        password_hash=hash_password(data.password),
        preferred_language=data.preferred_language,
    )
    db.add(user)

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise DuplicateUserError(
            "An account with this mobile number or email already exists."
        ) from exc

    await db.refresh(user)
    return user


async def authenticate_user(
    db: AsyncSession,
    mobile_number: str,
    password: str,
) -> User | None:
    """Verify credentials by mobile number and return the user if valid."""
    user = await get_user_by_mobile(db, mobile_number)
    if user is None:
        return None
    if not verify_password(password, user.password_hash):
        return None
    return user
