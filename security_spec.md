# Security Specification — NOVAN MOTORS ERP (Phase 1)

## 1. Data Invariants
1. **Company Isolation**: Every record in `branches`, `warehouses`, `roles`, `users`, `user_invites`, `products`, and `audit_logs` belongs to an explicit `companyId` that cannot be changed after creation.
2. **Warehouse & Branch Isolation**: Warehouses must reference an existing Branch (`exists(/branches/{branchId})`) in the same `companyId`. Non-admin users can only read/write warehouses explicitly listed in their `warehouseIds` and branches in their `branchIds`.
3. **Zero Self-Escalation**: Users cannot create or modify their own `isAdmin`, `roleIds`, `modulePermissions`, `branchIds`, `warehouseIds`, or `companyId`. Non-bootstrap users can only register via an admin-issued `user_invites` document matching their verified email.
4. **PII Isolation**: User profiles (`/users/{userId}`) containing `email` and `phone` are readable only by the profile owner (`request.auth.uid == userId`) or a verified Company Admin (`isCompanyAdmin(existing().companyId)`).
5. **Immutable Audit Trail**: `/audit_logs/{logId}` documents are strictly append-only (`allow update, delete: if false`), require `userId == request.auth.uid`, and enforce server timestamp `createdAt == request.time`.
6. **Temporal & Ownership Integrity**: Every create enforces `createdAt == request.time`, `updatedAt == request.time`, and `createdBy == request.auth.uid`. Every update enforces `updatedAt == request.time`, `updatedBy == request.auth.uid`, and preserves immutable `id`, `companyId`, `createdAt`, and `createdBy`.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unverified Email Access**: Authenticated user with `email_verified: false` attempts to read `/companies/novan-motors-main`.
2. **Cross-Company Read**: Active user in `company-a` attempts to list or get `/products` with `companyId == 'novan-motors-main'`.
3. **Self-Privilege Escalation on Create**: Non-bootstrap user attempts to create `/users/{uid}` with `isAdmin: true` and no valid `user_invites` document.
4. **Role Mutation by Self**: Non-admin user updates `/users/{uid}` trying to add `'isAdmin': true` or modify `warehouseIds`.
5. **Shadow / Ghost Field Injection**: User creates a `/products/{id}` document with an extra undocumented field `internalOverride: true`.
6. **ID Poisoning**: Attacker attempts to create `/products/invalid$id..with..chars` or a 500-character ID.
7. **Timestamp Forgery**: User creates `/audit_logs/{id}` with a backdated `createdAt` not equal to `request.time`.
8. **Audit Log Tampering**: Even a Super Admin attempts to `update` or `delete` an `/audit_logs/{id}` record.
9. **Orphaned Warehouse**: Admin attempts to create `/warehouses/{id}` referencing a non-existent `branchId`.
10. **PII Blanket Read**: Non-admin authenticated user attempts `list` on `/users` to scrape colleague emails and phone numbers.
11. **Unauthorized Warehouse Access**: Store user assigned only to `wh-kolkata-1` attempts to read `/warehouses/wh-delhi-2` or a product scoped exclusively to `wh-delhi-2`.
12. **Blanket Query Without Company Scope**: User queries `/products` without `where('companyId', '==', ...)` attempting to bypass company isolation.
