# Project documentation instructions

Read `WORK_LOG.md` before changing this project. It is the maintained project guide and
work history for both technical and non-technical teammates.

For every feature change, fix, configuration change, migration, deployment, or production
investigation:

1. Update the relevant "I want to change..." table and file map if responsibilities change.
   Document newly added files and remove or correct references to renamed/deleted files.
2. Explain behavior changes in plain language. Identify admin frontend, storefront,
   customer-account extension, backend, database, and external-service effects separately.
3. Record the problem, before/after behavior, exact affected files, checks actually run,
   results, migration/configuration needs, and unresolved limitations in a dated entry.
4. Record the deployment commit/run and installed-store verification only after observing
   them. Distinguish local changes, tests, push, deployment, and verified-live behavior.
5. Include the documentation update in the same change before a requested commit/push.
   Automatic push history does not replace explanations of new code or feature ownership.
6. Keep the existing history. Do not edit the generated `AUTO_PUSH_HISTORY` block by hand;
   `scripts/update-work-log.mjs` maintains it.
7. Never put secrets, tokens, private keys, private environment values, customer exports,
   or customer personal information in documentation or test fixtures.

Do not claim every bug is fixed based on passing unit tests or coverage of loaded modules.
For pure documentation changes, validate links/content and formatting; application tests
are needed only when application behavior or executable tooling changes.
