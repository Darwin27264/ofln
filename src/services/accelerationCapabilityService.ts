/**
 * Acceleration capability detection for llama.rn on Android.
 *
 * llama.rn 0.12.x supports:
 * - OpenCL (GPU): Qualcomm Adreno 700+, Q4_0 / Q6_K models
 * - Hexagon (NPU): Qualcomm SM8450+ (8 Gen 1 or newer), HTP devices
 * - Newer arches (e.g. Gemma 4 / MTP) require ≥ 0.12.5
 *
 * Uses getBackendDevicesInfo() from llama.rn to detect available backends at runtime.
 * The manifest must include libOpenCL.so and libcdsprpc.so (required=false).
 */

import { NativeModules, Platform } from "react-native";
import { getBackendDevicesInfo } from "llama.rn";
import type { NativeBackendDeviceInfo } from "llama.rn";

const SNAPDRAGON_8_SERIES_SOC_REGEX = /\bSM8\d{3}[A-Z0-9-]*\b/i;
const SNAPDRAGON_8_SERIES_NAME_REGEX = /\bSNAPDRAGON\s*8\b/i;
const UNSUPPORTED_HEXAGON_SOC_REGEX =
  /\b(SM8450|SM8475|SM8350|SM8250|SM8150)[A-Z0-9-]*\b/i;
const UNSUPPORTED_HEXAGON_NAME_REGEX = /\bSNAPDRAGON\s*8\+?\s*GEN\s*1\b/i;
const UNSUPPORTED_HEXAGON_CODENAME_REGEX = /\b(taro|lahaina|kona|msmnile)\b/i;
const ADRENO_730_REGEX = /\badreno(?:\(tm\))?\s*730\b/i;
const HEXAGON_V69_OR_OLDER_REGEX = /\bv(?:[1-5]\d|6\d)\b/i;

export type HexagonSocHints = {
  socModel?: string | null;
  hardware?: string | null;
  board?: string | null;
  devices?: Array<{
    deviceName?: string;
    description?: string;
    backend?: string;
  }>;
};

/**
 * Matches Snapdragon 8-series SoC IDs including letter-suffixed variants
 * (e.g. SM8850P, SM8750P, SM8650) so newer chips aren't forced to CPU-only.
 */
export function isSnapdragon8SeriesSoc(socModel: string): boolean {
  if (!socModel) return false;
  return (
    SNAPDRAGON_8_SERIES_SOC_REGEX.test(socModel) ||
    SNAPDRAGON_8_SERIES_NAME_REGEX.test(socModel)
  );
}

/**
 * True when reported GPU/backend device info identifies Adreno 730 (SM8450).
 */
export function isAdreno730Device(
  devices: Array<{ deviceName?: string; description?: string }>,
): boolean {
  return devices.some(
    (d) =>
      ADRENO_730_REGEX.test(d.deviceName || "") ||
      ADRENO_730_REGEX.test(d.description || ""),
  );
}

/**
 * Guard against uncaught C++ SIGABRT on Snapdragon 8 Gen 1 (SM8450 / Hexagon v69
 * and older) when attempting Hexagon HTP / NPU offload (PocketPal #960).
 */
export function isUnsupportedHexagonSoc(hints: HexagonSocHints): boolean {
  const soc = (hints.socModel || "").trim();
  if (
    soc &&
    (UNSUPPORTED_HEXAGON_SOC_REGEX.test(soc) ||
      UNSUPPORTED_HEXAGON_NAME_REGEX.test(soc))
  ) {
    return true;
  }

  const hwBoard = `${hints.hardware || ""} ${hints.board || ""}`.trim();
  if (hwBoard && UNSUPPORTED_HEXAGON_CODENAME_REGEX.test(hwBoard)) {
    return true;
  }

  const devices = hints.devices ?? [];
  if (isAdreno730Device(devices)) {
    return true;
  }

  for (const d of devices) {
    const label = `${d.deviceName || ""} ${d.description || ""}`;
    const isHex =
      /\bHTP/i.test(d.deviceName || "") ||
      /hexagon/i.test(d.backend || "") ||
      /hexagon/i.test(d.description || "");
    if (isHex && HEXAGON_V69_OR_OLDER_REGEX.test(label)) {
      return true;
    }
  }

  return false;
}

