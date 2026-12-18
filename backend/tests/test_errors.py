import pytest
from fastapi.testclient import TestClient

from metups import errors
from metups.api.app import create_app


@pytest.mark.parametrize(
    "exc, status",
    [(errors.NotFound, 404), (errors.InvalidAudio, 422), (errors.TooLarge, 413), (errors.Gone, 410), (errors.ServiceUnavailable, 503), (errors.LLMUnavailable, 503), (errors.LLMError, 502), (errors.Forbidden, 403), (errors.Conflict, 409), (errors.Unauthenticated, 401), (errors.TooManyRequests, 429), (errors.InvalidInput, 422)],
)
def test_domain_errors_map_to_http_status(exc, status):
    app = create_app()

    @app.get("/boom")
    def boom():
        raise exc("pesan jelas")

    r = TestClient(app).get("/boom")
    assert r.status_code == status and r.json() == {"detail": "pesan jelas"}
