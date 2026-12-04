// appUpdateService.ts — In-app auto-update checker and APK installer
import { NativeModules, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import axios from "axios";
import ReactNativeBlobUtil from "react-native-blob-util";

const packageJson = require("../../package.json");

export const GITHUB_OWNER = "Darwin27264";
export const GITHUB_REPO = "ofln";
export const GITHUB_HANDLE = "@Darwin27264";
export const GITHUB_AUTHOR_URL = `https://github.com/${GITHUB_OWNER}`;
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;
export const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const GITHUB_ALL_RELEASES_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

const DISMISSED_UPDATE_KEY = "@ofln_dismissed_update_tag";

export interface AppUpdateAsset {
  name: string;
  downloadUrl: string;
  size: number; // bytes
}

export interface AppUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  releaseTitle?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  apkAsset?: AppUpdateAsset;
}

export interface DownloadProgress {
  percent: number;
  receivedBytes: number;
  totalBytes: number;
}

/**
 * Normalizes semver tag / string into array of numbers.
 * Examples: 'v1.2' -> [1, 2, 0], '1.2.3-beta' -> [1, 2, 3], 'v2.0' -> [2, 0, 0]
 */
export function parseSemver(v: string): number[] {
  if (!v || typeof v !== "string") return [0, 0, 0];
  const cleaned = v.trim().replace(/^[vV]/, "").split(/[-+]/)[0];
  const parts = cleaned.split(".").map((p) => {
    const num = parseInt(p, 10);
    return isNaN(num) ? 0 : num;
  });
  while (parts.length < 3) {
    parts.push(0);
  }
  return parts;
}

/**
 * Compares two semver strings.
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export function isNewerVersion(candidate: string, baseline: string): boolean {
  return compareVersions(candidate, baseline) > 0;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

export function getCurrentAppVersion(): string {
  return packageJson.version || "1.2";
}

export function isFossBuild(): boolean {
  return Boolean(NativeModules.BuildFlavor?.IS_FOSS_BUILD);
}

export function isInAppUpdateSupported(): boolean {
  return Platform.OS === "android" && !isFossBuild();
}

/**
 * Checks GitHub Releases API for newer version and downloadable APK asset.
 */
export async function checkForAppUpdate(currentVersionOverride?: string): Promise<AppUpdateInfo> {
  const currentVersion = currentVersionOverride || getCurrentAppVersion();

  try {
    let releaseData: any = null;

    // Try /releases/latest first
    try {
      const resp = await axios.get(GITHUB_RELEASES_API, {
        headers: {
          Accept: "application/vnd.github.v3+json",
          "User-Agent": "ofln-app",
        },
        timeout: 10000,
      });
      if (resp.data && resp.data.tag_name) {
        releaseData = resp.data;
      }
    } catch {
      // Fallback: fetch list of releases in case latest is draft/prerelease
      const allResp = await axios.get(GITHUB_ALL_RELEASES_API, {
        headers: {
          Accept: "application/vnd.github.v3+json",
          "User-Agent": "ofln-app",
        },
        timeout: 10000,
      });
      if (Array.isArray(allResp.data) && allResp.data.length > 0) {
        releaseData =
          allResp.data.find((r: any) => !r?.draft && !r?.prerelease) ?? null;
      }
    }

    if (!releaseData) {
      return {
        hasUpdate: false,
        currentVersion,
        latestVersion: currentVersion,
      };
    }

    const tagName = releaseData.tag_name || "";
    const cleanLatest = tagName.replace(/^[vV]/, "").trim();
    const isNewer = isNewerVersion(cleanLatest, currentVersion);

    // Look for non-FOSS APK in release assets (prefer ofln-v*.apk, then play, then any non-FOSS APK)
    let apkAsset: AppUpdateAsset | undefined;
    if (Array.isArray(releaseData.assets)) {
      const apkCandidates = releaseData.assets.filter((a: any) => {
        if (typeof a?.name !== "string") return false;
        const lower = a.name.toLowerCase();
        return lower.endsWith(".apk") && !lower.includes("foss");
      });
      const found =
        apkCandidates.find((a: any) => /^ofln-v.*\.apk$/i.test(a.name)) ||
        apkCandidates.find((a: any) => a.name.toLowerCase().includes("play")) ||
        apkCandidates[0];
      if (found) {
        apkAsset = {
          name: found.name,
          downloadUrl: found.browser_download_url,
          size: found.size || 0,
        };
      }
    }

    return {
      hasUpdate: isNewer,
      currentVersion,
      latestVersion: cleanLatest,
      releaseTitle: releaseData.name || tagName,
      releaseNotes: releaseData.body || "",
      releaseUrl: releaseData.html_url || GITHUB_REPO_URL,
      publishedAt: releaseData.published_at,
      apkAsset,
    };
  } catch (err) {
    console.warn("[appUpdateService] Update check failed:", err);
    throw err;
  }
}

