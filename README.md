# 678BD Game Showcase

A mobile-friendly, free-to-play game showcase with an admin panel. This is a catalog/demo site only: it does not implement real-money betting, deposits, withdrawals, or payment processing.

## Run locally
1. Install Node.js 18 or newer.
2. Copy `.env.example` to `.env`.
3. Set a strong `ADMIN_PASSWORD` and a long random `SESSION_SECRET`.
4. Run `npm install`
5. Run `npm start`
6. Open `http://localhost:3000`; admin: `http://localhost:3000/admin/login`.

The admin user is created on first start only when `ADMIN_USERNAME` and `ADMIN_PASSWORD` are configured. If you start without a password, set it in `.env` and restart.

## Deploy on Render
1. Upload this folder to a GitHub repository.
2. In Render, create a **Web Service** connected to that repository.
3. Build command: `npm install`
4. Start command: `npm start`
5. Add environment variables: `NODE_ENV=production`, `ADMIN_USERNAME`, a strong `ADMIN_PASSWORD`, and a long random `SESSION_SECRET`.
6. For persistent SQLite data and image uploads, attach a persistent disk mounted at `/var/data`, then set `DB_PATH=/var/data/site.sqlite` and `UPLOAD_DIR=/var/data/uploads`.
7. Deploy, then open the Render URL and visit `/admin/login`.

Important: without a persistent disk, uploaded files and local SQLite data can be lost on redeploy/restart depending on the host. Free hosting availability and terms can change. Use a unique password and never share admin credentials.

## Admin features
- Add, edit, hide, and delete games
- Add and delete categories
- Add and delete homepage banners
- Upload game thumbnails (JPG, PNG, WEBP, GIF; max 3 MB) or use image URLs
- View basic counts

## Notes
- This starter includes basic session authentication and login rate limiting. Before public production use, add CSRF protection, stronger validation, backups, and an external managed database/storage if needed.
