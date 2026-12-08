# Clara Campaigns

Newsletter and marketing tool of the Clara family — live at **campaigns.koodh.com**.

This repository is Clara Campaigns (from `Clara_Campaigns_Release`) with the new dark Clara design applied:
floating rail on the left, round top-bar controls, big page headings and the profile dock bottom right.

- `frontend/clara-palette.js` maps the Tailwind colour classes used in the pages to the dark Clara palette.
  Wrap anything that must stay light (email previews, the public subscribe page) in `className="light-scope"`.
- `frontend/src/components/AppLayout.js` holds the rail, top bar, dock and page heading.
- Backend (FastAPI) is unchanged.

## Security settings (backend environment)

| Variable | Needed | What it does |
| --- | --- | --- |
| `CORS_ORIGINS` | yes | Comma-separated frontend origins, e.g. `https://campaigns.koodh.com`. The app will not start with `*` or an empty value. |
| `ADMIN2_EMAIL`, `ADMIN2_PASSWORD` | first start only | Creates the admin account if it doesn't exist yet. An existing account is never changed. |
| `TRUSTED_PROXY_IPS` | behind a proxy | IPs of your own reverse proxy. Only then is `X-Forwarded-For` used for rate limits. |
| `ACCESS_TOKEN_HOURS` | no (12) | Session lifetime. |
| `ENABLE_API_DOCS` | no | Set to `1` to serve `/docs` and `/openapi.json`. Off by default. |

The session lives only in an httpOnly cookie with `SameSite=Lax`, so the API must be on the same site as the
frontend (for example `campaigns.koodh.com` and `campaigns.koodh.com/api`, or `api.koodh.com`).

## Tests

```bash
cd backend
pip install -r requirements.txt mongomock-motor
pytest tests/security          # runs in-process, no server or database needed
```

The older end-to-end tests in `backend/tests/` need a running server and only run with `CAMPAIGNS_LIVE_TESTS=1`
and `CAMPAIGNS_TEST_ADMIN_PASSWORD`. Never put passwords in code, tests or docs.
