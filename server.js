// Plesk Node.js startup file. In Plesk: Application Startup File = server.js
// Run `npm run build` once before starting.
const { createServer } = require('http');
const next = require('next');

const port = parseInt(process.env.PORT || '3000', 10);
const app = next({ dev: false });
const handle = app.getRequestHandler();

app.prepare().then(async () => {
  try {
    const { runMigrateV005 } = await import('./scripts/migrate-v005.mjs');
    await runMigrateV005();
  } catch (err) {
    console.error('Startup DB migration warning:', err && err.message ? err.message : err);
  }
  createServer((req, res) => handle(req, res)).listen(port, () => {
    console.log('Safety Alchemist listening on ' + port);
  });
});
