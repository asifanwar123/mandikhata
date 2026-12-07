import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distPath = path.join(rootDir, 'dist');
const indexHtmlPath = path.join(distPath, 'index.html');

async function ensureFrontendBuild() {
  if (fs.existsSync(indexHtmlPath)) {
    return;
  }
  console.log('dist/index.html not found. Building frontend with Vite...');
  const { build } = await import('vite');
  await build({
    root: rootDir,
    configFile: path.join(rootDir, 'vite.config.ts'),
  });
}

async function startServer() {
  try {
    await ensureFrontendBuild();
  } catch (err) {
    console.error('Frontend build check failed:', err);
  }

  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.static(distPath));

  app.get('/', (_req, res) => {
    if (fs.existsSync(indexHtmlPath)) {
      return res.sendFile(indexHtmlPath);
    }
    return res
      .status(500)
      .send('Frontend build not found (dist/index.html missing). Run npm run build.');
  });

  app.use((_req, res) => {
    if (fs.existsSync(indexHtmlPath)) {
      return res.sendFile(indexHtmlPath);
    }
    return res
      .status(500)
      .send('Frontend build not found (dist/index.html missing). Run npm run build.');
  });

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
