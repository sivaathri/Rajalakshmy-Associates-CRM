# Fix Changelog — Rajalakshmy Associates CRM QA Audit

**Date:** 2026-12-16 (IST)  
**Rule Compliance:** Minimal, surgical fixes preserving UI design, schema compatibility, and existing business rules (e.g., User Management locked Title/Department per owner instruction).

## Modified Files & Exact Changes

### CRM-BUG-001 — Uncaught ReferenceError: formatDate is not defined crashes ActiveCallModal when contact has prior calls
- **Severity / Priority:** Critical / P0
- **Files Changed:** `Frontend/src/components/telecalling/ActiveCallModal.jsx:5,420`
- **Root Cause:** Frontend/src/components/telecalling/ActiveCallModal.jsx imported only formatMobileNumber and getISTDateISO from formatters.js (line 5) while line 420 called formatDate(c.callDate).
- **Exact Solution:** Imported formatDate in ActiveCallModal.jsx:5 and guarded empty c.callTime rendering so empty () does not display.
- **Verification:** Before: Code inspection (ActiveCallModal.jsx:5,420); E2E CRM-BUG-ACTIVECALL-before.png → After: JSX build + E2E UI-BUG-006 PASS (CRM-BUG-ACTIVECALL-after.png)

### CRM-BUG-002 — RM call logging sends UI-only flags and actionedBy keys rejected with 403 Forbidden by PUT /api/customers/:id
- **Severity / Priority:** Critical / P0
- **Files Changed:** `Frontend/src/context/CRMContext.jsx:1987-2003; Backend/controllers/customerController.js:239-243`
- **Root Cause:** CRMContext.logCall sent status, isLead, assignmentType, docCollectionAssigneeId, originalRmId, and actionedBy in PUT /api/customers/:id, while customerController.js:239-243 telecallingAllowed lacked actionedBy/actionedByName and rejected non-column keys with 403.
- **Exact Solution:** Filtered PUT /api/customers/:id payload in CRMContext.logCall to valid DB columns and added actionedBy/actionedByName to telecallingAllowed.
- **Verification:** Before: API-BUG-001 FAIL: 403 Forbidden: only Admin, Manager, or Ops roles can edit customer profile details. → After: API-BUG-001 PASS: 200 Customer updated successfully; UI-BUG-004 PASS

### CRM-BUG-003 — VITE_SOCKET_URL="http://localhost:5000/api" routes Socket.io client to non-existent /api namespace
- **Severity / Priority:** Critical / P0
- **Files Changed:** `Frontend/.env:20; Frontend/.env.example:20; Frontend/src/services/socket.js:3-9`
- **Root Cause:** Frontend/.env:20 and .env.example:20 included /api in VITE_SOCKET_URL; socket.js:54 passed it verbatim to io(), causing Socket.io client to connect to /api namespace while backend socketHandler listens on /.
- **Exact Solution:** Removed /api suffix from VITE_SOCKET_URL in Frontend/.env and .env.example and stripped trailing /api in getSocketUrl() in socket.js.
- **Verification:** Before: SOCK-001 FAIL: Invalid namespace → After: SOCK-001 PASS & SOCK-002 PASS (notification:new delivered <1s)

### CRM-BUG-004 — Deleted users retain valid JWT access until expiry; DB errors fail open; stale Bearer blocks POST /api/auth/login
- **Severity / Priority:** Critical / P0
- **Files Changed:** `Backend/middleware/authMiddleware.js:5-68; Backend/socket/socketHandler.js:61-82; Backend/server.js:74-96`
- **Root Cause:** authMiddleware.js:21-40 and socketHandler.js:62-75 skipped rejection if user row was missing (deleted user) or DB query caught to null, and server.js:77 ran authMiddleware before PUBLIC_API_EXACT.
- **Exact Solution:** Fail-closed DB user/session verification syncing live role & name from MySQL; route-scoped public exemptions for /api/health, /api/auth/login, and soft /api/auth/logout.
- **Verification:** Before: SEC-002 FAIL (deleted user returned 404/allowed past auth); SEC-003 FAIL (login returned 401 with stale Bearer) → After: SEC-002 PASS (401); SEC-003 PASS (200)

