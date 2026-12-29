"""Pydantic schemas for user profile, search, ICE config, and call signaling."""

from typing import Any, Literal
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

from core.languages import AUTO_DETECT_CODE, is_supported_language


class UserSearchItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    mobile_number: str
    preferred_language: str
    is_online: bool = False


class ProfileUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    preferred_language: str | None = Field(default=None, max_length=10)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Name must be at least 2 characters.")
        return cleaned

    @field_validator("preferred_language")
    @classmethod
    def validate_language(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not is_supported_language(value):
            raise ValueError("Selected preferred language is not supported.")
        return value


class IceServerConfig(BaseModel):
    urls: list[str]
    username: str | None = None
    credential: str | None = None


class IceServersResponse(BaseModel):
    ice_servers: list[IceServerConfig]


# Incoming client -> server WebSocket signaling messages.
class CallInviteMessage(BaseModel):
    type: Literal["call.invite"]
    callee_id: uuid.UUID
    translation_enabled: bool = False


class CallActionMessage(BaseModel):
    type: Literal["call.accept", "call.reject", "call.cancel", "call.end"]
    call_id: uuid.UUID


class CallTranslationConfigureMessage(BaseModel):
    type: Literal["call.translation.configure"]
    call_id: uuid.UUID
    enabled: bool | None = None
    spoken_language: str | None = None
    listening_language: str | None = None

    @field_validator("spoken_language")
    @classmethod
    def validate_spoken(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if value != AUTO_DETECT_CODE and not is_supported_language(value):
            raise ValueError("Unsupported spoken language code.")
        return value

    @field_validator("listening_language")
    @classmethod
    def validate_listening(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not is_supported_language(value):
            raise ValueError("Unsupported listening language code.")
        return value


class WebRTCSdpMessage(BaseModel):
    type: Literal["webrtc.offer", "webrtc.answer"]
    call_id: uuid.UUID
    data: dict[str, Any] = Field(..., description="RTCSessionDescriptionInit payload")


class WebRTCIceMessage(BaseModel):
    type: Literal["webrtc.ice"]
    call_id: uuid.UUID
    data: dict[str, Any] = Field(..., description="RTCIceCandidateInit payload")
