# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Global Catch-All Deny**: Every path not explicitly matched is denied (`allow read, write: if false;`).
2. **Verified Identity**: Only signed-in users with `request.auth.token.email_verified == true` can read or write `/conversations` and `/conversations/{conversationId}/messages`.
3. **Master Gate & Relational Ownership**:
   - A `Conversation` document (`/conversations/{conversationId}`) must have `ownerId == request.auth.uid`.
   - A `ChatMessage` document (`/conversations/{conversationId}/messages/{messageId}`) can only exist if `/conversations/{conversationId}` exists and `get(/databases/$(database)/documents/conversations/$(conversationId)).data.ownerId == request.auth.uid`, and its own `ownerId == request.auth.uid` and `conversationId == conversationId`.
4. **Strict Keys & Schema Blueprints**:
   - `isValidConversation(data)` enforces exact allowed keys (`ownerId`, `title`, `lastMessagePreview`, `mode`, `messageCount`, `pinned`, `createdAt`, `updatedAt`), string bounds (`title` 1..160, `lastMessagePreview` 0..300), enum values (`mode in ['search', 'thinking', 'fast']`), and non-negative `messageCount`.
   - `isValidChatMessage(data)` enforces exact allowed keys (`ownerId`, `conversationId`, `role`, `text`, `timestampLabel`, `modelUsed`, `mode`, `notice`, `sequence`, `createdAt`), string bounds (`text` 1..20000, `timestampLabel` 1..40, `modelUsed` 0..120, `notice` 0..300), and valid enums.
5. **Temporal & Immutable Integrity**:
   - `createdAt == request.time` on create; `createdAt` and `ownerId` are immutable on update; `updatedAt == request.time` on update.
   - `ChatMessage` documents are immutable once created (`allow update: if false;`).

## 2. The "Dirty Dozen" Payloads
1. **Unauthenticated Write**: `auth = null`, creating `/conversations/conv_1` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: `auth.uid = 'user_1', email_verified = false`, creating `/conversations/conv_1` -> `PERMISSION_DENIED`.
3. **Owner Spoofing on Conversation**: `auth.uid = 'user_1'`, payload `ownerId: 'user_2'` -> `PERMISSION_DENIED`.
4. **Shadow/Ghost Field Injection on Create**: Payload includes `isAdmin: true` -> `PERMISSION_DENIED` (`hasOnly` check).
5. **Oversized Title DoW Attack**: `title` with 5,000 characters -> `PERMISSION_DENIED` (`size() <= 160`).
6. **ID Poisoning Attack**: Document ID `conv_1` containing spaces/slashes or > 128 chars -> `PERMISSION_DENIED` (`isValidId`).
7. **Client Timestamp Forgery**: `createdAt` set to past/future timestamp instead of `request.time` -> `PERMISSION_DENIED`.
8. **Immutable Field Mutation on Update**: Updating `ownerId` or `createdAt` on `/conversations/conv_1` -> `PERMISSION_DENIED`.
9. **Unauthorized Update Key**: Updating `unlistedField` on `/conversations/conv_1` -> `PERMISSION_DENIED` (`affectedKeys().hasOnly(...)`).
10. **Orphaned Message Creation**: Creating `/conversations/non_existent/messages/msg_1` where parent conversation does not exist -> `PERMISSION_DENIED` (`exists` & `get` Master Gate).
11. **Cross-Tenant Message Injection**: `user_2` attempting to write a message into `user_1`'s conversation -> `PERMISSION_DENIED`.
12. **Blanket List Query Scraping**: Listing `/conversations` without `where('ownerId', '==', request.auth.uid)` -> `PERMISSION_DENIED` (`resource.data.ownerId == request.auth.uid`).
