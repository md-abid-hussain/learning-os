# Design audit, 2026-11-26: shell, Home, Welcome, Settings

Walked as a fresh guest in the in-app browser pane (1024 px desktop pane and a 390 px phone; the pane cannot show 1280 px). Screenshots are scaled by the tool.

| Finding | Before | After | PR |
|---|---|---|---|
| Phone: no account menu, Jobs, Settings, Notes, sign in | `home-phone-before.jpg` | `home-phone-after-topbar.jpg`, `phone-account-menu-after.jpg`, `phone-jobs-after.jpg` | #253 |
| Settings said a guest's notes "stay on this device first", no sign-in | `settings-before.jpg` | text and a "Sign in to keep it" link (no new shot) | #253 |
| Route sheet: "Kernel" jargon, long Lab label | `route-sheet-before.jpg` | copy only | #253 |
| Home: two omnibars; tall empty cards | `home-desktop-before.jpg`, `home-desktop-before-scrolled.jpg` | `home-desktop-after-courses.jpg` | #262 |
| Home: one Up next, three demo courses; two mics on phone | `home-phone-before.jpg` | `home-desktop-after-courses.jpg`, `home-phone-after-one-mic.jpg` | this PR |
| Welcome (looked polished, no change) | `welcome-desktop.jpg` | | |
