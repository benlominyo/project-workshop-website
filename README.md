# Workshop website

A website for a car workshop, in early development. Customers can check a car with a tracking code. Managers sign in at `/manage.html` to run the board of open jobs and record the parts used.

All vehicles, plates and names in this repository are made up.

## Run the website

You need Node 24 and a Supabase project with the migrations in `supabase/` applied.

1. Copy `web/.env.example` to `web/.env` and fill in the two values.
2. Run:

```bash
cd web
npm ci
npm run dev
```

To sign in as a manager, create a user under Authentication in the Supabase dashboard, then add a row with that user's ID to the `managers` table.

## Test

```bash
cd web
npm test
npm run typecheck
```

The database tests run on GitHub, on every pull request.

## License

All rights reserved. This is not an open-source project. See [LICENSE](LICENSE).

## Contributing

This repository accepts changes from the project team only. Team members: read [AGENTS.md](AGENTS.md) first.
