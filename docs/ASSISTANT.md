# ERP Help Assistant

The assistant gives English guidance for ERP setup, paper-record migration, pump shifts, and business workspace screens. Its knowledge is maintained in `backend/src/assistant/assistant.module.ts`. This is a curated product guide, not fine-tuning on customer records.

## Configuration

Set `GROQ_API_KEY` in the ignored `backend/.env` file. `GROQ_MODEL` defaults to `openai/gpt-oss-20b`. Never put the key in frontend variables, source code, screenshots, or Git. Restart the backend after changing its environment.

The backend calls Groq's chat completions endpoint. The browser only calls authenticated ERP routes:

- `POST /api/assistant/help` for general help, with no business context.
- `POST /api/assistant/station` for the selected pump; the station guard verifies access. The provider receives only setup counts and effective role, not live financial records or personal details.
- `POST /api/assistant/company/:companyId` for one business; company and active branch membership are checked before contacting Groq. The provider receives business type, role, and enabled module names, not business records.

The browser holds the current conversation in memory. It sends at most eight recent messages for context; the ERP does not save chat history. The backend redacts common private IDs, phone numbers, email addresses, and API keys before calling Groq, but users should still avoid pasting confidential data. Provider data handling is described in [Groq's data documentation](https://console.groq.com/docs/your-data).

The assistant cannot post, change, reverse, or delete ERP records. It cannot read live balances. Exact values must be checked in the authenticated dashboard or ledger. Requests are limited per user and time out if the provider is unavailable.

## Verification

Run `corepack pnpm test assistant.spec.ts` from `backend/` to check authentication, business isolation, and redaction. Run the backend and frontend builds before deployment. For any internet-accessible deployment, use HTTPS and secure cookie settings.
