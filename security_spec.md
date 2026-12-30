# FolioDesk Firestore Security Specification

## Data Invariants
1. Every document lives under `/users/{userId}/...` and is strictly readable/writable **only** by the authenticated owner whose `request.auth.uid == userId`.
2. Every document requires `ownerId == request.auth.uid` on create and enforces immutable `ownerId` on update.
3. Default deny catch-all rejects all unauthenticated requests and all unmatched paths.
4. All document ID path segments (`userId`, `subjectId`, `unitId`, `lessonId`, `bookId`, `pageKey`, `sheetId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
5. Subcollection page annotations (`/users/{userId}/books/{bookId}/pages/{pageKey}`) validate `bookId` matches the path segment and enforce generous UTF-8-friendly string and list bounds without brittle nested-map `hasOnly(...)` locks.
6. Independent solving sheets (`/users/{userId}/books/{bookId}/pages/{pageKey}/sheets/{sheetId}`) enforce owner isolation, immutable `ownerId`/`bookId`/`pageNumber`, valid `paperStyle` enum, bounded `heightScale` (1–4), and bounded `strokes`/`textNotes` arrays so each sheet receives its own 1 MB Firestore document allowance safely.
7. Legacy or malformed `createdAt` fields are handled gracefully on update so old documents never become permanently locked out.
8. `updatedAt` timestamps on create/update must equal `request.time`.

## The Dirty Dozen Adversarial Payloads
1. **Unauthenticated read** of `/users/alice/books` -> DENIED.
2. **Cross-user read** by `bob` on `/users/alice/subjects/subj_1` -> DENIED.
3. **Cross-user list** by `bob` on `/users/alice/books` -> DENIED.
4. **Owner spoofing create** by `alice` setting `ownerId: "bob"` -> DENIED.
5. **Immutable ownerId hijack** on update changing `ownerId` from `"alice"` to `"bob"` -> DENIED.
6. **ID poisoning** creating `/users/alice/subjects/` with a 300-character ID or invalid characters (`../hack`) -> DENIED.
7. **Invalid book scope** setting `scope: "universe"` -> DENIED.
8. **Negative page number** setting `pageNumber: -5` or `lastPage: -1` -> DENIED.
9. **Spoofed timestamp** setting `updatedAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> DENIED.
10. **Book ID mismatch** creating `/users/alice/books/book_1/pages/p1` with `bookId: "book_2"` -> DENIED.
11. **Oversized strokes array** exceeding list safety limit -> DENIED.
12. **Unmatched collection write** to `/admins/alice` or `/public/leak` -> DENIED.
13. **Cross-page sheet move** updating `/sheets/sht_1` to change `pageNumber` from `14` to `2` -> DENIED.
14. **Invalid sheet height/paper** setting `heightScale: 99` or `paperStyle: "neon"` -> DENIED.
