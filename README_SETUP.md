# NOVAN MOTORS — Enterprise Resource Planning (ERP)

## Phase 1 Implementation Summary
Phase 1 establishes the production foundation for **NOVAN MOTORS** (Electric Vehicle & E-Rickshaw Manufacturing, India, INR ₹):

- **Authentication & RBAC**: Firebase Authentication (Google Sign-In) with verified-email enforcement, bootstrapped Super Admin (`novanmotors@gmail.com`), admin-issued user invitations (`user_invites`), 10 standard ERP roles (`Super Admin`, `Admin`, `Accounts`, `Purchase`, `Store`, `Production`, `Sales`, `Dispatch`, `Service`, `Security`), and custom role permission builder (`view`, `add`, `edit`, `delete`, `approve`, `print`, `export`).
- **Database & Security Rules**: Normalized Firestore collections defined in `firebase-blueprint.json` and enforced server-side via `firestore.rules` (company isolation, branch/warehouse isolation, zero self-privilege escalation, immutable append-only `audit_logs`).
- **Phase 1 Modules**:
  - Live Dashboard (computed strictly from Firestore records)
  - Company Master & Settings (editable GSTIN, PAN, address, bank details, invoice prefix/terms, configurable logo dimensions, letterhead print preview)
  - Branch Master (CRUD, status toggle, search, filter, CSV export, print)
  - Warehouse Master (linked to Branches, warehouse-level user isolation)
  - User Management (invites, multi-role assignment, branch/warehouse scope, enable/disable)
  - Roles & Permissions (granular module action matrix)
  - Product Master (all 10 EV product types, HSN/GST, INR purchase/sales prices, serial tracking, warehouse scope)
  - Audit Logs (immutable trail with filters, CSV export, print)
  - English (`en`) & Bengali (`bn`) localization

## Architecture & Database Note
- Persistence uses **Firebase Cloud Firestore** (`ai-studio-acf33246-14e7-487f-8bfb-eac28d8b7209`) with `firebase-applet-config.json` and hardened server-side `firestore.rules` (audited via `@firebase/eslint-plugin-security-rules`).
- Email/Password sign-in and self-service password reset require enabling the Email/Password provider in the Firebase Console; Google Sign-In is active out of the box.

## Local Development & Verification
1. Install dependencies: `npm install`
2. Run automated unit tests: `npm test`
3. Lint TypeScript & Firestore security rules: `npm run lint && npx eslint firestore.rules`
4. Start dev server: `npm run dev`
5. Production build: `npm run build`
