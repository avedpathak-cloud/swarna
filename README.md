<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

1.Run these in PowerShell, from the project folder:
npm install --legacy-peer-deps
npm run dev

2.Option A: Allow scripts for your user (recommended, one-time)
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned


1. Default Local Login Credentials
Both the local Node/SQLite server (server/db.ts) and the Django/MySQL seed (backend/apps/accounts/management/commands/seed_erp.py) pre-create these counter accounts with the default password
Swarna@2026:
Role	                  Username	           Email	                           Password
Owner / Super Admin	    owner	               rajeshwari@swarnaheritage.in	     Swarna@2026
Manager	                manager	             vikram@swarnaheritage.in	         Swarna@2026
Cashier	                cashier	              pooja@swarnaheritage.in	         Swarna@2026
Inventory               Executive	inventory	  arjun@swarnaheritage.in	         Swarna@2026
Karigar Coordinator	    karigar_coord	        mahesh@swarnaheritage.in	       Swarna@2026
Accountant	            accountant	          neha@swarnaheritage.in	         Swarna@2026

(If "Standard Option" on the login page asks for custom credentials, that is controlled by STANDARD_LOGIN_USERNAME / STANDARD_LOGIN_PASSWORD in your environment or server/authConfig.ts.)

2. Pending Credentials & API Keys to Insert (with Exact Files / Places)

1 Gemini AI Key (for Aarya Assistant & AI Operations)
#Variable: GEMINI_API_KEY
#Where to put it: AI Studio Settings → Secrets (or .env at the project root when running locally; see .env.example). (Never enter this in frontend code or UI.)

2.Standard Option Login Credentials (Optional fixed login preset)
#Option A (Env): STANDARD_LOGIN_USERNAME, STANDARD_LOGIN_PASSWORD (plus optional STANDARD_LOGIN_DISPLAY_NAME, STANDARD_LOGIN_ROLE, STANDARD_LOGIN_BRANCH_ID) in .env / AI Studio Secrets.
#Option B (In Code): Edit STANDARD_CREDENTIALS_CODE_OVERRIDES (enabled: true, username, password) inside server/authConfig.ts (for the Python backend, STANDARD_LOGIN_USERNAME / STANDARD_LOGIN_PASSWORD in backend/.env read by backend/apps/accounts/views.py).

3.Email OTP Verification (for Create Account verification codes)
#Variables: SMTP_HOST, SMTP_PORT (587), SMTP_SECURE (false/true), SMTP_USER, SMTP_PASS, SMTP_FROM
#Where to put them: .env / AI Studio Secrets (read by server/emailService.ts and backend/apps/accounts/views.py). Until configured, local dev shows a sandbox OTP preview instead of sending real emails.

4.Live Bullion & Equities Market Data API Key (Optional — public fallback works out of the box)
#Variables: MARKET_DATA_API_KEY (and optional MARKET_DATA_SECONDARY_KEY)
#Where to put it: Either inside the running app under Settings → Market Data (stored write-only in SQLite integration_secrets via server/marketService.ts), or in .env / backend/.env for the Python app (backend/apps/market_data/views.py).

5.WhatsApp Business Platform & Voice Calling Provider (Currently Sandbox Ready)
# In-App Configuration (IDs & tokens): Open Settings → Integrations in the UI to set:
WhatsApp: whatsappBusinessAccountId, whatsappPhoneNumberId, whatsappWebhookVerifyToken, Access Token, and Webhook Secret.
Voice: voiceProviderName (e.g., Exotel / Knowlarity), voiceCallerId, voiceWebhookUrl, Daily Call Limit, API Key, and Webhook Secret.

#Server Environment Variables (.env / backend/.env):
WHATSAPP_ACCESS_TOKEN and WHATSAPP_WEBHOOK_SECRET (verified in server/aiOpsService.ts and backend/apps/communications/views.py)
VOICE_PROVIDER_API_KEY and VOICE_WEBHOOK_SECRET (read in server/aiOpsService.ts and backend/apps/voice/)

6.Session Signing & Production Database (when self-hosting Node or Django + MySQL 8)
#Node (server.ts / .env): Set a fixed SESSION_SECRET and APP_URL.
#Django + MySQL + Celery (backend/.env, copied from backend/.env.example): Set DJANGO_SECRET_KEY, DJANGO_DEBUG=False, DJANGO_ALLOWED_HOSTS, MYSQL_DATABASE, MYSQL_USER, MYSQL_PASSWORD, MYSQL_ROOT_PASSWORD, MYSQL_HOST, CELERY_BROKER_URL, CELERY_RESULT_BACKEND, and CORS_ALLOWED_ORIGINS (referenced in backend/config/settings.py and docker-compose.yml).

7.Statutory / Compliance External Credentials (India Production Rollout)
Before live GST filing, configure your authorized GSP / NIC IRP E-Invoice & E-Way Bill credentials and update your real business details (GSTIN, PAN, State Code, Turnover > ₹5 Cr flag) under Settings → Shop Profile and Settings → Statutory Compliance.
