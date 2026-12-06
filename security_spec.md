# Wathiq Platform — Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **PII Isolation**: `/users/{userId}` (containing `email`, `phone`) is strictly readable and writable only by `request.auth.uid == userId` or `isAdmin()`. Shared employee lookup uses `/directory/{memberId}` which contains zero private `email` or `phone` fields.
2. **No Self-Privilege Escalation**: Non-admin users cannot set or mutate `role` to `'admin'`, cannot self-approve `signatureStatus` to `'approved'`, and cannot overwrite `approvedSignatureUrl` directly.
3. **Admin-Only Governance**: Only verified System Admins (`noor1saleh1@gmail.com` with `email_verified == true`, or listed in `/admins/{uid}`) may create/edit/delete `/departments`, `/stamps`, approve/reject `/signatureRequests`, or assign roles in `/users` and `/directory`.
4. **Draft-Only Deletion**: Envelopes in `/envelopes/{envelopeId}` may only be deleted when `resource.data.status == 'draft'` by `resource.data.createdByUid == request.auth.uid` or `isAdmin()`.
5. **Terminal State Locking**: Once an envelope reaches `status == 'completed'` or `status == 'rejected'`, non-admin updates are strictly rejected.
6. **Master Gate on Subcollections**: `/envelopes/{envelopeId}/pages/{pageId}` verifies parent existence and authorization via `get()` on `/envelopes/{envelopeId}`.
7. **QR Public Verification Safety**: `/verifications/{verificationCode}` allows single-document `get` by verification code (never `list`) and stores zero PII.
8. **Strict Temporal & Boundary Integrity**: All writes validate `isValidId()`, bounded string/list sizes, required/allowed keys (`hasAll` + `hasOnly`), and server timestamps (`request.time`).
9. **Single-Use Hashed Invitations & Admin Metadata Isolation**: `/invitations/{token}` exposes zero PII and only stores a 64-char SHA-256 `verificationHash`, allows single-document `get` by exact token (never unauthenticated `list`), and transitions atomically from `pending` to `accepted` in the same batch as profile creation. Plaintext 4-character activation codes and member phone/email live strictly inside `/memberInvitesAdmin/{memberId}` restricted exclusively to verified System Admins.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Registration**: Non-admin creating `/users/{uid}` with `{ role: 'admin' }` -> `PERMISSION_DENIED`.
2. **Self-Signature Approval**: Employee updating `/users/{uid}` with `{ signatureStatus: 'approved', approvedSignatureUrl: 'data:...' }` -> `PERMISSION_DENIED`.
3. **Ghost Shadow Field**: Creating or updating `/signatureRequests/{id}` with extra field `{ isAutoApproved: true }` -> `PERMISSION_DENIED`.
4. **Unverified Admin Email Spoof**: Request with `email: 'noor1saleh1@gmail.com'` and `email_verified: false` -> `PERMISSION_DENIED`.
5. **Cross-User PII Read**: Employee A reading `/users/{employeeB}` or `/memberInvitesAdmin/{memberId}` -> `PERMISSION_DENIED`.
6. **Non-Admin Stamp Creation**: Regular employee creating `/stamps/fake-seal` -> `PERMISSION_DENIED`.
7. **Non-Admin Signature Request Approval**: Employee updating `/signatureRequests/{id}` to `{ status: 'approved' }` -> `PERMISSION_DENIED`.
8. **Deleting Completed Envelope**: Creator attempting to delete `/envelopes/{id}` where `status == 'completed'` -> `PERMISSION_DENIED`.
9. **Mutating Completed Envelope (Terminal Lock)**: Signer attempting to update `/envelopes/{id}` where `status == 'completed'` -> `PERMISSION_DENIED`.
10. **ID Poisoning**: Creating `/envelopes/invalid$id..with..spaces` or 200-char ID -> `PERMISSION_DENIED`.
11. **Scraping QR Verifications or Invitations**: Calling `list` on `/verifications` or unauthenticated `list` on `/invitations` -> `PERMISSION_DENIED`.
12. **Reusing Accepted Invite or Forging Role**: Re-accepting an `accepted` `/invitations/{token}` or creating `/users/{uid}` with `role: 'manager'` without an atomic pending invite matching that role -> `PERMISSION_DENIED`.
