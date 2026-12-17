# Use an existing Supabase project

The ERP uses Prisma with PostgreSQL, so its database can live in Supabase without changing the frontend or using Supabase Auth. Each buyer should have a separate Supabase project/database. This setup starts without copying records from the current local Lucky database.

1. Use a project dedicated to this ERP. In **Integrations → Data API**, turn **Enable Data API** off. The migrations also enable RLS without client policies on every ERP table, so the app uses its backend connection only.
2. In the Supabase Dashboard, open the project and click **Connect**. Copy the **Session pooler** connection string (port **5432**). Use the exact host and username shown there. Replace the password placeholder with the project's database password, percent-encoding special characters in a URL.
3. Copy `backend/.env.supabase.example` to `backend/.env`, then set `DATABASE_URL` to that connection string. Set two different random values for `JWT_SECRET` and `JWT_REFRESH_SECRET`. Never put the connection string in `frontend/.env` or commit it to Git.
4. Stop any running ERP backend, then run `start.bat`. It detects the remote database, skips the bundled PostgreSQL server, applies Prisma migrations, and creates a clean station and admin login on a fresh database. If `SEED_ADMIN_PASSWORD` is unset, the first password is saved locally in `backend/setup-credentials.txt`.
5. Open `http://localhost:3001/setup` and add your pump details and data. This leaves the existing local database untouched.

For a manual backend setup, from `backend/` run `npx prisma migrate deploy`, `npx prisma generate`, then `npx ts-node --transpile-only prisma/seed.ts` with the Supabase `DATABASE_URL` in `.env`.

The database will be in Supabase, but this alone does not host the frontend or API. ERP login IDs still use the app's own authentication. Bill and receipt files are stored in the private `StoredFile` table so they survive API restarts.
