# Dhiraj & Sons — Tools Portal

The Dhiraj & Sons Tools Portal is an internal, role-based web application for store operations and business tools. It provides centralized authentication, dynamic role and permission management, and a browser-based Offer Card Printing workspace.

## 1. Project Purpose

The project is designed as a modular portal with two main parts:

- A Django REST backend that manages authentication, users, roles, permissions, tools, password recovery, email verification, logging, and security.
- A Next.js frontend that provides login and account pages, dashboards, role administration, and the Offer Card Printing interface.

The initial business tool is **Offer Card Printing**. Product data is processed temporarily in browser memory and is not persisted as product records in the database.

## 2. Technology Stack

### Backend

- Python
- Django
- Django REST Framework
- PostgreSQL with `psycopg`
- Simple JWT
- Argon2id password hashing
- Django LocMemCache or optional Redis cache
- Python rotating file logging
- SMTP or console email backend

### Frontend

- Next.js App Router
- React
- TypeScript
- Tailwind CSS
- `lucide-react`
- SheetJS (`xlsx`) for Excel import/export
- `jsPDF` and `html2canvas` for configurable poster PDF generation

## 3. How the Application Is Structured

```text
dhiraj_sons/
├── backend/
│   ├── accounts/              # Users, roles, permissions, authentication and RBAC
│   ├── tools_registry/        # Registered portal tools and translations
│   ├── config/                # Django settings, middleware, URLs and exceptions
│   ├── logs/                  # Application, security and error logs
│   ├── manage.py
│   └── requirements.txt
├── frontend/
│   └── src/
│       ├── app/               # Next.js pages and routes
│       ├── components/        # Reusable portal UI components
│       ├── context/           # Authentication and temporary product state
│       ├── lib/               # API client and PDF/offer utilities
│       └── types/             # Shared TypeScript types
├── .env.example
└── README.md
```

## 4. System Architecture

The browser communicates with Next.js. Next.js proxies `/api/*` requests to the Django backend. Django returns JSON responses and enforces authentication and authorization independently of frontend UI visibility.

```text
Browser
  ↓
Next.js UI on port 3000
  ↓ /api/*
Django REST API on port 8000
  ↓
PostgreSQL database
```

Authentication uses short-lived access tokens and rotating refresh tokens. Tokens can be stored in the browser session and are also bound to the current browser tab. Protected API requests include the tab identifier through `X-Tab-Session`.

## 5. Authentication and User Hierarchy

The application does not allow public self-registration.

The portal supports:

- **Super Admin**
- **Store Manager**
- **Store Staff**
- **Viewer** where required for custom or restricted account use

Users can sign in using:

- Their unique 5-digit Employee ID
- Their email address

New Store Staff accounts require a password set by the creator and receive a generated 5-digit Employee ID. Verification uses a 6-digit OTP emailed to the staff member, valid for 5 minutes. Only the hashed OTP is saved in PostgreSQL, and expired OTP records are automatically deleted.

Password security uses Django's password framework with Argon2id as the primary password hasher. Password validation rejects weak, common, user-similar, and numeric passwords.

## 6. Dynamic RBAC System

Authorization is stored in database-backed models and is enforced in Django views and DRF permissions.

The system supports:

- Custom roles
- Role permissions
- Direct tool access
- Individual user permission overrides
- Explicit allow and deny overrides
- Permission groups
- Role duplication
- Temporary permissions with timezone-aware expiration
- Permission audit logs
- Immediate cache invalidation after permission changes

Permission precedence is:

1. Super Admin protected privileges
2. Explicit user-level deny
3. Explicit user-level allow
4. Permission group permissions
5. Role-level permissions
6. Default deny

Super Admin privileges cannot be removed accidentally through user overrides or role changes. Frontend navigation and buttons are only UX indicators; every operation is revalidated on the backend.

## 7. Core Backend Modules

### Accounts

`backend/accounts/` contains:

- Custom Django user model
- Employee-ID generation
- JWT and tab-session authentication
- Role and permission models
- Permission groups
- User permission overrides
- Permission audit records
- Login, logout, password change and password reset endpoints
- Email verification
- Store hierarchy enforcement
- RBAC administration endpoints
- Login throttling and account lockout protection

### Tools Registry

`backend/tools_registry/` contains:

- Registered portal tools
- Tool metadata and route paths
- Tool access checks
- Offer Card translation support

### Configuration

`backend/config/` contains:

- Django settings
- Environment validation
- URL routing
- Middleware
- Pagination
- Health checks
- Centralized API exception handling

## 8. Frontend Pages

The main frontend routes are:

| Route | Purpose |
|---|---|
| `/login` | Employee ID or email login |
| `/forgot-password` | Password reset request |
| `/reset-password` | Set a new password |
| `/verify-email` | Verify a newly created account |
| `/dashboard` | Authenticated portal dashboard |
| `/profile` | Profile and password management |
| `/admin/rbac` | Users, roles and permission administration |
| `/tools/offer-card-printing` | Offer Card Printing workspace |

Frontend authentication state is managed centrally by `AuthContext`. Protected routes verify the current session and redirect unauthenticated users to login.

## 9. Offer Card Printing

Offer Card Printing supports:

- Manual product entry
- Excel `.xlsx` import
- Downloadable Excel templates
- Store ERP `P_NAME / Mrp. / Sale Rate. / OFF` column formats
- English, Hindi and Gujarati output
- Automatic rupee discount calculations
- Per-unit price calculations
- Per-product language selection
- Portrait or landscape poster output
- Paper sizes: A4, A3, A5, Letter and Legal
- Individual or combined PDFs, one product per page
- Monochrome high-resolution printing

Product lists and card data remain temporary in browser memory and are cleared on logout or page refresh. They are not inserted into PostgreSQL product tables.

