export type Scope = "global" | "project";

export interface DetectionResult {
  present: boolean;
  onPath: boolean;
  version?: string;
  configPaths: { global?: string; project?: string };
  notes?: string[];
}

export interface InstallState {
  installed: boolean;
  installedVersion?: string;
  latestVersion?: string;
  upToDate?: boolean;
}

/** Options for the read-only probes, `detect()` and `getInstallState()`. */
export interface ProbeOptions {
  /** Kill any CLI a probe spawns after this long. Defaults to `PROBE_TIMEOUT_MS`. */
  timeoutMs?: number;
  /** Also fetch the latest published version over the network. Defaults to true. */
  checkLatest?: boolean;
}

export type LogLevel = "info" | "warning" | "error" | "debug";

export interface InstallOptions {
  scope: Scope;
  force: boolean;
  dryRun: boolean;
  logger: (message: string, level?: LogLevel) => void;
}

export type InstallAction =
  | "installed"
  | "updated"
  | "already-up-to-date"
  | "forced"
  | "dry-run"
  | "fallback";

export interface InstallReport {
  adapterId: string;
  scope: Scope;
  action: InstallAction;
  installedVersion?: string;
  notes?: string[];
}

export interface AgentAdapter {
  id: string;
  displayName: string;
  detect(opts?: ProbeOptions): Promise<DetectionResult>;
  supportsScopes(): Scope[];
  getInstallState(scope: Scope, opts?: ProbeOptions): Promise<InstallState>;
  install(opts: InstallOptions): Promise<InstallReport>;
}
