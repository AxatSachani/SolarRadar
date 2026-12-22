# Security policy

## Reporting a vulnerability

**Please don't open a public issue.** Report privately through GitHub:
**Security → Report a vulnerability** on this repository
(<https://github.com/AxatSachani/solar-radar/security/advisories/new>).

Include what you found, how to reproduce it, and what an attacker could do with it.
You'll get an acknowledgement within 7 days. Please give us a reasonable time to fix
it before disclosing publicly; we'll credit you in the advisory unless you'd rather not.

## Scope

In scope: the Go service (`ingest/`), the website (`web/`), the deployment files
(`docker-compose.yml`, `deploy/`). There is no official hosted instance; problems
in someone's self-hosted copy that come from this code are in scope.

Especially interesting:
- anything that makes SolarRadar show a wrong or invented space-weather value;
- reading or tampering with push-alert subscriptions, or sending alerts to someone else;
- server-side request forgery through the image proxy or push delivery;
- bypassing the rate limits on the write endpoints (`/v1/push/*`, `/v1/sightings`);
- leaking location data beyond the whole-degree cells we store.

Out of scope: denial of service by sheer traffic volume, reports from automated
scanners without a working proof, and missing headers that don't lead to an attack.

## What we store (so you know what's sensitive)

No accounts, cookies or analytics. The service stores push-alert subscriptions
(browser push endpoint and keys, whole-degree place, threshold, alert options),
unverified "I see aurora" reports (whole-degree cell, intensity, a hashed browser
token), and copies of public NOAA/NASA data. See the privacy page (`/privacy`).
