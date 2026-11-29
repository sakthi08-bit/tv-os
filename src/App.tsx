import {useCallback, useEffect, useState} from 'react';
import {
  Check,
  Copy,
  Cpu,
  ExternalLink,
  FileCode2,
  HardDrive,
  Monitor,
  RefreshCw,
  Smartphone,
  Terminal,
  Tv,
} from 'lucide-react';

type ActiveView = 'live' | 'telemetry' | 'builder';

interface SystemStats {
  hostname: string;
  platform: string;
  arch: string;
  release: string;
  uptimeSeconds: number;
  cpuCores: number;
  cpuModel: string;
  cpuPercent: number | null;
  memory: {
    totalMb: number;
    usedMb: number;
    availableMb: number;
    usagePercent: number;
    swapTotalMb: number;
    swapUsedMb: number;
    zramActive: boolean;
  };
  temperature: {celsius: number | null; available: boolean};
  storage: {
    mount: string;
    totalGb: number;
    usedGb: number;
    availableGb: number;
    usagePercent: number;
  } | null;
  network: Array<{name: string; address: string; mac: string}>;
  dns: string[];
  capabilities: Record<string, boolean | string | null>;
  connections: {tvScreens: number; remotes: number};
}

interface BuildFileItem {
  path: string;
  content: string;
}

