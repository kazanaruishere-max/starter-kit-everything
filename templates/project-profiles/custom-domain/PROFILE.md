# Project Profile: Custom Domain Setup

Provider-neutral checklist for attaching a custom domain with safe DNS, TLS, and redirect hygiene.

## Pre-Cutover Checklist
- [ ] Confirm domain ownership and access to the authoritative DNS provider.
- [ ] Record existing DNS records (A, AAAA, CNAME, MX, TXT) before making changes so you can revert.
- [ ] Lower TTL temporarily if migrating an active production domain.

## DNS Records Checklist
- [ ] Configure apex domain (`example.com`) using provider-recommended `A`/`AAAA` or `ALIAS`/`ANAME`.
- [ ] Configure `www` subdomain (`www.example.com`) via `CNAME` or matching target record.
- [ ] Add any domain-verification `TXT` records required by the hosting platform.
- [ ] Do not remove existing email (`MX`, `SPF`, `DKIM`, `DMARC`) records unintentionally.

## TLS / HTTPS & Redirects
- [ ] Verify TLS/HTTPS certificate issuance succeeds for both apex and `www`.
- [ ] Enforce HTTP -> HTTPS redirect.
- [ ] Pick one canonical host (apex or `www`) and configure a single 301/308 redirect from the other.
- [ ] Update app canonical URLs, OAuth callback URLs, CORS allowlists, and sitemap references.

## Post-Cutover Verification
- [ ] Verify DNS resolution and HTTPS certificate validity from outside your local cache.
- [ ] Confirm no mixed-content warnings, broken redirects, or cookie domain mismatches.
- [ ] Restore normal DNS TTL once cutover is stable.
