# Open items for the next session

Status after v0.13.0. Details and reasoning: the review document "Family Task Adventure: review and improvement ideas".

## Do first (go-live hygiene)
- [ ] **Change the admin password** on prod and QA. `ADMIN_PASSWORD` in `/opt/tasker/*.env` is 3 characters and is ignored by the app (it needs 12+), so the old weak password is still active. Change it in the admin account page, then set a 12+ character `ADMIN_PASSWORD` in both env files.
- [ ] **GitHub settings** (see `deploy/oracle/README.md`, "Security settings to apply in GitHub and on the server"): environment secrets `oracle-prod` / `oracle-qa` with required reviewers on prod, branch protection on `master` and `qa`, restrict the deploy SSH key with `command="..."`, enable Dependabot.
- [ ] **Set the `ORACLE_KNOWN_HOSTS` secret** (output of `ssh-keyscan <server ip>`), then make the CI check fail without it again (`.github/workflows/ci-cd.yml`, step "Check configuration").
- [ ] **Brevo sender domain**: authenticate shimonr.com (SPF, DKIM, DMARC) and send from a shimonr.com address.
- [ ] **Test a backup restore** into a scratch database, and alert when the nightly backup fails. Decide about the off-site copy (object storage was deferred).
- [ ] **Uptime and error alerts** for `/api/health` and for 5xx errors.

## Soon
- [ ] **Family time zone**: due dates, "due today", week and allowance periods and reminders use UTC. The summary page (UTC) can disagree with the dashboard (browser time).
- [ ] **Privacy**: privacy notice and terms page, parental consent line at signup, "download my family's data" and "delete my family".
- [ ] **Upgrade react-router 6 to 7** (open advisories; not reachable today). Then set the CI audit back to `--audit-level=high`.
- [ ] **Waiting kids and turn-taking**: should a kid whose turn has not come see the mission marked "waiting for <kid>"? (Open question from v0.11.)
- [ ] Database unique constraints where the code relies on "once" (allowance entry per child per period, one notification per event).
- [ ] Alembic migrations instead of the hand-written column list at startup.
- [ ] Fix the SQLAlchemy "relationship conflicts" warnings in the startup log (task and reward suggestions, coin changes).
- [ ] Remove the old `tasker-prod_internal` Docker network on the server after the first prod deploy of v0.13.0 (`docker network rm`).

## Ideas (from the review)
Weekly e-mail digest, pay out the allowance ("Mark as paid"), savings goals, family goal, bonus board, mission steps and due times, calendar and iCal, investment maturity and compounding, read-only grandparent role, real PDF and XLSX files, install as an app, header that hides on scroll, first-run checklist, undo instead of confirm, accessibility pass, dark mode, one dashboard endpoint per role, photos as cached image URLs, split the big dashboard files, an end-to-end test against QA, lint and type checks in CI, quieter tests.
