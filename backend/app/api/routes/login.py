from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

import jwt
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from fastapi.security import OAuth2PasswordRequestForm
from sqlmodel import col, delete, select

from app import crud
from app.api.deps import (
    CurrentUser,
    SessionDep,
    TokenDep,
    get_current_active_superuser,
)
from app.core import security
from app.core.config import settings
from app.models import Message, NewPassword, Token, TokenPayload, UserPublic, UserUpdate
from app.models.user import LogoutRequest, RevokedToken, get_datetime_utc
from app.utils import (
    generate_password_reset_token,
    generate_reset_password_email,
    send_email,
    verify_password_reset_token_payload,
)

router = APIRouter(tags=["login"])


@router.post("/login/access-token")
def login_access_token(
    session: SessionDep, form_data: Annotated[OAuth2PasswordRequestForm, Depends()]
) -> Token:
    """
    OAuth2 compatible token login, get an access token for future requests
    """
    user = crud.authenticate(
        session=session, email=form_data.username, password=form_data.password
    )
    if not user:
        raise HTTPException(status_code=400, detail="Incorrect email or password")
    elif not user.is_active:
        raise HTTPException(status_code=400, detail="Inactive user")
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    return Token(
        access_token=security.create_access_token(
            user.id,
            expires_delta=access_token_expires,
            token_version=user.token_version,
        )
    )


@router.post("/login/test-token", response_model=UserPublic)
def test_token(current_user: CurrentUser) -> Any:
    """
    Test access token
    """
    return current_user


@router.post("/login/logout", response_model=Message)
def logout_access_token(
    session: SessionDep,
    current_user: CurrentUser,
    token: TokenDep,
    body: LogoutRequest | None = None,
) -> Message:
    """Revoke current JWT (via JTI blacklist) or all active sessions (via token_version bump)."""
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[security.ALGORITHM])
    token_data = TokenPayload(**payload)
    now = get_datetime_utc()

    # Auto-prune already-expired blacklist entries
    session.exec(delete(RevokedToken).where(col(RevokedToken.expires_at) < now))

    if token_data.jti:
        existing = session.exec(
            select(RevokedToken).where(RevokedToken.jti == token_data.jti)
        ).first()
        if existing is None:
            exp_dt = (
                datetime.fromtimestamp(token_data.exp, tz=UTC)
                if token_data.exp
                else now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
            )
            session.add(
                RevokedToken(
                    jti=token_data.jti,
                    user_id=current_user.id,
                    expires_at=exp_dt,
                    revoked_at=now,
                )
            )

    if body and body.all_sessions:
        current_user.token_version += 1
        session.add(current_user)

    session.commit()
    return Message(
        message="All sessions revoked"
        if (body and body.all_sessions)
        else "Logged out and token revoked"
    )


@router.post("/password-recovery/{email}")
def recover_password(email: str, session: SessionDep) -> Message:
    """
    Password Recovery
    """
    user = crud.get_user_by_email(session=session, email=email)

    # Always return the same response to prevent email enumeration attacks
    # Only send email if user actually exists
    if user:
        password_reset_token = generate_password_reset_token(
            email=email, token_version=user.token_version
        )
        email_data = generate_reset_password_email(
            email_to=user.email, email=email, token=password_reset_token
        )
        send_email(
            email_to=user.email,
            subject=email_data.subject,
            html_content=email_data.html_content,
        )
    return Message(
        message="If that email is registered, we sent a password recovery link"
    )


@router.post("/reset-password/")
def reset_password(session: SessionDep, body: NewPassword) -> Message:
    """
    Reset password
    """
    payload = verify_password_reset_token_payload(token=body.token)
    if not payload:
        raise HTTPException(status_code=400, detail="Invalid token")
    email, token_version = payload
    user = crud.get_user_by_email(session=session, email=email)
    if not user or user.token_version != token_version:
        # Don't reveal whether user exists or token was already consumed
        raise HTTPException(status_code=400, detail="Invalid token")
    elif not user.is_active:
        raise HTTPException(status_code=400, detail="Inactive user")
    user_in_update = UserUpdate(password=body.new_password)
    crud.update_user(
        session=session,
        db_user=user,
        user_in=user_in_update,
    )
    return Message(message="Password updated successfully")


@router.post(
    "/password-recovery-html-content/{email}",
    dependencies=[Depends(get_current_active_superuser)],
    response_class=HTMLResponse,
)
def recover_password_html_content(email: str, session: SessionDep) -> Any:
    """
    HTML Content for Password Recovery
    """
    user = crud.get_user_by_email(session=session, email=email)

    if not user:
        raise HTTPException(
            status_code=404,
            detail="The user with this username does not exist in the system.",
        )
    password_reset_token = generate_password_reset_token(
        email=email, token_version=user.token_version
    )
    email_data = generate_reset_password_email(
        email_to=user.email, email=email, token=password_reset_token
    )

    return HTMLResponse(
        content=email_data.html_content, headers={"subject:": email_data.subject}
    )
