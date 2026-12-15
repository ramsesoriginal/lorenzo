# Rate-limiting the invite-link endpoints

[ADR 0092](../adr/0092-campaign-invite-links.md) adds two routes that anyone on the internet can call: `GET /invites/{token}` (a public preview) and `POST /invites/{token}/redeem`. This project has no rate limiter of its own to lean on ([ADR 0008](../adr/0008-deferred-taskiq-and-fastapi-limiter.md) deferred one because it needs Redis), so the protection is two layers, and **only one of them is real**.

> **Status: the edge rule is not in place; it is deferred until the project goes live.** The API already answers on its public `*.run.app` address, so today the invite routes run on the in-process backstop alone, which is accepted while the project is pre-production and being tested. The rule needs a domain of the project's own to proxy through Cloudflare, or a load balancer in front of Cloud Run for Cloud Armor, and both are a purchase. **It must be in place before the API is used in production.** The backstop alone is not enough for that: every Cloud Run instance keeps its own buckets, so it only limits each instance separately, and a determined caller simply gets spread across instances. See the addendum to [ADR 0171](../adr/0171-account-hub-campaign-invite-links.md#addendum-2026-10-04-the-edge-rule-is-deferred-to-go-live).

## The two layers

| Layer | What it is | Where it lives | What it protects against |
| --- | --- | --- | --- |
| **Edge rule** (the control) | A rate-limit rule on `/invites/*`, enforced before a request reaches the API | Cloudflare or Cloud Armor, configured by hand | Floods, probing, cost. Works across every instance. |
| **In-process backstop** | A per-instance token bucket keyed by client address, returning `429` + `Retry-After` | `apps/api` (`rate_limit.py`) | One client hammering one instance, and an absent or misconfigured edge rule |

Tokens themselves are 256 random bits, so guessing one is infeasible whatever the limits are; the limits exist for flooding and for spotting probes, not for making guessing hard.

## 1. The edge rule (do this before going live)

Pick whichever fits how the API is actually reached. **Neither has been run against a live account**, so treat the exact flags and field names as a starting point to check against the current vendor documentation, and verify the result with the test at the end.

### Cloudflare (a Cloudflare-proxied hostname in front of the API)

*Security → WAF → Rate limiting rules → Create rule*:

- **If incoming requests match:** custom expression `starts_with(http.request.uri.path, "/invites/")`
- **Characteristics:** IP
- **Requests / period:** start around 30 per minute per IP, and check which periods your plan permits (lower plans allow only some)
- **Action:** Block (or Managed Challenge), for a short duration such as a minute

### Cloud Armor (an external HTTP(S) load balancer in front of Cloud Run)

```bash
gcloud compute security-policies rules create 1000 \
  --security-policy=lorenzo-api-policy \
  --expression="request.path.matches('/invites/.*')" \
  --action=rate-based-ban \
  --rate-limit-threshold-count=30 \
  --rate-limit-threshold-interval-sec=60 \
  --ban-duration-sec=300 \
  --conform-action=allow \
  --exceed-action=deny-429 \
  --enforce-on-key=IP
```

### The caveat that matters: the direct URL

A Cloud Run service is reachable at its own `*.run.app` address as well as at any hostname you front it with. **An edge rule only protects traffic that goes through the edge.** If the direct address stays open, an attacker can skip the rule entirely and only the in-process backstop remains. Either restrict Cloud Run's ingress so it only accepts traffic from the load balancer, or accept that the direct address is protected by the backstop alone and keep the feature's own limits (short expiry, revocation) as your containment.

## 2. The in-process backstop

Configured by environment variables on the API:

| Variable | Default | Meaning |
| --- | --- | --- |
| `INVITE_RATE_LIMIT_PER_MINUTE` | `30` | Requests per client per minute, per instance, across both routes. `0` disables the backstop. |
| `INVITE_RATE_LIMIT_TRUSTED_PROXY_HOPS` | `0` | How many reverse proxies in front of the API can be trusted. |

