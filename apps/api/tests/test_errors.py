from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from lorenzo_api.errors import register_error_handlers


async def test_unknown_route_returns_rfc9457_problem(client: AsyncClient) -> None:
    response = await client.get("/this-route-does-not-exist")

    assert response.status_code == 404
    assert response.headers["content-type"] == "application/problem+json"

    body = response.json()
    assert body["status"] == 404
    assert "type" in body
    assert "title" in body


async def test_an_exception_nobody_expected_does_not_say_what_it_was() -> None:
    app = FastAPI()
    register_error_handlers(app)

    @app.get("/boom")
    async def boom() -> None:
        raise RuntimeError("INSERT INTO entity (id) VALUES ('secret')")

    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/boom")

    assert response.status_code == 500
    assert response.headers["content-type"] == "application/problem+json"
    assert response.json()["detail"] == "Something went wrong on our side."
    assert "secret" not in response.text