async function readAndroidSocHints(): Promise<{
  socModel?: string;
  hardware?: string;
  board?: string;
}> {
  const platformConstants = (Platform.constants ?? {}) as Record<
    string,
    unknown
  >;
  const nativeConstants = (NativeModules?.PlatformConstants ??
    NativeModules?.RNCPlatformConstants ??
    {}) as Record<string, unknown>;

  const pickStr = (...keys: string[]): string | undefined => {
    for (const k of keys) {
      for (const src of [platformConstants, nativeConstants]) {
        const val = src[k];
        if (typeof val === "string" && val.trim()) {
          return val.trim();
        }
      }
    }
    return undefined;
  };

  let socModel = pickStr("SocModel", "socModel", "SOC_MODEL");
  let hardware = pickStr("Hardware", "hardware");
  const board = pickStr("Board", "board");

  try {
    // Only probe DeviceInfo when native module is registered (safe in Jest)
    if (NativeModules?.RNDeviceInfo || (NativeModules as any)?.DeviceInfo) {
      const DeviceInfo = require("react-native-device-info").default;
      if (!hardware && typeof DeviceInfo?.getHardware === "function") {
        const hw = await DeviceInfo.getHardware();
        if (typeof hw === "string" && hw.trim()) hardware = hw.trim();
      }
      if (!socModel && typeof DeviceInfo?.getHardware === "function" && !socModel) {
        // Brand/hardware already read; DeviceInfo hardware covers SoC fallback on some OEMs
      }
    }
  } catch {
    /* optional DeviceInfo lookup */
  }

  return { socModel, hardware, board };
}

export type AccelerationConfig = {
  /** Raw backend devices from llama.rn */
  devices: NativeBackendDeviceInfo[];
  /** True if Hexagon HTP (NPU) devices are available */
  hasHTP: boolean;
  /** True if OpenCL-capable GPU is available (deviceName may include "Adreno", "OpenCL", etc.) */
  hasOpenCL: boolean;
  /** True if Adreno 730 (SM8450) GPU is reported (needs defensive OpenCL fallback) */
  isAdreno730?: boolean;
  /** Present when Hexagon HTP was intentionally skipped (e.g. SM8450 / Hexagon v69) */
  hexagonSkippedReason?: string;
  /** Recommended devices param for initLlama: ['HTP0'] or ['HTP*'] when HTP available */
  preferredDevices: string[] | undefined;
  /** Recommended max n_gpu_layers when acceleration is used (99 for full offload) */
  suggestedMaxGpuLayers: number;
  /** Human-readable summary for UI */
  summary: string;
};

/** Snapshot for Performance UI — capability + last known session state. */
export type AccelerationStatusSnapshot = {
  /** Device reports HTP and/or OpenCL backends */
  available: boolean;
  /** Kind of acceleration available (may be none) */
  availableKind: "htp" | "opencl" | "none";
  /** Short label for available backends */
  availableLabel: string;
  /** Whether the currently loaded model is using GPU/NPU (null if no model) */
  on: boolean | null;
  /** Backend label when on, or reason when off */
  onLabel: string;
  summary: string;
};

/** Last successful load's runtime GPU/NPU state (set by llamaProvider). */
export type RuntimeAccelerationState = {
  on: boolean;
  backendLabel: string;
  reasonNoGPU?: string;
  devices?: string[];
  nGpuLayers?: number;
  modelName?: string;
  updatedAt: number;
};

let cachedConfig: AccelerationConfig | null = null;
let runtimeState: RuntimeAccelerationState | null = null;

/**
 * Check device capabilities for OpenCL (GPU) and Hexagon (NPU) acceleration.
 * Caches result for the session. Call clearAccelerationCache() to force recheck.
 */
