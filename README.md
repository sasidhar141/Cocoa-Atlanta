# Cocoa Atlanta

A standalone Astro site for the Cocoa Atlanta event. The home page is at `/`. All source files and images used by the site are inside this folder.

## Run locally

Install Node.js 24, then open a terminal in this folder.

```sh
npm ci
npm run dev
```

Visit http://localhost:4321. To build and run the production server, use `npm run build` and `npm start`.

## Edit the event

Update the `event` object in `src/pages/index.astro` with the confirmed date, hours, venue, directions URL, schedule, sponsors and FAQ. The current date, venue and schedule are unconfirmed. Replace the illustrative `src/assets/atlanta/venue.jpg` and standard Cocoa `logo.png` when Atlanta assets are available. Update the photo and logo alt text in the page as needed.

The signup button uses the shared Cocoa form in `src/lib/site.ts`. Confirm that Atlanta is available on the form before publishing.

## Optional event map

The map loads tiles from OpenStreetMap. To show approved event pins, copy `.env.example` to `.env` and configure the sanitized map Airtable base as described in `AIRTABLE.md`. Without credentials the map has no event pins. External map tiles and Google Fonts require internet access.

## Deployment

The production server uses the Astro Node adapter. The included Dockerfile builds and runs it on port 4321. Set `HOST` and `PORT` as needed for your host.

## Open the redesigned HTML directly

Double-click `Cocoa Atlanta.html` to open the standalone website. It has its own design, embedded artwork and photo, scroll parallax, and reduced-motion support. No server or installation is required.

Edit this HTML file to update the redesigned site. Event dates and venue remain unconfirmed. Signup links require internet access.

The Astro project and its export script remain available separately. Running the Astro export script with its default output will overwrite the redesigned HTML, so choose a different output filename if you want to export the original Astro design.