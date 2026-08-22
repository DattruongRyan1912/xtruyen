# Account and authentication specification

## Public modal surface

| Mode | Fields/actions | Evidence |
| --- | --- | --- |
| Login | Google login, username/email, password, `Ghi nhớ`, `Đăng nhập`, reset link | EVID-AUTH-001 |
| Register | Google/direct Gmail copy, username, email, password, `Đăng kí`, login/reset links | EVID-AUTH-002 |
| Reset | Username/email, `Nhận mật khẩu mới`, back link | EVID-AUTH-003 |

`[OBSERVED]` These dialogs can be opened publicly from the account menu. No
real or synthetic credentials were entered and no action was submitted.

## Public validation copy

`[FALLBACK_OBSERVED]` Source/text exposed messages equivalent to:

- username/password required and invalid username or password;
- server error;
- username or email cannot be empty;
- fill all fields;
- password must be at least 12 characters;
- passwords do not match;
- username, email and password cannot be empty.

Exact localization timing, field-level placement and server response schema are
`[UNKNOWN]`.

## Account-gated surfaces

The offline guide says Google login/PWA access is required for downloads. Story
bookmark, history persistence, comment submission and quota ownership may also
be account/device dependent, but this research does not assert their exact
gate. Public UI evidence only is included.

## Clone security requirements

`[INFERRED]` Use server-side session/token handling with secure, HttpOnly,
SameSite cookies where appropriate; never store raw passwords; rate-limit login
and reset; avoid leaking whether an email exists; validate length/format on
server; add CSRF protection for cookie-authenticated mutations; log security
events without secrets; require explicit user confirmation before account or
notification side effects.

## Accessibility requirements

Dialogs need labelled controls, focus trap/return, Escape/close behavior,
keyboard navigation, password visibility affordance if provided, and announced
validation. Google OAuth must clearly identify the external destination and
failure/cancel state.
