import express from 'express';
import http from 'http';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '.env') });

const PORT = Number(process.env.PORT || 3000);
// Port 8000 is reserved by the container control-plane-api; use CIVICROOT_BACKEND_PORT (default 8001).
const rawBackendPort = Number(process.env.CIVICROOT_BACKEND_PORT || 8001);
const BACKEND_PORT = rawBackendPort === 8000 ? 8001 : rawBackendPort;
const BACKEND_HOST = '127.0.0.1';

let backendProcess: ChildProcess | null = null;
let backendReady = false;
let backendLastError: string | null = null;
let backendInitPromise: Promise<boolean> | null = null;

function isBackendHealthy(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(
      `http://${BACKEND_HOST}:${BACKEND_PORT}/api/v1/health`,
      { timeout: 1200 },
      (res) => {
        let body = '';
        res.on('data', (c) => {
          body += c;
        });
        res.on('end', () => {
          resolve(res.statusCode === 200 && body.includes('Relate'));
        });
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function runProcess(cmd: string, args: string[], cwd: string): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    });
    let output = '';
    child.stdout?.on('data', (c) => {
      const s = String(c);
      output += s;
      process.stdout.write(`[py-setup] ${s}`);
    });
    child.stderr?.on('data', (c) => {
      const s = String(c);
      output += s;
      process.stderr.write(`[py-setup] ${s}`);
    });
    child.on('error', (err) => {
      resolve({ code: 1, output: err.message });
    });
    child.on('exit', (code) => {
      resolve({ code: code ?? 1, output });
    });
  });
}

async function ensurePythonBackendEnv(): Promise<string> {
  const backendDir = path.join(__dirname, 'backend');
  const venvDir = path.join(backendDir, '.venv');
  const venvPython = path.join(venvDir, 'bin', 'python');
  const venvPip = path.join(venvDir, 'bin', 'pip');
  const reqFile = path.join(backendDir, 'requirements.txt');

  if (fs.existsSync(venvPython)) {
    const check = await runProcess(
      venvPython,
      ['-c', 'import uvicorn, fastapi, relate, pydantic, dotenv'],
      backendDir
    );
    if (check.code === 0) {
      return venvPython;
    }
  }

  console.log('[server] Bootstrapping Python virtualenv in backend/.venv...');
  if (!fs.existsSync(venvPython)) {
    const venvRes = await runProcess('python3', ['-m', 'venv', '--without-pip', venvDir], backendDir);
    if (venvRes.code !== 0) {
      throw new Error(`Failed to create backend/.venv: ${venvRes.output.slice(-300)}`);
    }
  }

  if (!fs.existsSync(venvPip)) {
    const ensurePip = await runProcess(venvPython, ['-m', 'ensurepip', '--upgrade'], backendDir);
    if (ensurePip.code !== 0) {
      const getPipPath = '/tmp/civicroot-get-pip.py';
      const dl = await runProcess(
        'curl',
        ['-fsSL', 'https://bootstrap.pypa.io/get-pip.py', '-o', getPipPath],
        backendDir
      );
      if (dl.code !== 0) {
        throw new Error(`Failed to download get-pip.py: ${dl.output.slice(-300)}`);
      }
      const instPip = await runProcess(venvPython, [getPipPath], backendDir);
      try {
        fs.unlinkSync(getPipPath);
      } catch {
        // ignore cleanup failure
      }
      if (instPip.code !== 0) {
        throw new Error(`Failed to install pip in backend/.venv: ${instPip.output.slice(-300)}`);
      }
    }
  }

  console.log('[server] Installing backend/requirements.txt into backend/.venv...');
  const pipRes = await runProcess(
    venvPip,
    ['install', '--no-cache-dir', '-r', reqFile],
    backendDir
  );
  if (pipRes.code !== 0) {
    throw new Error(`Failed to install Python dependencies: ${pipRes.output.slice(-300)}`);
  }

  return venvPython;
}

function startPythonBackend(): Promise<boolean> {
  if (backendInitPromise) return backendInitPromise;

  backendInitPromise = (async () => {
    if (await isBackendHealthy()) {
      backendReady = true;
      backendLastError = null;
      console.log(`[server] FastAPI backend already healthy on ${BACKEND_HOST}:${BACKEND_PORT}`);
      return true;
    }

    const backendDir = path.join(__dirname, 'backend');
    let pythonBin: string;
    try {
      pythonBin = await ensurePythonBackendEnv();
    } catch (err) {
      backendLastError = err instanceof Error ? err.message : String(err);
      console.error('[server] Python environment setup failed:', backendLastError);
      backendInitPromise = null;
      return false;
    }

    backendLastError = null;
    console.log(
      `[server] Starting CIVICROOT FastAPI + Relate backend on ${BACKEND_HOST}:${BACKEND_PORT} via ${pythonBin}...`
    );
    backendProcess = spawn(
      pythonBin,
      ['-m', 'uvicorn', 'app.main:app', '--host', BACKEND_HOST, '--port', String(BACKEND_PORT)],
      {
        cwd: backendDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PYTHONUNBUFFERED: '1' },
      }
    );

    backendProcess.stdout?.on('data', (chunk) => {
      process.stdout.write(`[fastapi] ${chunk}`);
    });
    backendProcess.stderr?.on('data', (chunk) => {
      const msg = String(chunk);
      process.stderr.write(`[fastapi] ${msg}`);
      if (msg.includes('Error') || msg.includes('No module named')) {
        backendLastError = msg.trim().slice(0, 300);
      }
    });
    backendProcess.on('exit', (code) => {
      console.log(`[server] FastAPI process exited with code ${code}`);
      backendReady = false;
      backendProcess = null;
      backendInitPromise = null;
      if (code !== 0 && !backendLastError) {
        backendLastError = `FastAPI exited with code ${code}`;
      }
    });

    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (await isBackendHealthy()) {
        backendReady = true;
        backendLastError = null;
        console.log(`[server] FastAPI + Relate backend is ready on ${BACKEND_HOST}:${BACKEND_PORT}`);
        return true;
      }
      if (!backendProcess) {
        backendInitPromise = null;
        return false;
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    backendLastError = 'FastAPI backend startup timed out.';
    console.warn(`[server] ${backendLastError}`);
    backendInitPromise = null;
    return false;
  })();

  return backendInitPromise;
}

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY' || key.trim().length < 10) {
    return null;
  }
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();

  app.get('/healthz', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      backend_ready: backendReady,
      backend_port: BACKEND_PORT,
      backend_error: backendLastError,
    });
  });

  // Optional Gemini-assisted narrative & extraction enrichment (never blocks core engine)
  app.get('/api/v1/ai/status', (_req, res) => {
    const hasKey = getGeminiClient() !== null;
    res.json({
      optional_llm_configured: hasKey,
      engine: hasKey
        ? 'Deterministic Relate Engine + Optional Gemini Enhancement'
        : 'Deterministic Relate Graph & Rule Engine (Standalone)',
    });
  });

  app.post('/api/v1/ai/enhance-complaint', express.json(), async (req, res) => {
    const client = getGeminiClient();
    if (!client) {
      return res.json({
        enhanced: false,
        reason: 'Optional GEMINI_API_KEY not configured; using deterministic extraction.',
      });
    }
    try {
      const { title = '', description = '' } = req.body || {};
      const response = await client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Extract structured municipal infrastructure intelligence from this citizen complaint.\nTitle: ${title}\nDescription: ${description}`,
        config: {
          systemInstruction:
            'You are a municipal infrastructure triage analyst. Identify the core issue, suspected infrastructure type, neighbourhood if mentioned, severity cues, and concise keywords. Never invent confirmed causation.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              infrastructure_type: { type: Type.STRING },
              keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              severity_rationale: { type: Type.STRING },
            },
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '{}').trim());
      return res.json({ enhanced: true, data: parsed });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return res.json({ enhanced: false, reason: message });
    }
  });

  // Reverse proxy all other /api/* traffic to Python FastAPI + Relate backend
  app.use('/api', async (req, res) => {
    if (!backendReady) {
      const ready = await startPythonBackend();
      if (!ready) {
        return res.status(500).json({
          detail: backendLastError
            ? `CIVICROOT backend service is starting or unavailable: ${backendLastError}`
            : 'CIVICROOT backend service is currently unavailable.',
          code: 'BACKEND_UNAVAILABLE',
        });
      }
    }

    const targetPath = req.originalUrl;
    const headers: Record<string, string | string[] | undefined> = {
      ...req.headers,
      host: `${BACKEND_HOST}:${BACKEND_PORT}`,
    };
    delete headers['authorization'];

    const proxyReq = http.request(
      {
        hostname: BACKEND_HOST,
        port: BACKEND_PORT,
        path: targetPath,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      }
    );

    proxyReq.on('error', (err) => {
      console.error('[proxy error]', err.message);
      backendReady = false;
      if (!res.headersSent) {
        res.status(500).json({
          detail: 'Unable to reach CIVICROOT backend service. Please retry.',
          code: 'BACKEND_UNREACHABLE',
        });
      }
    });

    req.pipe(proxyReq, { end: true });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Bind port 3000 immediately so control-plane health checks pass without waiting on Python startup
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] CIVICROOT running on http://0.0.0.0:${PORT}`);
    startPythonBackend().catch((err) => {
      console.error('[server] Background Python backend start failed:', err);
    });
  });

  const shutdown = () => {
    console.log('[server] Shutting down CIVICROOT...');
    server.close();
    if (backendProcess && !backendProcess.killed) {
      backendProcess.kill('SIGTERM');
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
