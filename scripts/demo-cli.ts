import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(scriptDir, '..', '.env') });
dotenv.config();

const REQUEST_TIMEOUT_MS = 30_000;
const HEALTH_TIMEOUT_MS = 4_000;

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

interface ActionResult {
  ok: boolean;
  status: number;
  summary: string;
}

interface DemoAction {
  key: '1' | '2' | '3' | 'R';
  label: string;
  description: string;
  endpoint: string;
}

const DEMO_ACTIONS: readonly DemoAction[] = [
  {
    key: '1',
    label: 'Scene 1',
    description: 'Voice Note -> Private Note Transcript -> Stim-Free Cutting Stack (4,830 EGP)',
    endpoint: '/api/demo/trigger/scene1',
  },
  {
    key: '2',
    label: 'Scene 2',
    description: 'J&T Webhook Failed -> Rescue -> Saved Return (KPI 7 -> 8)',
    endpoint: '/api/demo/trigger/scene2',
  },
  {
    key: '3',
    label: 'Scene 3',
    description: 'Day-58 Refill + FEFO 20% Upsell -> EO-90158 (1,830 EGP) -> Google Ads Flash',
    endpoint: '/api/demo/trigger/scene3',
  },
  {
    key: 'R',
    label: 'Reset',
    description: 'Reset showcase conversations, labels, DB orders, and KPI snapshot to baseline',
    endpoint: '/api/demo/reset',
  },
];

function getServerBaseUrl(): string {
  const explicitUrl = (process.env.DEMO_SERVER_URL ?? '').trim();
  if (explicitUrl) {
    return explicitUrl.replace(/\/+$/, '');
  }
  const port = (process.env.SERVER_PORT ?? '4000').trim();
  return `http://localhost:${port}`;
}

function formatJsonSummary(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) {
    return 'Completed.';
  }
  const entries = Object.entries(payload as Record<string, unknown>);
  if (entries.length === 0) {
    return 'Completed.';
  }
  return entries
    .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' | ');
}

async function checkHealth(baseUrl: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function triggerAction(baseUrl: string, action: DemoAction): Promise<ActionResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl}${action.endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed: unknown = null;
    if (rawText.trim().length > 0) {
      try {
        parsed = JSON.parse(rawText) as unknown;
      } catch {
        parsed = rawText;
      }
    }

    if (!response.ok) {
      const errorBody = parsed as ApiErrorBody | null;
      const code = errorBody?.error?.code ?? `HTTP_${response.status}`;
      const message =
        errorBody?.error?.message ??
        (response.status === 404
          ? 'Demo endpoints are disabled. Ensure APP_MODE=demo on the server.'
          : rawText || response.statusText);
      return {
        ok: false,
        status: response.status,
        summary: `[${code}] ${message}`,
      };
    }

    return {
      ok: true,
      status: response.status,
      summary: formatJsonSummary(parsed),
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      status: 0,
      summary: `Server unreachable at ${baseUrl}. Start it with "npm run dev:server". (${message})`,
    };
  } finally {
    clearTimeout(timer);
  }
}

function renderBanner(baseUrl: string, serverOnline: boolean): void {
  const statusLabel = serverOnline ? 'ONLINE' : 'UNREACHABLE';
  console.log('');
  console.log('==============================================================');
  console.log('  Iron Fuel Supplements - Live Demo Controller');
  console.log(`  Server: ${baseUrl} [${statusLabel}]`);
  console.log('==============================================================');
  for (const action of DEMO_ACTIONS) {
    console.log(`  [${action.key}] ${action.label.padEnd(7)}  ${action.description}`);
  }
  console.log('  [Q] Quit     Exit demo controller');
  console.log('--------------------------------------------------------------');
  console.log('Press a single key (1, 2, 3, R, Q):');
}

function findActionByKey(rawInput: string): DemoAction | undefined {
  const normalized = rawInput.trim().toUpperCase();
  return DEMO_ACTIONS.find((action) => action.key === normalized);
}