let activeDownloadTask: any = null;

export function cancelUpdateDownload(): void {
  if (activeDownloadTask) {
    try {
      activeDownloadTask.cancel();
    } catch {
      /* ignore */
    }
    activeDownloadTask = null;
  }
}

export function getUpdateApkPath(): string {
  return `${ReactNativeBlobUtil.fs.dirs.CacheDir}/ofln-update.apk`;
}

/**
 * Checks whether an APK is already downloaded in cache.
 */
export async function isUpdateApkDownloaded(): Promise<boolean> {
  try {
    const targetPath = getUpdateApkPath();
    const exists = await ReactNativeBlobUtil.fs.exists(targetPath);
    if (!exists) return false;
    const stat = await ReactNativeBlobUtil.fs.stat(targetPath);
    return stat && stat.size > 1024 * 1024; // At least 1MB
  } catch {
    return false;
  }
}

/**
 * Downloads the APK with progress reporting.
 */
export async function downloadUpdateApk(
  downloadUrl: string,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<string> {
  if (Platform.OS !== "android") {
    throw new Error("Direct APK updates are only supported on Android.");
  }
  if (isFossBuild()) {
    throw new Error("In-app APK updates are disabled on FOSS builds.");
  }

  const targetPath = getUpdateApkPath();

  // If a previous file exists, remove it first
  try {
    const exists = await ReactNativeBlobUtil.fs.exists(targetPath);
    if (exists) {
      await ReactNativeBlobUtil.fs.unlink(targetPath);
    }
  } catch {
    /* ignore */
  }

  const task = ReactNativeBlobUtil.config({
    fileCache: true,
    path: targetPath,
    appendExt: "apk",
  }).fetch("GET", downloadUrl);

  activeDownloadTask = task;

  task.progress((received: string | number, total: string | number) => {
    const receivedBytes = Number(received) || 0;
    const totalBytes = Number(total) || 0;
    const percent =
      totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : 0;
    onProgress?.({
      percent,
      receivedBytes,
      totalBytes,
    });
  });

  try {
    const res = await task;
    activeDownloadTask = null;
    return res.path();
  } catch (err) {
    activeDownloadTask = null;
    throw err;
  }
}

/**
 * Fires the Android ACTION_VIEW intent via FileProvider to prompt APK installation.
 */
export async function promptInstallApk(filePath?: string): Promise<void> {
  if (Platform.OS !== "android") {
    throw new Error("Direct APK updates are only supported on Android.");
  }
  if (isFossBuild()) {
    throw new Error("In-app APK updates are disabled on FOSS builds.");
  }
  const apkPath = filePath || getUpdateApkPath();
  const exists = await ReactNativeBlobUtil.fs.exists(apkPath);
  if (!exists) {
    throw new Error(`APK file not found at ${apkPath}`);
  }

  await ReactNativeBlobUtil.android.actionViewIntent(
    apkPath,
    "application/vnd.android.package-archive"
  );
}

/**
 * Downloads and immediately prompts package installer.
 */
export async function downloadAndPromptInstall(
  downloadUrl: string,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<string> {
  const filePath = await downloadUpdateApk(downloadUrl, onProgress);
  await promptInstallApk(filePath);
  return filePath;
}

export async function isUpdateDismissed(latestVersion: string): Promise<boolean> {
  try {
    const dismissed = await AsyncStorage.getItem(DISMISSED_UPDATE_KEY);
    return dismissed === latestVersion;
  } catch {
    return false;
  }
}

export async function dismissUpdate(latestVersion: string): Promise<void> {
  try {
    await AsyncStorage.setItem(DISMISSED_UPDATE_KEY, latestVersion);
  } catch {
    /* ignore */
  }
}

