"""Pydantic schemas for authentication requests and responses."""

from datetime import datetime
import re
import uuid

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from core.languages import is_supported_language


def normalize_mobile_number(value: str) -> str:
    """Normalize a mobile number by stripping spaces, dashes, and parentheses."""
    cleaned = re.sub(r"[\s\-()]", "", value.strip())
    if cleaned.startswith("+"):
        digits = cleaned[1:]
        if not digits.isdigit() or not (10 <= len(digits) <= 15):
            raise ValueError("Enter a valid mobile number (10 to 15 digits).")
        return f"+{digits}"
    if not cleaned.isdigit() or not (10 <= len(cleaned) <= 15):
        raise ValueError("Enter a valid mobile number (10 to 15 digits).")
    return cleaned


class SignupRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    mobile_number: str = Field(..., min_length=10, max_length=20)
    email: EmailStr | None = None
    password: str = Field(..., min_length=8, max_length=128)
    preferred_language: str = Field(default="en-IN", max_length=10)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Name must be at least 2 characters.")
        return cleaned

    @field_validator("mobile_number")
    @classmethod
    def validate_mobile(cls, value: str) -> str:
        return normalize_mobile_number(value)

    @field_validator("email", mode="before")
    @classmethod
    def empty_email_to_none(cls, value: object) -> object:
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr | None) -> str | None:
        return str(value).strip().lower() if value is not None else None

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        if not any(ch.isalpha() for ch in value) or not any(
            ch.isdigit() for ch in value
        ):
            raise ValueError(
                "Password must contain at least one letter and one number."
            )
        return value

    @field_validator("preferred_language")
    @classmethod
    def validate_language(cls, value: str) -> str:
        if not is_supported_language(value):
            raise ValueError("Selected preferred language is not supported.")
        return value


class LoginRequest(BaseModel):
    mobile_number: str = Field(..., min_length=10, max_length=20)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("mobile_number")
    @classmethod
    def validate_mobile(cls, value: str) -> str:
        return normalize_mobile_number(value)


class UserPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    mobile_number: str
    email: str | None = None
    preferred_language: str
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserPublic
