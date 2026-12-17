# Set up a buyer's pump

Each buyer uses a separate installation and PostgreSQL database. On a fresh database, `start.bat` creates one blank station, its accounting chart, shift templates, and an admin login. It does not add sample products, tanks, workers, or customers. To create a demo installation, set `SEED_DEMO=true` in `backend/.env` before the first start.

If `SEED_ADMIN_PASSWORD` is unset, first-login credentials are written to `backend/setup-credentials.txt`. Log in, change the admin password in **Users & Permissions**, then delete that file. Optional `SEED_STATION_NAME` and `SEED_STATION_CODE` values can be set in `backend/.env` before the first start.

Open **Administration → New Pump Setup** and follow the steps:

1. Enter pump name, address, phone and settings.
2. Add fuel and lubricant products and rates.
3. Add tanks, then upload each tank's dip calibration chart.
4. Add nozzles and connect each to a tank and fuel product.
5. Add workers. Their employee ledger accounts are created automatically.
6. Add customer khatas and suppliers if needed.
7. Create staff login IDs, passwords and roles; the current station is selected by default.
8. Post old dues, opening stock and initial meters on **Opening Balances**.

For bulk setup, download the Excel template from the Setup page. Fill only the sheets you need and keep their header rows. Product and tank names referenced by later sheets must match exactly. The app checks every row in **Preview** before **Import data**. An import is saved in one transaction, so validation or database failure does not leave half the file imported. Up to 1,000 rows and 4 MB can be imported per file. For CSV, choose the data type before previewing and use the same header names as the matching template sheet.

Paper records can be entered through the linked forms. Bill and invoice images can be attached inside each person's khata. The import creates master records; historical sales and accounting entries must be entered through their normal posting screens so ledgers and stock remain correct.