export async function getAccelerationConfig(): Promise<AccelerationConfig> {
  if (Platform.OS !== "android") {
    return {
      devices: [],
      hasHTP: false,
      hasOpenCL: false,
      preferredDevices: undefined,
      suggestedMaxGpuLayers: 0,
      summary: "Acceleration is Android-only (OpenCL/Hexagon).",
    };
  }

  if (cachedConfig) {
    return cachedConfig;
  }

  try {
    const [devices, socHints] = await Promise.all([
      getBackendDevicesInfo(),
      readAndroidSocHints(),
    ]);
    const htpDevices = devices.filter((d) => d.deviceName?.startsWith?.("HTP"));
    const skipHexagon = isUnsupportedHexagonSoc({ ...socHints, devices });
    const adreno730 = isAdreno730Device(devices);

    const hasHTP = htpDevices.length > 0 && !skipHexagon;
    const hasOpenCL =
      devices.some((d) =>
        (d.deviceName || "").toLowerCase().includes("adreno")
      ) ||
      devices.some((d) =>
        (d.backend || "").toLowerCase().includes("opencl")
      ) ||
      (devices.length > 0 && htpDevices.length === 0); // Fallback: non-HTP device may be OpenCL

    let preferredDevices: string[] | undefined;
    if (hasHTP) {
      preferredDevices = ["HTP0"];
    }
    const suggestedMaxGpuLayers = hasHTP || hasOpenCL ? 99 : 0;

    const hexagonSkippedReason =
      htpDevices.length > 0 && skipHexagon
        ? "Hexagon HTP skipped on SM8450 / Hexagon v69 or older (SIGABRT guard)"
        : skipHexagon && !hasHTP
          ? "Hexagon HTP disabled on SM8450 / Hexagon v69 or older (SIGABRT guard)"
          : undefined;

    let summary: string;
    if (hasHTP) {
      summary = `Hexagon NPU available (${htpDevices.map((d) => d.deviceName).join(", ")}). Use devices: ['HTP0'] for best performance.`;
    } else if (hasOpenCL || (!skipHexagon && devices.length > 0)) {
      const openClNote =
        hexagonSkippedReason
          ? ` (${hexagonSkippedReason}; falling back safely to OpenCL/CPU)`
          : "";
      summary = `OpenCL/GPU available${openClNote}. ${devices.length} backend(s): ${devices.map((d) => d.deviceName || d.backend).join(", ")}.`;
    } else {
      summary = hexagonSkippedReason
        ? `${hexagonSkippedReason}. Model will run on CPU.`
        : "No GPU/NPU backends detected. Model will run on CPU only. Check manifest for libOpenCL.so / libcdsprpc.so.";
    }

    cachedConfig = {
      devices,
      hasHTP,
      hasOpenCL,
      isAdreno730: adreno730,
      hexagonSkippedReason,
      preferredDevices,
      suggestedMaxGpuLayers,
      summary,
    };

    if (__DEV__) {
      console.log("[accelCapability]", cachedConfig);
    }

    return cachedConfig;
  } catch (error) {
    if (__DEV__) {
      console.warn("[accelCapability] getBackendDevicesInfo failed:", error);
    }
    cachedConfig = {
      devices: [],
      hasHTP: false,
      hasOpenCL: false,
      preferredDevices: undefined,
      suggestedMaxGpuLayers: 0,
      summary:
        "Could not query backend devices. Acceleration may not be available.",
    };
    return cachedConfig;
  }
}

/**
 * Record whether the loaded model is actually using GPU/NPU.
 * Called once after prepare — not during inference.
 */
export function setRuntimeAccelerationState(
  state: Omit<RuntimeAccelerationState, "updatedAt"> | null,
): void {
  runtimeState = state
    ? { ...state, updatedAt: Date.now() }
    : null;
}

export function getRuntimeAccelerationState(): RuntimeAccelerationState | null {
  return runtimeState;
}

/**
 * One-shot UI snapshot: capability (cached) + runtime on/off.
 * Safe to call when opening Performance — no polling.
 */
export async function getAccelerationStatusSnapshot(
  modelLoaded: boolean,
): Promise<AccelerationStatusSnapshot> {
  const config = await getAccelerationConfig();
  const available = config.hasHTP || config.hasOpenCL;
  const availableKind: AccelerationStatusSnapshot["availableKind"] = config.hasHTP
    ? "htp"
    : config.hasOpenCL
      ? "opencl"
      : "none";
  const availableLabel = !available
    ? "None detected"
    : config.hasHTP && config.hasOpenCL
      ? "NPU + GPU"
      : config.hasHTP
        ? "Hexagon NPU"
        : "OpenCL GPU";

  if (!modelLoaded || !runtimeState) {
    return {
      available,
      availableKind,
      availableLabel,
      on: modelLoaded ? false : null,
      onLabel: modelLoaded ? "Off (CPU)" : "No model loaded",
      summary: config.summary,
    };
  }

  return {
    available,
    availableKind,
    availableLabel,
    on: runtimeState.on,
    onLabel: runtimeState.on
      ? runtimeState.backendLabel || "On"
      : runtimeState.reasonNoGPU
        ? `Off — ${runtimeState.reasonNoGPU}`
        : "Off (CPU)",
    summary: config.summary,
  };
}

/**
 * Clear cached acceleration config so the next call rechecks.
 */
export function clearAccelerationCache(): void {
  cachedConfig = null;
}
