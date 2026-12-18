import type { Socket } from "node:net";
import { loadNative, type Loaded } from "./native";

export interface PeerCred {
  /** Null when the OS does not report it, or the peer is in another PID namespace. */
  pid: number | null;
  uid: number;
  gid: number;
}

export type PeerCredErrorCode = "ERR_UNSUPPORTED" | "ERR_NO_FD" | "ERR_NO_PEER";

export class PeerCredError extends Error {
  readonly code: PeerCredErrorCode;
  constructor(code: PeerCredErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PeerCredError";
    this.code = code;
  }
}

let loaded: Loaded | undefined;

function native(): Loaded {
  if (loaded === undefined) loaded = loadNative();
  return loaded;
}

let warned = false;

// Callers get null either way, so say once why when the cause is a missing binary.
function nativeForUse(): Loaded {
  const state = native();
  if (state.binding === null && !warned) {
    warned = true;
    process.emitWarning(`${state.error?.message ?? "so-peercred: native binary unavailable"}; every lookup returns null`, {
      type: "SoPeercredWarning",
      code: "SO_PEERCRED_NO_BINARY",
    });
  }
  return state;
}

/** True when a native binary loaded for this platform. */
export function isSupported(): boolean {
  return native().binding !== null;
}

/** Why the native binary did not load, or null when it did. */
export function loadError(): Error | null {
  return native().error;
}

/** The file descriptor behind a net.Socket, or null when it has none (closed or destroyed). */
export function socketFd(socket: Socket): number | null {
  const handle = (socket as unknown as { _handle?: { fd?: unknown } | null })._handle;
  const fd = handle?.fd;
  return typeof fd === "number" && Number.isInteger(fd) && fd >= 0 && fd <= 0x7fffffff ? fd : null;
}

function resolveFd(target: Socket | number): number | null {
  if (typeof target === "number") {
    return Number.isInteger(target) && target >= 0 && target <= 0x7fffffff ? target : null;
  }
  if (target === null || typeof target !== "object") return null;
  return socketFd(target);
}

/**
 * Credentials the kernel recorded for the peer of a connected UNIX domain
 * socket. Returns null instead of throwing when the platform or binary is
 * unsupported, the socket has no fd, is not a connected UNIX socket, or the
 * call fails.
 *
 * The kernel reports the process that called connect() (or socketpair()), at
 * that moment. It does not follow a descriptor passed to another process.
 */
export function peerCred(target: Socket | number): PeerCred | null {
  const binding = nativeForUse().binding;
  if (binding === null) return null;
  const fd = resolveFd(target);
  if (fd === null) return null;
  try {
    return binding.peerCred(fd);
  } catch {
    return null;
  }
}

/** Shaped for `ClaudeWire.peerPidResolver`: `wire.peerPidResolver = peerPid`. */
export function peerPid(target: Socket | number): number | null {
  return peerCred(target)?.pid ?? null;
}

/** Like peerCred, but throws a PeerCredError saying which step failed. */
export function peerCredOrThrow(target: Socket | number): PeerCred {
  const { binding, error } = native();
  if (binding === null) {
    throw new PeerCredError("ERR_UNSUPPORTED", error?.message ?? "so-peercred: native binary unavailable", {
      cause: error ?? undefined,
    });
  }
  const fd = resolveFd(target);
  if (fd === null) {
    throw new PeerCredError("ERR_NO_FD", "so-peercred: the socket has no usable file descriptor");
  }
  const cred = binding.peerCred(fd);
  if (cred === null) {
    throw new PeerCredError("ERR_NO_PEER", "so-peercred: not a connected UNIX domain socket");
  }
  return cred;
}
