# Vercel deployment

Deploy `apps/web` as the Vercel project Root Directory. Enable **Include source files outside of the Root Directory** so the function can access `apps/local-erp` and `certs/supabase-ca.crt`. The Vercel build uses Webpack and runs the Node.js `/local-api` route in the same project as the web UI.

Set these Vercel environment variables for Production and Preview:

- `ERP_DATABASE_URL`: the Supabase **Transaction pooler** connection string from Connect (port 6543). Percent-encode special password characters. Do not use the direct IPv6 database URL for a serverless deployment.
- `ERP_ACCESS_PASSWORD`: a long, unique site password. Deployment fails closed without it.
- `ERP_ACCESS_USER`: optional HTTP Basic username; defaults to `admin`.

Do not add database passwords to `NEXT_PUBLIC_` variables or commit local `.env` files. The protected site prompts for the Basic credentials before rendering the dashboard or forwarding API requests. The current demo user selector is still intended for a single trusted operator, not separate staff accounts. Configure real staff authentication and authorization before giving multiple people access.

The ERP tables live in Supabase's private `erp` schema. The API binds each query to that schema inside a transaction, so it also works with Supabase's Transaction pooler. Existing local SQLite data was already migrated; deploying the site does not rerun the migration.

After deployment, verify that an anonymous request to `/dashboard` returns `401`, an authorized request returns `200`, and authorized `/local-api/api/bootstrap` returns the migrated branches. Never expose a public deployment if these checks fail.
