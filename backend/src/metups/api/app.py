from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from metups import __version__, errors
from metups.i18n import parse_accept_language, translate_message
from metups.api.routers import action_items, admin, audio, auth, chat, health, meetings, privacy, status, users, voice
from metups.security.ratelimit import LoginRateLimiter

_STATUS = {
    errors.NotFound: 404,
    errors.InvalidAudio: 422,
    errors.Forbidden: 403,
    errors.Conflict: 409,
    errors.Unauthenticated: 401,
    errors.TooManyRequests: 429,
    errors.InvalidInput: 422,
    errors.TooLarge: 413,
    errors.Gone: 410,
    errors.ServiceUnavailable: 503,
    errors.LLMUnavailable: 503,
    errors.LLMError: 502,
}


def create_app() -> FastAPI:
    app = FastAPI(title="Metups", version=__version__)

    def _handler(code: int):
        async def handle(request: Request, exc: errors.MetupsError) -> JSONResponse:
            locale = parse_accept_language(request.headers.get("accept-language"))
            return JSONResponse({"detail": translate_message(exc.message_id, exc.params, locale)}, status_code=code)

        return handle

    for exc_type, code in _STATUS.items():
        app.add_exception_handler(exc_type, _handler(code))

    app.state.login_limiter = LoginRateLimiter()
    for router in (health.router, auth.router, users.router, admin.router, meetings.router, audio.router, status.router, voice.router, privacy.router, action_items.router, chat.router):
        app.include_router(router, prefix="/api")
    return app
