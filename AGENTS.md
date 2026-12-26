# Workshop website instructions

These rules apply to everyone, human or agent, working in this repository.

## This repository is public

- Never commit names, plates or contact details of customers or staff, the
  workshop's name or location, meeting notes, internal documents, credentials,
  or real job data.
- Product designs, implementation plans and roadmaps live in the private
  project folder. Do not copy them into files, commit messages, pull requests
  or issues here.
- `.gitignore` blocks everything at the root unless it is listed. Add a new
  top-level path on purpose, in its own reviewed change. Never use `git add -f`.
- The owner personally reviews every change to `.gitignore` or `.github/`. A
  pull request can loosen the checks that run on it, so a green check is not
  enough.
- Set your Git `user.name` to your GitHub username. Do not put people's names in
  branch names.
- Commit with your GitHub noreply email address. Never push with `--no-verify`.
- If something private is pushed, tell the owner at once. Deleting it in a
  later commit does not remove it from history.

## Set up the push guard

The guard stops a push that contains private information. Run both commands in
every new clone. The word list comes from the private project folder.

```bash
git config core.hooksPath .github/hooks
git config workshop.privateTerms /path/to/private-terms.txt
```

After changing the guard, run `bash .github/check-commits.test.sh`.

## Privacy

- Use made-up data in development, tests, examples and screenshots.
- Do not log personal data or credentials.

## Database

- Every new table needs row-level security, explicit grants and a test.
- Never edit a migration that has been applied. Add a new one.
- The website uses only the publishable Supabase key. Never put a secret key in
  this repo.

## Working method

- One branch and pull request per change.
- Prefer the smallest change that fully solves the task.
- Report only checks that were actually run.