export default function App() {
  const [view, setView] = useState<ActiveView>('live');
  const [showRemoteDrawer, setShowRemoteDrawer] = useState(true);
  const [pinInfo, setPinInfo] = useState<{pin: string; lanUrl: string} | null>(null);
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [buildFiles, setBuildFiles] = useState<BuildFileItem[]>([]);
  const [selectedFile, setSelectedFile] = useState<string>('build-image.sh');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const loadPin = useCallback(async () => {
    try {
      const resp = await fetch('/api/remote/pin');
      if (resp.ok) {
        const data = await resp.json();
        setPinInfo({pin: data.pin, lanUrl: data.lanUrl});
      }
    } catch {
      // ignore transient startup
    }
  }, []);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const resp = await fetch('/api/system/stats');
      if (resp.ok) {
        setStats(await resp.json());
      }
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const loadBuildFiles = useCallback(async () => {
    try {
      const resp = await fetch('/api/build-files');
      if (resp.ok) {
        const data = await resp.json();
        setBuildFiles(data.files || []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadPin();
    void loadStats();
    void loadBuildFiles();
    const timer = setInterval(() => {
      void loadStats();
    }, 5000);
    return () => clearInterval(timer);
  }, [loadPin, loadStats, loadBuildFiles]);

  const sendCecKey = async (type: string) => {
    await fetch('/api/cec/key', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({type}),
    });
  };

  const activeBuildFile = buildFiles.find((f) => f.path === selectedFile) || buildFiles[0];

  const copyFileContent = async () => {
    if (!activeBuildFile) return;
    await navigator.clipboard.writeText(activeBuildFile.content);
    setCopiedPath(activeBuildFile.path);
    setTimeout(() => setCopiedPath(null), 2000);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Three-Zone Top Bar */}
      <header className="border-b border-slate-800 bg-slate-950/90 px-6 py-3.5 flex items-center justify-between gap-8">
        <a
          href="#live"
          onClick={(e) => {
            e.preventDefault();
            setView('live');
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 flex items-center gap-2.5"
        >
          <Tv className="w-5 h-5 text-blue-500" />
          <span>NovaTV OS</span>
        </a>

        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            onClick={() => setView('live')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              view === 'live'
                ? 'text-slate-100 border-b-2 border-blue-500'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Live OS
          </button>
          <button
            onClick={() => setView('telemetry')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              view === 'telemetry'
                ? 'text-slate-100 border-b-2 border-blue-500'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Hardware &amp; Telemetry
          </button>
          <button
            onClick={() => setView('builder')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              view === 'builder'
                ? 'text-slate-100 border-b-2 border-blue-500'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Image Builder &amp; Docs
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <a
            href="/tv"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>Open Kiosk View</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
        {view === 'live' && (
          <div className="flex flex-col gap-4">
            {/* Compact Interactive Controls Row */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-2 border-b border-slate-800/80">
              <div className="text-sm text-slate-400">
                <span className="text-slate-200 font-medium">Pi Zero 2 W Kiosk Preview</span>
                <span className="mx-2 text-slate-600">·</span>
                <span>Vanilla HTML/CSS/JS Frontend</span>
                <span className="mx-2 text-slate-600">·</span>
                <span>Use keyboard arrows or smartphone remote</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => void sendCecKey('nav:home')}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  CEC Home
                </button>
                <button
                  onClick={() => void sendCecKey('nav:back')}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  CEC Back
                </button>
                <button
                  onClick={() => setShowRemoteDrawer((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Smartphone className="w-3.5 h-3.5 text-blue-400" />
                  <span>{showRemoteDrawer ? 'Hide Phone Remote' : 'Show Phone Remote'}</span>
                </button>
              </div>
            </div>

            {/* Live TV Frame + Live WebSocket Smartphone Remote */}
            <div className={`grid gap-6 items-stretch ${showRemoteDrawer ? 'lg:grid-cols-[1fr_340px]' : 'grid-cols-1'}`}>
              <div className="rounded-xl overflow-hidden border border-slate-800 bg-black aspect-video w-full">
                <iframe
                  title="NovaTV OS Live Interface"
                  src="/tv"
                  className="w-full h-full border-0"
                />
              </div>

              {showRemoteDrawer && (
                <aside className="rounded-xl border border-slate-800 bg-slate-900 flex flex-col overflow-hidden">
                  <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold text-slate-100">Smartphone Remote</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        Pairing PIN:{' '}
                        <span className="font-mono font-semibold text-blue-400 tabular-nums">
                          {pinInfo?.pin ?? '------'}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => void loadPin()}
                      title="Refresh PIN"
                      className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex-1 min-h-[500px] bg-slate-950">
                    <iframe
                      title="NovaTV Smartphone Remote"
                      src="/remote"
                      className="w-full h-full border-0"
                    />
                  </div>
                </aside>
              )}
            </div>
          </div>
        )}

        {view === 'telemetry' && (
          <div className="flex flex-col gap-8">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-100">
                  Live Host Linux Telemetry &amp; Hardware Matrix
                </h1>
                <p className="text-sm text-slate-400 mt-1">
                  Real measurements read directly from /proc, /sys, and df. Unavailable Pi-specific hardware is reported honestly.
                </p>
              </div>
              <button
                onClick={() => void loadStats()}
                disabled={statsLoading}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${statsLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {/* Real Telemetry Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Cpu className="w-4 h-4 text-blue-400" />
                  <span>CPU Utilization</span>
                </div>
                <div className="font-mono text-2xl font-semibold text-slate-100 mt-2 tabular-nums">
                  {stats?.cpuPercent !== null && stats?.cpuPercent !== undefined ? `${stats.cpuPercent}%` : 'Unavailable'}
                </div>
                <div className="text-xs text-slate-400 mt-1 truncate">
                  {stats ? `${stats.cpuCores} cores · ${stats.arch}` : 'Loading...'}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Monitor className="w-4 h-4 text-blue-400" />
                  <span>Memory &amp; ZRAM</span>
                </div>
                <div className="font-mono text-2xl font-semibold text-slate-100 mt-2 tabular-nums">
                  {stats ? `${stats.memory.usedMb} / ${stats.memory.totalMb} MB` : 'Loading...'}
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {stats?.memory.zramActive ? 'ZRAM LZ4 Active' : `Swap ${stats?.memory.swapUsedMb ?? 0}/${stats?.memory.swapTotalMb ?? 0} MB`}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <HardDrive className="w-4 h-4 text-blue-400" />
                  <span>Root Storage</span>
                </div>
                <div className="font-mono text-2xl font-semibold text-slate-100 mt-2 tabular-nums">
                  {stats?.storage ? `${stats.storage.usedGb} / ${stats.storage.totalGb} GB` : 'Unavailable'}
                </div>
                <div className="text-xs text-slate-400 mt-1 tabular-nums">
                  {stats?.storage ? `${stats.storage.usagePercent}% used on ${stats.storage.mount}` : 'Storage probe'}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Terminal className="w-4 h-4 text-blue-400" />
                  <span>Thermal &amp; Kernel</span>
                </div>
                <div className="font-mono text-2xl font-semibold text-slate-100 mt-2 tabular-nums">
                  {stats?.temperature.available ? `${stats.temperature.celsius}°C` : 'No sensor'}
                </div>
                <div className="text-xs text-slate-400 mt-1 truncate font-mono">
                  {stats?.release ?? 'Linux'}
                </div>
              </div>
            </div>

            {/* Subsystem Probe Table */}
            <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800">
                <h2 className="font-display text-base font-semibold">Host Linux Subsystem Probes</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-950/60 text-xs text-slate-400">
                    <tr>
                      <th className="px-5 py-3 font-medium">Subsystem / Binary</th>
                      <th className="px-5 py-3 font-medium">Current Host Status</th>
                      <th className="px-5 py-3 font-medium">Pi Zero 2 W Target Role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {[
                      ['nmcli (NetworkManager)', stats?.capabilities.nmcli ? 'Available' : 'Not installed in container', 'Wi-Fi scan, connect, and DNS inspection'],
                      ['bluetoothctl (BlueZ)', stats?.capabilities.bluetoothctl ? 'Available' : 'Not installed in container', 'Bluetooth remote & speaker pairing'],
                      ['xrandr (X11 KMS)', stats?.capabilities.xrandr ? 'Available' : 'Headless container (no X11)', 'HDMI 720p/1080p resolution & refresh rate'],
                      ['mpv (Media Engine)', stats?.capabilities.mpv ? 'Available' : 'Not installed (HTML5 fallback active)', 'Hardware-accelerated local/USB movie playback'],
                      ['cec-client (HDMI-CEC)', stats?.capabilities.cecClient ? 'Available' : 'Not installed in container', 'TV remote D-pad control over HDMI'],
                      ['Audio Mixer', stats?.capabilities.audio ? String(stats.capabilities.audio) : 'Not detected in container', 'HDMI/ALSA volume & mute control'],
                    ].map(([name, status, role]) => (
                      <tr key={name}>
                        <td className="px-5 py-3 font-medium text-slate-200">{name}</td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-300">{status}</td>
                        <td className="px-5 py-3 text-slate-400">{role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {view === 'builder' && (
          <div className="flex flex-col gap-6">
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 flex flex-col gap-2">
              <h1 className="font-display text-xl font-bold text-slate-100">
                Raspberry Pi Zero 2 W Image Build System (pi-gen)
              </h1>
              <p className="text-sm text-slate-300 leading-relaxed max-w-4xl">
                Because this cloud sandbox runs an unprivileged x86_64 container without kernel loop-mount permissions or ARM emulation binaries, no synthetic <code className="text-blue-400">.img</code> file is fabricated here. Run <code className="text-blue-400">sudo ./build-image.sh</code> on Ubuntu/Debian Linux or trigger the included GitHub Actions workflow to compile and verify <code className="text-blue-400">NovaTV-OS-v1.0-PiZero2W.img.xz</code> and its SHA-256 checksum.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-6 items-start">
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 flex flex-col gap-1 max-h-[620px] overflow-y-auto">
                <div className="px-3 py-2 text-xs font-semibold text-slate-400">Build Scripts &amp; Docs</div>
                {buildFiles.map((f) => (
                  <button
                    key={f.path}
                    onClick={() => setSelectedFile(f.path)}
                    className={`flex items-center gap-2.5 text-left px-3 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
                      selectedFile === f.path
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{f.path}</span>
                  </button>
                ))}
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden flex flex-col">
                <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between gap-4">
                  <span className="font-mono text-xs text-slate-200 truncate">
                    {activeBuildFile?.path ?? 'Loading...'}
                  </span>
                  <button
                    onClick={() => void copyFileContent()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 rounded-lg text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedPath === activeBuildFile?.path ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy File</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-5 text-xs font-mono text-slate-200 overflow-x-auto max-h-[560px] leading-relaxed">
                  {activeBuildFile?.content ?? ''}
                </pre>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
