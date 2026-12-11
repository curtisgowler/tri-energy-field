# Tri-Energy SMS field app (offline mode)

Optional "Download for offline" version of the Tri-Energy Safety Management System.
Opens with no signal, keeps field forms on the phone and sends them when signal returns.

- Code only. No worker data is stored in this repo.
- The app talks to the Wix site through one back-end door (`/_functions/field`) using a per-phone key.
- Release: bump `VERSION` in `sw.js`, push to `main`. Phones pick it up next time they open with signal.
