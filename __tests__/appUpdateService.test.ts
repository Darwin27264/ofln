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

import {
  parseSemver,
  compareVersions,
  isNewerVersion,
  formatBytes,
  checkForAppUpdate,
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
  });
});
