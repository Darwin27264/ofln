jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);

jest.mock("react-native-blob-util", () => ({
  fs: {
    dirs: {
      CacheDir: "/mock/cache",
    },
    exists: jest.fn().mockResolvedValue(false),
    unlink: jest.fn().mockResolvedValue(undefined),
  },
  android: {
    actionViewIntent: jest.fn().mockResolvedValue(true),
  },
  config: jest.fn().mockReturnValue({
    fetch: jest.fn().mockReturnValue({
      progress: jest.fn().mockReturnThis(),
      then: jest.fn().mockResolvedValue({ path: () => "/mock/cache/ofln-update.apk" }),
    }),
  }),
}));

import { NativeModules, Platform } from "react-native";
import ReactNativeBlobUtil from "react-native-blob-util";
import {
  parseSemver,
  compareVersions,
  isNewerVersion,
  formatBytes,
  checkForAppUpdate,
  downloadUpdateApk,
  isFossBuild,
  isInAppUpdateSupported,
  promptInstallApk,
} from "../src/services/appUpdateService";
import axios from "axios";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("appUpdateService", () => {
  describe("parseSemver", () => {
    it("parses standard semver strings", () => {
      expect(parseSemver("1.2.3")).toEqual([1, 2, 3]);
      expect(parseSemver("v1.2")).toEqual([1, 2, 0]);
      expect(parseSemver("V2.0.4-beta")).toEqual([2, 0, 4]);
      expect(parseSemver("10.5")).toEqual([10, 5, 0]);
    });

    it("handles malformed or empty inputs gracefully", () => {
      expect(parseSemver("")).toEqual([0, 0, 0]);
      expect(parseSemver(null as any)).toEqual([0, 0, 0]);
      expect(parseSemver("abc")).toEqual([0, 0, 0]);
    });
  });

  describe("compareVersions", () => {
    it("compares versions correctly", () => {
      expect(compareVersions("1.3", "1.2")).toBe(1);
      expect(compareVersions("1.2", "1.3")).toBe(-1);
      expect(compareVersions("1.2.0", "v1.2")).toBe(0);
      expect(compareVersions("2.0.0", "1.9.9")).toBe(1);
      expect(compareVersions("1.2.1", "1.2.0")).toBe(1);
      expect(compareVersions("1.10.0", "1.9.0")).toBe(1);
    });
  });

  describe("isNewerVersion", () => {
    it("returns true only when candidate is strictly newer", () => {
      expect(isNewerVersion("1.3", "1.2")).toBe(true);
      expect(isNewerVersion("v1.3", "1.2")).toBe(true);
      expect(isNewerVersion("1.2", "1.2")).toBe(false);
      expect(isNewerVersion("1.1", "1.2")).toBe(false);
    });
  });

  describe("formatBytes", () => {
    it("formats bytes into human readable string", () => {
      expect(formatBytes(0)).toBe("0 B");
      expect(formatBytes(1024)).toBe("1.0 KB");
      expect(formatBytes(1024 * 1024 * 42.5)).toBe("42.5 MB");
      expect(formatBytes(1024 * 1024 * 1024 * 1.5)).toBe("1.5 GB");
    });
  });

  describe("checkForAppUpdate", () => {
    it("detects update when GitHub release has newer version with APK asset", async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: {
          tag_name: "v1.3",
          name: "ofln v1.3 with new features",
          body: "Release notes here",
          html_url: "https://github.com/Darwin27264/ofln/releases/tag/v1.3",
          published_at: "2026-11-16T12:00:00Z",
          assets: [
            {
              name: "ofln-v1.3.apk",
              browser_download_url: "https://github.com/Darwin27264/ofln/releases/download/v1.3/ofln-v1.3.apk",
              size: 220000000,
            },
          ],
        },
      });

      const result = await checkForAppUpdate("1.2");
      expect(result.hasUpdate).toBe(true);
      expect(result.latestVersion).toBe("1.3");
      expect(result.apkAsset).toBeDefined();
      expect(result.apkAsset?.name).toBe("ofln-v1.3.apk");
      expect(result.apkAsset?.downloadUrl).toContain("ofln-v1.3.apk");
    });

    it("reports hasUpdate: false when already on latest version", async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: {
          tag_name: "v1.2",
          name: "ofln v1.2",
          assets: [
            {
              name: "ofln-v1.2.apk",
              browser_download_url: "https://github.com/.../ofln-v1.2.apk",
              size: 220000000,
            },
          ],
        },
      });

      const result = await checkForAppUpdate("1.2");
      expect(result.hasUpdate).toBe(false);
      expect(result.latestVersion).toBe("1.2");
    });

    it("filters out drafts and prereleases in /releases fallback", async () => {
      mockedAxios.get
        .mockRejectedValueOnce(new Error("Not found"))
        .mockResolvedValueOnce({
          data: [
            {
              tag_name: "v1.2.2-rc.1",
              name: "ofln v1.2.2 RC1",
              prerelease: true,
              draft: false,
              assets: [
                {
                  name: "ofln-v1.2.2-rc.1.apk",
                  browser_download_url: "https://github.com/.../rc1.apk",
                  size: 200000000,
                },
              ],
            },
            {
              tag_name: "v1.2.2",
              name: "ofln v1.2.2 draft",
              prerelease: false,
              draft: true,
              assets: [],
            },
            {
              tag_name: "v1.2.1",
              name: "ofln v1.2.1",
              prerelease: false,
              draft: false,
              assets: [
                {
                  name: "ofln-v1.2.1.apk",
                  browser_download_url: "https://github.com/.../ofln-v1.2.1.apk",
                  size: 265533426,
                },
              ],
            },
          ],
        });

      const result = await checkForAppUpdate("1.2.0");
      expect(result.hasUpdate).toBe(true);
      expect(result.latestVersion).toBe("1.2.1");
      expect(result.apkAsset?.name).toBe("ofln-v1.2.1.apk");
    });

    it("returns hasUpdate: false when /releases fallback has only drafts or prereleases", async () => {
      mockedAxios.get
        .mockRejectedValueOnce(new Error("Not found"))
        .mockResolvedValueOnce({
          data: [
            { tag_name: "v1.2.2-rc.1", prerelease: true, draft: false, assets: [] },
            { tag_name: "v1.2.2", prerelease: false, draft: true, assets: [] },
          ],
        });

      const result = await checkForAppUpdate("1.2.0");
      expect(result.hasUpdate).toBe(false);
      expect(result.latestVersion).toBe("1.2.0");
    });

    it("prefers ofln-v*.apk over play and never selects foss APK in multi-asset releases", async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: {
          tag_name: "v1.2.2",
          name: "ofln v1.2.2",
          assets: [
            {
              name: "ofln-foss-release.apk",
              browser_download_url: "https://github.com/.../ofln-foss-release.apk",
              size: 220000000,
            },
            {
              name: "ofln-play-release.apk",
              browser_download_url: "https://github.com/.../ofln-play-release.apk",
              size: 265000000,
            },
            {
              name: "ofln-v1.2.2.apk",
              browser_download_url: "https://github.com/.../ofln-v1.2.2.apk",
              size: 265000000,
            },
          ],
        },
      });

      const result = await checkForAppUpdate("1.2.1");
      expect(result.hasUpdate).toBe(true);
      expect(result.apkAsset?.name).toBe("ofln-v1.2.2.apk");
    });

    it("falls back to play APK when ofln-v*.apk is absent alongside foss APK", async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: {
          tag_name: "v1.2.2",
          name: "ofln v1.2.2",
          assets: [
            {
              name: "ofln-foss-release.apk",
              browser_download_url: "https://github.com/.../ofln-foss-release.apk",
              size: 220000000,
            },
            {
              name: "ofln-play-release.apk",
              browser_download_url: "https://github.com/.../ofln-play-release.apk",
              size: 265000000,
            },
          ],
        },
      });

      const result = await checkForAppUpdate("1.2.1");
      expect(result.hasUpdate).toBe(true);
      expect(result.apkAsset?.name).toBe("ofln-play-release.apk");
    });

    it("never selects a foss-only APK asset", async () => {
      mockedAxios.get.mockResolvedValueOnce({
        data: {
          tag_name: "v1.2.2",
          name: "ofln v1.2.2",
          assets: [
            {
              name: "ofln-foss-release.apk",
              browser_download_url: "https://github.com/.../ofln-foss-release.apk",
              size: 220000000,
            },
          ],
        },
      });

      const result = await checkForAppUpdate("1.2.1");
      expect(result.hasUpdate).toBe(true);
      expect(result.apkAsset).toBeUndefined();
    });
  });

  describe("flavor gating (isFossBuild / isInAppUpdateSupported)", () => {
    const originalOS = Platform.OS;
    const originalBuildFlavor = NativeModules.BuildFlavor;

    afterEach(() => {
      (Platform as any).OS = originalOS;
      if (originalBuildFlavor === undefined) {
        delete NativeModules.BuildFlavor;
      } else {
        NativeModules.BuildFlavor = originalBuildFlavor;
      }
    });

    it("supports in-app updates on non-FOSS Android builds", () => {
      (Platform as any).OS = "android";
      NativeModules.BuildFlavor = { IS_FOSS_BUILD: false };
      expect(isFossBuild()).toBe(false);
      expect(isInAppUpdateSupported()).toBe(true);

      delete NativeModules.BuildFlavor;
      expect(isFossBuild()).toBe(false);
      expect(isInAppUpdateSupported()).toBe(true);
    });

    it("disables in-app updates on FOSS Android builds and iOS", async () => {
      (Platform as any).OS = "android";
      NativeModules.BuildFlavor = { IS_FOSS_BUILD: true };
      expect(isFossBuild()).toBe(true);
      expect(isInAppUpdateSupported()).toBe(false);
      await expect(
        downloadUpdateApk("https://github.com/Darwin27264/ofln/releases/download/v1.2.1/ofln-v1.2.1.apk"),
      ).rejects.toThrow(/FOSS/);
      await expect(promptInstallApk("/mock/cache/ofln-update.apk")).rejects.toThrow(/FOSS/);

      (Platform as any).OS = "ios";
      NativeModules.BuildFlavor = { IS_FOSS_BUILD: false };
      expect(isFossBuild()).toBe(false);
      expect(isInAppUpdateSupported()).toBe(false);
    });
  });

  describe("downloadUpdateApk progress coercion", () => {
    const originalOS = Platform.OS;

    beforeEach(() => {
      (Platform as any).OS = "android";
    });

    afterEach(() => {
      (Platform as any).OS = originalOS;
    });

    it("coerces string and numeric progress arguments cleanly", async () => {
      let capturedProgressCb: ((received: any, total: any) => void) | undefined;
      const mockTask: any = {
        progress: jest.fn((cb: (received: any, total: any) => void) => {
          capturedProgressCb = cb;
          return mockTask;
        }),
        then: jest.fn((resolve: (res: any) => void) =>
          Promise.resolve({ path: () => "/mock/cache/ofln-update.apk" }).then(resolve)
        ),
      };
      (ReactNativeBlobUtil.config as jest.Mock).mockReturnValueOnce({
        fetch: jest.fn().mockReturnValueOnce(mockTask),
      });

      const reports: Array<{ percent: number; receivedBytes: number; totalBytes: number }> = [];
      const path = await downloadUpdateApk(
        "https://github.com/Darwin27264/ofln/releases/download/v1.2.1/ofln-v1.2.1.apk",
        (p) => reports.push(p),
      );

      expect(path).toBe("/mock/cache/ofln-update.apk");
      expect(capturedProgressCb).toBeDefined();

      capturedProgressCb!("50", "200");
      capturedProgressCb!(150, 200);
      capturedProgressCb!("100", "0");
      capturedProgressCb!("not-a-number", "invalid");

      expect(reports).toEqual([
        { percent: 25, receivedBytes: 50, totalBytes: 200 },
        { percent: 75, receivedBytes: 150, totalBytes: 200 },
        { percent: 0, receivedBytes: 100, totalBytes: 0 },
        { percent: 0, receivedBytes: 0, totalBytes: 0 },
      ]);
    });
  });
});
