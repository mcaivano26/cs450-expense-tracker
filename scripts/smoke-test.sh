#!/usr/bin/env sh
# Smoke test for the running Docker Compose stack (used by CI and by hand after `docker compose up`).
# Checks: API health, the web container's /api proxy, the JWT boundary (401 without a token),
# register -> login -> authorized request, and the login rate limit (429).
# Usage: sh scripts/smoke-test.sh            (defaults: API http://localhost:4002, web http://localhost:5175)
set -eu

API="${API_URL:-http://localhost:4002}"
WEB="${WEB_URL:-http://localhost:5175}"
EMAIL="smoke-$(date +%s)@example.com"
PASSWORD="smoke-test-password"

fail() { echo "FAIL: $1" >&2; exit 1; }
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

echo "1. API health"
[ "$(status "$API/api/health")" = 200 ] || fail "GET $API/api/health did not return 200"

echo "2. Web app and its /api proxy"
[ "$(status "$WEB/")" = 200 ] || fail "GET $WEB/ did not return 200"
[ "$(status "$WEB/api/health")" = 200 ] || fail "web container does not proxy /api to the API"

echo "3. Protected route without a token -> 401"
[ "$(status "$API/api/transactions")" = 401 ] || fail "GET /api/transactions without a token was not 401"

echo "4. Register, log in, call a protected route with the token"
REGISTER_BODY=$(printf '{"name":"Smoke","email":"%s","password":"%s"}' "$EMAIL" "$PASSWORD")
LOGIN_BODY=$(printf '{"email":"%s","password":"%s"}' "$EMAIL" "$PASSWORD")
CODE=$(status -X POST "$API/api/auth/register" -H 'Content-Type: application/json' -d "$REGISTER_BODY")
[ "$CODE" = 201 ] || fail "register did not return 201 (got $CODE)"
TOKEN=$(curl -s -X POST "$API/api/auth/login" -H 'Content-Type: application/json' -d "$LOGIN_BODY" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
[ -n "$TOKEN" ] || fail "login did not return a token"
[ "$(status "$API/api/transactions" -H "Authorization: Bearer $TOKEN")" = 200 ] || fail "authorized request was not 200"

echo "5. Login rate limit -> 429"
LAST=""
for _ in $(seq 1 15); do
  LAST=$(status -X POST "$API/api/auth/login" -H 'Content-Type: application/json' -d '{"email":"rate-limit@example.com","password":"wrong-password"}')
done
[ "$LAST" = 429 ] || fail "15 wrong logins in a row did not end in 429 (last status $LAST)"

echo "All smoke checks passed."
