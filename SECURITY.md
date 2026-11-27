# Security policy

CrimeWatch is a static site: there is no server code, database, login or user data in production. The main risks are supply-chain compromise, tampering with published data, and misconfiguration of headers.

## Reporting a vulnerability

Please use GitHub's **private vulnerability reporting** ("Report a vulnerability" under the repository's Security tab). Do not open a public issue for security problems. We aim to acknowledge reports within 3 working days.

## What we do

- Exact dependency versions and a committed lockfile; `npm ci` in CI.
- Raw data archived with SHA-256 checksums; every data change arrives through a reviewed pull request.
- Strict Content-Security-Policy, HSTS and related headers (see `vercel.json`).
- No third-party scripts, fonts, tiles or analytics.
- The ingest pipeline identifies itself with a generic User-Agent and sends no personal information to data providers.
