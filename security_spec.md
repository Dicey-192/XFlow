# xflow Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`projects`, `blocks`, `series`) belongs strictly to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. `ownerId` is mandatory and immutable on all documents and must equal `request.auth.uid`.
3. `createdAt` is immutable and must equal `request.time` on creation; `updatedAt` must equal `request.time` on creation and update.
4. No arbitrary extra keys ("shadow fields") are permitted on any write (`keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update).
5. All document IDs (`userId`, `projectId`, `blockId`, `seriesId`) must match `^[a-zA-Z0-9_-]+$` and be <= 128 characters.
6. All string fields enforce explicit bounded `.size()` limits and array fields enforce bounded `.size()` checks plus element type checks.
7. Listing `/users` at root is denied; listing subcollections explicitly checks `resource.data.ownerId == request.auth.uid`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read of `/users/u1`.
2. Unverified-email user write to `/users/u1`.
3. Cross-user read/list of `/users/victim/blocks/b1`.
4. Spoofed `ownerId` on create (`/users/attacker/blocks/b1` with `ownerId: "victim"`).
5. Shadow field injection (`isAdmin: true` or `extraField: 1`) on create or update.
6. Oversized document ID (> 128 chars) or invalid characters (`../bad`).
7. Client-forged `createdAt` / `updatedAt` timestamp not equal to `request.time`.
8. Mutating immutable `ownerId` or `createdAt` on update.
9. Invalid status enum (`status: "hacked"`) or oversized title (> 200 chars).
10. Negative or out-of-range duration (`durationHours: -2` or `durationHours: 100`).
11. Unbounded `hiddenCalendarIds` list (> 50 elements) or non-string list element.
12. Root collection list attempt on `/users`.