async function runOneShot(baseUrl: string, arg: string): Promise<void> {
  const flagMap = new Map<string, '1' | '2' | '3' | 'R'>([
    ['--scene1', '1'],
    ['--scene2', '2'],
    ['--scene3', '3'],
    ['--reset', 'R'],
  ]);

  if (arg === '--help' || arg === '-h') {
    console.log('Usage: npm run demo -- [--scene1 | --scene2 | --scene3 | --reset | --help]');
    return;
  }

  const key = flagMap.get(arg);
  if (!key) {
    throw new Error(`Unknown option "${arg}". Use --help for supported flags.`);
  }

  const action = DEMO_ACTIONS.find((item) => item.key === key);
  if (!action) {
    throw new Error(`Action "${key}" not configured.`);
  }

  console.log(`Running ${action.label}: ${action.description}`);
  const result = await triggerAction(baseUrl, action);
  if (result.ok) {
    console.log(`OK (${result.status}): ${result.summary}`);
    return;
  }

  console.error(`FAIL (${result.status}): ${result.summary}`);
  process.exitCode = 1;
}

async function runInteractive(baseUrl: string): Promise<void> {
  const online = await checkHealth(baseUrl);
  renderBanner(baseUrl, online);

  if (!online) {
    console.log('Hint: Start the automation server with "npm run dev:server" before pressing 1/2/3.');
  }

  let isBusy = false;

  const handleKey = async (input: string, cleanup: () => void): Promise<void> => {
    const normalized = input.trim().toUpperCase();
    if (!normalized) {
      return;
    }

    if (normalized === 'Q' || normalized === '\u0003') {
      console.log('Exiting demo controller.');
      cleanup();
      return;
    }

    const action = findActionByKey(normalized);
    if (!action) {
      console.log(`Ignored key "${normalized}". Choose 1, 2, 3, R, or Q.`);
      return;
    }

    if (isBusy) {
      console.log('Another action is currently running. Wait for it to finish.');
      return;
    }

    isBusy = true;
    const startedAt = Date.now();
    console.log(`\n> Triggering [${action.key}] ${action.label}...`);
    try {
      const result = await triggerAction(baseUrl, action);
      const elapsedMs = Date.now() - startedAt;
      if (result.ok) {
        console.log(`  SUCCESS (${elapsedMs}ms) - ${result.summary}`);
      } else {
        console.error(`  ERROR (${elapsedMs}ms) - ${result.summary}`);
      }
    } finally {
      isBusy = false;
      console.log('\nReady for next key (1, 2, 3, R, Q):');
    }
  };

  await new Promise<void>((resolve) => {
    if (process.stdin.isTTY) {
      readline.emitKeypressEvents(process.stdin);
      process.stdin.setRawMode(true);
      process.stdin.resume();

      const cleanup = (): void => {
        process.stdin.removeListener('keypress', onKeypress);
        process.stdin.setRawMode(false);
        process.stdin.pause();
        resolve();
      };

      const onKeypress = (str: string, key: readline.Key): void => {
        if (key.ctrl && key.name === 'c') {
          cleanup();
          return;
        }
        const token = str || key.name || '';
        void handleKey(token, cleanup);
      };

      process.stdin.on('keypress', onKeypress);
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    const cleanup = (): void => {
      rl.close();
      resolve();
    };

    rl.on('line', (line: string) => {
      void handleKey(line, cleanup);
    });
    rl.on('close', () => resolve());
  });
}

async function main(): Promise<void> {
  const baseUrl = getServerBaseUrl();
  const args = process.argv.slice(2);

  if (args.length > 0 && args[0] !== undefined) {
    await runOneShot(baseUrl, args[0]);
    return;
  }

  await runInteractive(baseUrl);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Demo CLI failed: ${message}`);
  process.exitCode = 1;
});
