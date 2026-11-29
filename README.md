# HTN NEXUS — Public demo

Fictional-data workflow preview only. Browser-local state, simulated roles and simulated email. No real company or employee data, credentials, shared database, or live mail. The original private repository remains separate.

GitHub Pages: Settings > Pages > Source > GitHub Actions. The included workflow builds the static assets and deploys them. The intended project-site URL is https://aragheb-web.github.io/HTN-Active/ once publishing succeeds.

## Authenticated pilot

`/app/` uses email/password Supabase Auth and the server-side authorization RPC. Only the publishable project key is used in frontend code. No session tokens or company records are stored in the browser's persistent storage. The site is publicly reachable, but application data requires a verified and authorized account. Auth users must be provisioned by the project administrator; this page does not offer public signup. The pilot has not passed full end-to-end release testing. Email dispatch is not enabled.