**`INVITE_RATE_LIMIT_TRUSTED_PROXY_HOPS` is the setting that goes wrong.** Behind Cloud Run every request arrives from Google's front end, so at `0` every caller looks like the same address and **all users share one bucket**: the backstop then throttles the feature for everyone at once. `.github/workflows/deploy-api.yml` sets it to `1`, which keys the limiter on the rightmost `X-Forwarded-For` entry, the address the front end actually saw. Anything to its left is written by the client and is deliberately ignored, or a caller could dodge the limit by rotating a fake header.

If you put a CDN such as Cloudflare in front of Cloud Run, there are then two trusted hops and this must become `2`. Confirm the value against a real request's `X-Forwarded-For` before relying on it; a wrong value fails toward the shared bucket, not toward being open.

## 3. Verify it works

From one machine, well past the limit:

```bash
for i in $(seq 1 60); do
  curl -s -o /dev/null -w "%{http_code}\n" "https://your-api.example/invites/not-a-real-token"
done | sort | uniq -c
```

You should see `404` for the first requests, then `429`. To tell **which layer** answered, look at the response: the edge rule answers before the API, so the API's own logs will not contain the rejected requests, whereas the backstop's `429` carries a `Retry-After` header and a problem-details body (`"type": "too-many-requests"`).

## 4. Watching for probes

The API never logs a token (`tests/test_invite_token_redaction.py` fails if one appears in a span or a log line), but it does log every rejected attempt and every throttled one, against the client address:

- `invite_link_rejected`: an unknown, expired, revoked or exhausted token (the response is identical for all four, on purpose)
- `invite_rate_limited`: the backstop refused a request

A spike of `invite_link_rejected` from one address is a probe. Filter Cloud Logging on the event name and group by `source`, then tighten the edge rule.

## Discover and the copy of a public repository

[RFC 0038](../rfcs/0038-public-repositories-and-discovery.md) §8 adds routes of the same kind: they need a signed-in user, and each is cheap to call in a loop. They go on the same edge rule set, so there is one place to configure. Do this before the API is used in production and before public repositories are switched on ([Going public](public-launch.md)).

| Routes | What they are | A starting limit (per IP) |
| --- | --- | --- |
| `/discover/*` | The listing, its facets and a storefront | 120 per minute |
| `GET /repositories/{id}/...` (profile, cover, releases, entities, stat groups, dependencies, preview and an entry with its pictures) | A visitor reading a public repository | 120 per minute, with the line above |
| `GET /tenants/{id}/repositories/{id}/copy-plan` and `POST /tenants/{id}/repositories/{id}/copy` | A library planning and making a copy | 10 per minute |

The numbers are a starting point to adjust after watching real traffic, not measured values, and the same caveat as above applies: check the exact field names against the vendor's documentation.

Cloudflare, two rules (*Security → WAF → Rate limiting rules*):

- **Reading:** expression `starts_with(http.request.uri.path, "/discover/") or starts_with(http.request.uri.path, "/repositories/")`, characteristics IP, 120 requests per minute, block for a minute.
- **Copying:** expression `http.request.uri.path matches "^/tenants/[^/]+/repositories/[^/]+/(copy|copy-plan)$"`, characteristics IP, 10 requests per minute, block for a minute.

Cloud Armor takes the same two expressions in `request.path.matches(...)` form, with the same thresholds, as in the example above.

The in-process backstop covers the invite routes only; Discover is not behind it (the RFC leaves a per-user key as an open question). The edge rule is the control here, so the caveat of the direct `*.run.app` address applies in full.

## See also

- [ADR 0092](../adr/0092-campaign-invite-links.md): the design, including why uses are unlimited by default and what that costs.
- [Deployment setup](deployment-setup.md) and `.github/workflows/deploy-api.yml`.
