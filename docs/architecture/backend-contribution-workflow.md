# Backend contribution workflow

## Branches and ownership

Keep `main` releasable and protected by reviewed pull requests. Propose `integration/backend` as the shared assembly branch once the project lead approves its name and protection rules. Maintain it from `main` and merge compatible module changes through PRs. Start feature work from the agreed target and use `feat/<module>-<topic>`, `fix/<module>-<topic>` or `docs/<topic>`. Keep public branch history intact and leave merge authorization with the project lead.

Assign maintainers to each module's source, persistence, tests and contract directory. Supervisor maintains Assignment. Require the owner of every affected module to review boundary changes. Require both producer and affected consumers to review contract changes, and the platform/database owner to review database grants, migrations and deployment changes. Record named maintainers and add repository ownership rules once approved.

## Pull requests

State intent, module ownership, contract approval status, dependencies, schema and compatibility impact, and verification results. Document architecture decisions before changing the shared template. Flag pending decisions or temporary adapters and identify affected consumers. Include operational rollout and recovery steps when applicable. Protect the starter routes and tests and use synthetic data.

Run build, lint, unit tests, HTTP e2e tests, scoped formatting and `git diff --check`. Require disposable PostgreSQL 17 checks for database work, covering fresh install, upgrade, grants, rollback of failed operations and applicable version and replay behavior. Run producer/consumer conformance tests for changed interfaces and multi-module smoke tests on the integration branch. Report skipped checks and require a project-lead decision on any release-blocking gap.

## Migration conflict prevention

Assign a migration owner per module. Coordinate same-module migration work before generation. Update from the PR target, check the latest migration and journal, and resolve overlapping changes with the affected owners. Preserve previously applied migration files and journal history. Regenerate only unpublished conflicting changes where safe. Review SQL and metadata together and test a fresh database and an upgrade from the target's current state. Record inter-module prerequisites in the release manifest and serialize deployment migrations.

## Release procedure

1. Select the integration changes and record module commits, migration lineage and order, contract compatibility, rollout sequence and recovery steps.
2. Run integration gates on the selected changes. Verify database upgrade and runtime grants in an isolated release rehearsal.
3. Obtain module and platform approvals and the project lead's review on the PR to `main`. Tag the approved release from `main` using the team's agreed versioning convention.
4. Verify the recovery point, run migrations with the dedicated migrator, deploy application and worker versions in manifest order, and check readiness and representative workflow smoke tests.
5. Record deployed versions and applied migration revisions. If a rollout fails, pause dependent rollout steps and use the reviewed forward fix, compatible application rollback or restore procedure as appropriate. Reconcile delivery state before resuming processing.

These branch, reviewer and release controls are proposals. This task records them for approval in the existing feature branch.