### CRM-BUG-005 — Stored XSS via image/svg+xml avatar upload and magic-byte bypass accepting MZ executable masked as PDF
- **Severity / Priority:** High / P1
- **Files Changed:** `Backend/utils/uploadValidation.js:69-145; Backend/controllers/userController.js:46-122; Backend/models/userModel.js:68-165`
- **Root Cause:** userController.js and userModel.js accepted any data:image/* regex including image/svg+xml and served inline; uploadValidation.js:97-101 fell back to client mimeType when detectMagicMime returned null.
- **Exact Solution:** Added strict validateAvatarDataUrl raster allowlist + CSP sandbox headers; enforced magic-byte match for PDF/images and MZ/ELF executable signature rejection.
- **Verification:** Before: SEC-004 FAIL (upload=200, cross-user GET=200 CT=image/svg+xml); SEC-005 FAIL (201 on fake MZ PDF) → After: SEC-004 PASS (400 rejected); SEC-005 PASS (400 Executable binary rejected)

### CRM-BUG-006 — Service IDOR, BankLogin/Service createdBy spoofing, RM Old DB leak, backdated punch-in bypass, and Socket call-lock spoofing
- **Severity / Priority:** High / P1
- **Files Changed:** `Backend/controllers/customerController.js; Backend/models/customerModel.js; Backend/controllers/bankLoginController.js; Backend/controllers/attendanceController.js; Backend/controllers/databaseController.js; Backend/socket/socketHandler.js`
- **Root Cause:** customerController.addService lacked ownership check; customerModel.updateService leaked other customer service rows; bankLoginController.create trusted body createdBy; attendanceController.punchIn allowed past client dates; databaseController.getOldDatabase lacked RM filter; socketHandler trusted payload.userId.
- **Exact Solution:** Bound actor identity to req.user and socket.user; enforced ownership checks on customer services and Old DB reads; restricted punchIn to IST today; fixed customerModel.update old_database SQL.
- **Verification:** Before: RBAC-004 FAIL (201); SEC-006 FAIL (createdBy=QA_ADMIN); SEC-009 FAIL (201 on 2026-12-01); SOCK-003 FAIL (lock hijacked) → After: RBAC-001 PASS; RBAC-004 PASS (403); SEC-006 PASS; SEC-009 PASS (400); SOCK-003 PASS

### CRM-BUG-007 — Concurrent inserts collide on MAX+1 IDs and silently overwrite peer records via ON DUPLICATE KEY UPDATE; 409 masked as 500
- **Severity / Priority:** High / P1
- **Files Changed:** `Backend/utils/idGenerator.js; Backend/controllers/databaseController.js; Backend/models/dailyActivityModel.js; Backend/controllers/dailyActivityController.js`
- **Root Cause:** idGenerator.getNextDatabaseId ran unlocked MAX+1 queries while inserts used ON DUPLICATE KEY UPDATE; dailyActivityController.create ignored error.statusCode=409 and returned 500.
- **Exact Solution:** Added per-prefix async mutex withIdLock around ID allocation + clean INSERT (removing ON DUPLICATE KEY UPDATE); honored error.statusCode in dailyActivityController.
- **Verification:** Before: CONC-001 FAIL (both got id1=DB-2, id2=DB-2); API-BUG-004 FAIL (500 on duplicate mobile) → After: CONC-001 PASS (DB-3, DB-4); API-BUG-004 PASS (409 Conflict)

### CRM-BUG-008 — Descending bank statements show chronologically oldest row balance as Closing Balance instead of latest date balance
- **Severity / Priority:** High / P1
- **Files Changed:** `Frontend/src/pages/StatementPage.jsx:333-342; Frontend/src/utils/statementParser.js:865,938-941,1054-1057`
- **Root Cause:** StatementPage.jsx:333 read extracted.tableRows (always undefined) so isDescending was always false, and statementParser.js:1054 picked physical lastTxnBalance without checking date order.
- **Exact Solution:** Read activeStatement.tableRows in StatementPage.jsx, normalized DD-MM-YYYY comparison, and resolved closingBalance in statementParser.js by chronological date order.
- **Verification:** Before: UI-BUG-003 FAIL: CLOSING BALANCE ₹10,000.00 (evidence/CRM-BUG-STATEMENT-before.png) → After: UI-BUG-003 PASS: CLOSING BALANCE ₹50,000.00 (evidence/CRM-BUG-STATEMENT-after.png)

### CRM-BUG-009 — Ops/SM trigger HTTP 403 Forbidden on /api/telecalling/calls in /users and NumberLifecycleModal, plus chronological timeline sort misorders dates
- **Severity / Priority:** High / P1
- **Files Changed:** `Frontend/src/context/CRMContext.jsx:622-633; Frontend/src/components/common/NumberLifecycleModal.jsx:26-45,107-125,275,324`
- **Root Cause:** CRMContext.refreshMenuData("/users") and NumberLifecycleModal called api.telecalling.getAllCalls() unconditionally (telecallingRoutes requires Admin/Manager/RM); parseLifecycleTimestamp failed with NaN on DD-MM-YYYY and MySQL space-separated datetimes.
- **Exact Solution:** Role-gated api.telecalling.getAllCalls() to Admin/Manager/RM and added parseLifecycleTimestamp handling DD-MM-YYYY and YYYY-MM-DD HH:MM:SS.
- **Verification:** Before: E2E before: consoleErrors=2, network>=400=2 (Ops 403); evidence/CRM-BUG-OPS-LIFECYCLE-before.png (10-12-2026 after 16-12-2026) → After: E2E after: 0 console errors, 0 >=400 network errors; evidence/CRM-BUG-OPS-LIFECYCLE-after.png (10-12-2026 before 16-12-2026)

### CRM-BUG-010 — Approval endpoints accept invalid statuses and re-transition completed items; out-of-bounds pagination returns last page; PUT missing ID returns 200; bulk activity socket object corrupts state
- **Severity / Priority:** Medium / P2
- **Files Changed:** `Backend/controllers/{leave,regularization,advance,resignation,performance,customer,dailyActivity}Controller.js; Backend/models/{bankLogin,notification}Model.js; Backend/utils/pagination.js; Frontend/src/context/CRMContext.jsx`
- **Root Cause:** Approval controllers lacked status allowlist and Pending Approval check; pagination.js clamped page to totalPages; PUT handlers missed 404 check; dailyActivityController emitted { bulkCount } onto activity:created.
- **Exact Solution:** Enforced Pending Approval & Approved/Rejected validation, returned empty data on out-of-bounds pages, added 404 checks, fixed bulk activity socket event, added Multer 413 handling and old_database update SQL fix.
- **Verification:** Before: API-BUG-003 FAIL; API-BUG-005 FAIL; API-BUG-006 FAIL → After: API-BUG-003 PASS; API-BUG-005 PASS; API-BUG-006 PASS; call:logged & activity:created deduplicated

### CRM-BUG-011 — SettingsPage hides inline DOB/Address validation errors and auto-reveals plaintext password on Edit; GET /api/users/:id attempted returning password field
- **Severity / Priority:** Medium / P2
- **Files Changed:** `Frontend/src/pages/SettingsPage.jsx:198-211,389-488; Backend/controllers/userController.js:46-58`
- **Root Cause:** SettingsPage.jsx:200 forced setShowPassword(true), omitted error styling/text on DOB & Address fields, and userController.js:51-53 copied password back for self.
- **Exact Solution:** Kept password masked on Edit, wired clearFieldError and inline error messages/borders for DOB & Address, removed password field exposure in userController.getById.
- **Verification:** Before: UI-BUG-002 FAIL (evidence/CRM-BUG-SETTINGS-before.png) → After: UI-BUG-002 PASS (evidence/CRM-BUG-SETTINGS-after.png)

### CRM-BUG-012 — Lead-to-Bank-Login state handoff ignored; future reminders block login; CaseSubmissionModal rejects formatted mobile; AddDatabaseRecordModal shows wrong header & double toast; expired logout triggers session-expired banner; NotificationsMenu confirm modal closes on outside click
- **Severity / Priority:** Medium / P2
- **Files Changed:** `Frontend/src/pages/BankLoginPage.jsx; Frontend/src/components/common/{FollowUpReminderModal,NotificationsMenu}.jsx; Frontend/src/components/performance/CaseSubmissionModal.jsx; Frontend/src/components/database/AddDatabaseRecordModal.jsx; Frontend/src/services/api.js`
- **Root Cause:** BankLoginPage ignored location.state.mobile; FollowUpReminderModal omitted reminderDate <= todayIsoStr; CaseSubmissionModal checked raw 10 digits without sanitizeMobileInput; AddDatabaseRecordModal hardcoded "New Database Lead"; api.js excluded only /auth/login on 401; NotificationsMenu clicked outside check hit portaled modal.
- **Exact Solution:** Fixed mobile handoff into BankLoginPage, filtered FollowUpReminderModal to due/today dates, normalized CaseSubmissionModal mobile/IST date/reset, dynamic AddDatabaseRecordModal header, /auth/logout 401 exemption, and NotificationsMenu confirm modal handling.
- **Verification:** Before: Verified via phase 2/7 source audit and runtime checks → After: Verified via vite build (3171 modules) and E2E regression (69/69 PASS)

