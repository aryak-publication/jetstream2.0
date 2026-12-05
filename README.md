# JETSTREAM — Full runnable local application source

This package contains the complete source for the **working local-first Jetstream MVP**: web UI, Node.js server, account registration/login, guest access, Master/Admin role management, three-factor Master unlock, local document indexing/search, saved searches, and account/session storage.

It is not a finished commercial search engine or a replacement for Google. It searches text-based files that you choose to index. Live websites require internet access. The Windows desktop wrapper and native C/C++/C#/Java/Python modules are separate future integrations; the actual working product in this package is the Node.js web application.

## Requirements
- Node.js 20 or newer
- Visual Studio Code (recommended)

## Start
1. Extract this ZIP.
2. Open `JETSTREAM_FULL` in VS Code.
3. Open the integrated terminal.
4. Run `cd app`
5. Run `npm start`
6. Visit `http://localhost:4173`

On first launch, the server creates `app/data/` and generates a `master-setup.txt` file containing one-time setup credentials. Open that file and use those three values on the Master unlock screen. Change them by setting `MASTER_FACTOR_1`, `MASTER_FACTOR_2`, and `MASTER_FACTOR_3` environment variables before launch. Do not publish the setup file or `.env`.

The initial master username is `master`. Create a normal user through Register. Guest access is available from the login page.

## Features implemented
- Registration and login with scrypt password hashing
- Guest sessions
- Master unlock requiring three separate factors
- Master can create admins, ban/unban, suspend/restore, delete accounts
- Admins can manage regular users and guests, but cannot manage Master or other admins
- Master active/inactive access gate
- 24/7 operation (no time-of-day lockout)
- Choose a local folder and index `.txt`, `.md`, `.html`, `.htm`, `.json`, `.csv`, `.log` files
- Offline search over indexed documents
- Save and delete personal searches
- JSON-backed persistence for local development

## Security and deployment notes
This is a local development build. Before exposing it to the internet, add HTTPS behind a reverse proxy, a production database, CSRF protection, rate limiting, secure session cookies, account recovery, audit logging, backups, and security review. Keep all credentials out of GitHub. Do not reuse credentials previously pasted into chats or source code; rotate them.

For desktop + web sharing, run this backend on a trusted server and point both clients at it. This package does not yet include a production Windows desktop client or remote multi-device deployment configuration.