## 10. API Overview

Authentication:

- `POST /api/auth/login/`
- `POST /api/auth/verify-email/`
- `POST /api/auth/verify-otp/`
- `POST /api/auth/refresh/`
- `POST /api/auth/logout/`
- `GET/PATCH /api/auth/me/`
- `POST /api/auth/change-password/`
- `POST /api/auth/forgot-password/`
- `POST /api/auth/reset-password/`

RBAC:

- `GET/POST /api/rbac/users/`
- `GET/PATCH/DELETE /api/rbac/users/<uuid>/`
- `PUT /api/rbac/users/<uuid>/permissions/`
- `POST /api/rbac/users/<uuid>/resend-verification/`
- `GET/POST /api/rbac/roles/`
- `GET/PATCH/DELETE /api/rbac/roles/<id>/`
- `POST /api/rbac/roles/<id>/duplicate/`
- `GET/POST /api/rbac/permission-groups/`
- `PATCH/DELETE /api/rbac/permission-groups/<id>/`
- `GET /api/rbac/audit/`
- `GET /api/rbac/metadata/`

Tools:

- `GET /api/tools/`
- `GET /api/tools/<slug>/access/`
- `POST /api/tools/offer-card-printing/translate/`

Health:

- `GET /api/health/`

## 11. Environment Configuration

Copy the environment example files and provide local values:

```powershell
Copy-Item .env.example .env
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env.local
```

Example PostgreSQL settings:

```env
DB_NAME=dhirajsons
DB_USER=postgres
DB_PASSWORD=your_postgres_password
DB_HOST=localhost
DB_PORT=5432
```

Important backend variables include:

- `DJANGO_SECRET_KEY`
- `DJANGO_DEBUG`
- `DJANGO_ALLOWED_HOSTS`
- `FRONTEND_URL`
- `CORS_ALLOWED_ORIGINS`
- `CSRF_TRUSTED_ORIGINS`
- `JWT_COOKIE_SECURE`
- `JWT_COOKIE_SAMESITE`
- `REDIS_URL`
- `PORTAL_ADMIN_EMAIL`
- `PORTAL_ADMIN_PASSWORD`
- `THROTTLE_RATE_*`
- `LOGIN_MAX_FAILED_ATTEMPTS`
- `LOGIN_LOCKOUT_SECONDS`
- `PORTAL_INACTIVITY_TIMEOUT_SECONDS`
- `SENTRY_DSN`

Production must use a unique secret, `DJANGO_DEBUG=False`, HTTPS cookies, explicitly allowed hosts/origins, and a shared cache for multi-worker deployments.

## 12. Local Installation and Startup

### Backend

```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py seed_rbac --with-demo-users
.\.venv\Scripts\python.exe manage.py runserver 8000
```

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:3000`.

The Next.js development server proxies API requests to `http://127.0.0.1:8000`. The default frontend proxy URL is controlled by `DJANGO_BACKEND_URL`.

## 13. Demo Accounts

Demo accounts are created by:

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py seed_rbac --with-demo-users
```

| Role | Employee ID | Email | Password | Access |
|---|---:|---|---|---|
| Super Admin | `10001` | `admin@dhirajsons.local` | `DhirajAdmin@2026!` | Full portal and RBAC administration |
| Store Manager | `10002` | `manager@dhirajsons.local` | `DhirajManager@2026!` | Dashboard, tools and Store Staff management |
| Store Staff | `10003` | `staff@dhirajsons.local` | `DhirajStaff@2026!` | Dashboard and assigned tools |

Demo credentials are for local development only. Remove or change them before production deployment.

## 14. Database and Migration Workflow

PostgreSQL must be running and configured before applying migrations.

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py makemigrations
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe manage.py migrate
```

Migration files are stored in each Django application's `migrations/` directory. Do not edit migrations that are already applied. Add a new migration for later schema changes and test it against a separate database.

## 15. Testing

The backend test suite uses Django `TestCase`, `TransactionTestCase`, and DRF `APIClient`.

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py test accounts --verbosity 1
```

The test suite covers authentication, hierarchy restrictions, RBAC, password reset, tab sessions, token revocation, SQL payload handling, throttling, permission precedence, temporary permissions, permission groups, cache invalidation behavior, and transaction rollback.

Frontend build validation:

```powershell
cd frontend
npm run build
```

## 16. Security and Operational Notes

- Never commit `.env` or `.env.local` files.
- Use HTTPS and secure cookies in production.
- Protect the Django `SECRET_KEY` and database credentials.
- Do not log passwords, JWTs, refresh tokens, session IDs, or API secrets.
- Keep login and password-reset throttling enabled.
- Set explicit CORS and trusted origins.
- Keep `DEBUG=False` in production.
- Use Redis or another shared cache backend for multi-worker production deployments.
- Rotate demo credentials and remove demo users before launch.
- Run migrations and backups before production schema changes.
- Monitor database health, application health, failed authentication attempts, logs, and response times.

The health endpoint is available at `/api/health/` and reports database and cache readiness without exposing secrets.

## 17. Production Deployment Checklist

1. Set a strong unique `DJANGO_SECRET_KEY`.
2. Set `DJANGO_DEBUG=False`.
3. Configure production database credentials.
4. Configure production hosts and CORS origins.
5. Enable HTTPS and secure cookies.
6. Configure SMTP for account verification and password recovery.
7. Configure a shared cache for all application workers.
8. Remove demo accounts or rotate their passwords.
9. Apply migrations and seed only required roles/tools.
10. Build and start the Next.js application.
11. Configure log rotation and external monitoring.
12. Run backend tests and frontend build.
13. Verify health, login, logout, password reset, RBAC, and Offer Card workflows.
