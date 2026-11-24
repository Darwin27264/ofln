// UpdatePromptModal.tsx — In-app modal prompt for automatic APK downloads & installation
import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Animated,
  StyleSheet,
  Platform,
  BackHandler,
  ScrollView,
  Dimensions,
  Linking,
  ActivityIndicator,
} from "react-native";
import Ionicons from "react-native-vector-icons/Ionicons";
import { useTheme } from "../context/ThemeContext";
import { FrostedGlass } from "./FrostedGlass";
import { OVERLAY_MOTION } from "../utils/animationConfig";
import { useFadeScalePresence } from "../hooks/useFadeScalePresence";
import { useFloatingBackBottom } from "../utils/layoutInsets";
import {
  AppUpdateInfo,
  DownloadProgress,
  downloadAndPromptInstall,
  cancelUpdateDownload,
  formatBytes,
  promptInstallApk,
  isUpdateApkDownloaded,
} from "../services/appUpdateService";

interface UpdatePromptModalProps {
  visible: boolean;
  updateInfo: AppUpdateInfo | null;
  onDismiss: () => void;
}

const SIDE_INSET = 14;

export const UpdatePromptModal: React.FC<UpdatePromptModalProps> = ({
  visible,
  updateInfo,
  onDismiss,
}) => {
  const { theme } = useTheme();
  const bottomInset = useFloatingBackBottom();
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(OVERLAY_MOTION.FROM_SCALE)).current;
  const mounted = useFadeScalePresence(visible, opacityAnim, scaleAnim);

  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress>({
    percent: 0,
    receivedBytes: 0,
    totalBytes: 0,
  });
  const [isDownloaded, setIsDownloaded] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [maxHeight, setMaxHeight] = useState(
    () => Math.round(Dimensions.get("window").height * 0.85)
  );

  useEffect(() => {
    const sub = Dimensions.addEventListener("change", ({ window }) => {
      setMaxHeight(Math.round(window.height * 0.85));
    });
    return () => sub?.remove();
  }, []);

  // Check if already downloaded when modal becomes visible
  useEffect(() => {
    if (visible) {
      setErrorMsg(null);
      isUpdateApkDownloaded().then((cached) => {
        setIsDownloaded(cached);
      });
    } else {
      setDownloading(false);
      setDownloadProgress({ percent: 0, receivedBytes: 0, totalBytes: 0 });
    }
  }, [visible]);

  // Android back handler
  useEffect(() => {
    if (!visible || Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!downloading) {
        onDismiss();
        return true;
      }
      return true;
    });
    return () => sub.remove();
  }, [visible, downloading, onDismiss]);

  const handleStartDownload = useCallback(async () => {
    if (!updateInfo?.apkAsset?.downloadUrl) return;
    setErrorMsg(null);
    setDownloading(true);
    setDownloadProgress({ percent: 0, receivedBytes: 0, totalBytes: updateInfo.apkAsset.size });

    try {
      await downloadAndPromptInstall(updateInfo.apkAsset.downloadUrl, (progress) => {
        setDownloadProgress(progress);
      });
      setIsDownloaded(true);
      setDownloading(false);
    } catch (err: any) {
      setDownloading(false);
      const msg = err?.message || "Failed to download update APK.";
      setErrorMsg(msg);
    }
  }, [updateInfo]);

  const handleCancelDownload = useCallback(() => {
    cancelUpdateDownload();
    setDownloading(false);
    setDownloadProgress({ percent: 0, receivedBytes: 0, totalBytes: 0 });
  }, []);

  const handleManualInstall = useCallback(async () => {
    try {
      await promptInstallApk();
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not open installer.");
    }
  }, []);

  const handleOpenReleasePage = useCallback(() => {
    if (updateInfo?.releaseUrl) {
      Linking.openURL(updateInfo.releaseUrl).catch(() => {});
    }
  }, [updateInfo]);

  if (!mounted || !updateInfo) {
    return null;
  }

  const apkSizeText = updateInfo.apkAsset?.size
    ? formatBytes(updateInfo.apkAsset.size)
    : "Package archive";

  return (
    <View style={styles.host} pointerEvents="box-none" accessibilityViewIsModal>
      <TouchableWithoutFeedback onPress={downloading ? undefined : onDismiss}>
        <Animated.View
          style={[
            styles.overlay,
            {
              opacity: opacityAnim,
              backgroundColor: "rgba(0, 0, 0, 0.45)",
            },
          ]}
        />
      </TouchableWithoutFeedback>

      <Animated.View
        pointerEvents={visible ? "auto" : "none"}
        style={[
          styles.panel,
          {
            bottom: Math.max(SIDE_INSET, bottomInset),
            maxHeight,
            borderColor: theme.colors.border,
            opacity: opacityAnim,
            transform: [{ scale: scaleAnim }],
          },
        ]}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
          <FrostedGlass variant="panel" style={StyleSheet.absoluteFillObject} />
        </View>

        <ScrollView
          style={styles.fitScroll}
          contentContainerStyle={styles.inner}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.headerRow}>
            <View
              style={[
                styles.iconBadge,
                { backgroundColor: theme.colors.accent + "22" },
              ]}
            >
              <Ionicons name="sparkles" size={24} color={theme.colors.accent} />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={[styles.title, { color: theme.colors.text }]}>
                Update Available
              </Text>
              <View style={styles.versionBadgeRow}>
                <Text style={[styles.versionBadge, { color: theme.colors.textSecondary }]}>
                  v{updateInfo.currentVersion}
                </Text>
                <Ionicons
                  name="arrow-forward"
                  size={13}
                  color={theme.colors.textTertiary}
                  style={{ marginHorizontal: 6 }}
                />
                <Text
                  style={[
                    styles.versionBadgeHighlight,
                    {
                      color: theme.colors.accent,
                      borderColor: theme.colors.accent + "44",
                      backgroundColor: theme.colors.accent + "18",
                    },
                  ]}
                >
                  v{updateInfo.latestVersion}
                </Text>
              </View>
            </View>
          </View>

          {/* Release Title */}
          {!!updateInfo.releaseTitle && (
            <Text
              style={[
                styles.releaseTitle,
                { color: theme.colors.text },
              ]}
            >
              {updateInfo.releaseTitle}
            </Text>
          )}

          {/* File size & details */}
          <View
            style={[
              styles.infoPillRow,
              { backgroundColor: theme.colors.cardBackground, borderColor: theme.colors.border },
            ]}
          >
            <View style={styles.infoPillItem}>
              <Ionicons name="file-tray-full-outline" size={15} color={theme.colors.textSecondary} />
              <Text style={[styles.infoPillText, { color: theme.colors.textSecondary }]}>
                APK: {apkSizeText}
              </Text>
            </View>
            <TouchableOpacity onPress={handleOpenReleasePage} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <View style={styles.infoPillItem}>
                <Ionicons name="logo-github" size={15} color={theme.colors.accent} />
                <Text style={[styles.infoPillLink, { color: theme.colors.accent }]}>
                  Release notes
                </Text>
                <Ionicons name="open-outline" size={12} color={theme.colors.accent} />
              </View>
            </TouchableOpacity>
          </View>

          {/* Error Message */}
          {!!errorMsg && (
            <View
              style={[
                styles.errorBox,
                { backgroundColor: theme.colors.warning + "18", borderColor: theme.colors.warning + "55" },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={18} color={theme.colors.warning} />
              <Text style={[styles.errorText, { color: theme.colors.text }]}>{errorMsg}</Text>
            </View>
          )}

          {/* Download Progress Bar */}
          {downloading && (
            <View style={styles.progressSection}>
              <View style={styles.progressHeader}>
                <Text style={[styles.progressStatus, { color: theme.colors.text }]}>
                  Downloading update… {downloadProgress.percent}%
                </Text>
                {downloadProgress.totalBytes > 0 && (
                  <Text style={[styles.progressBytes, { color: theme.colors.textSecondary }]}>
                    {formatBytes(downloadProgress.receivedBytes)} / {formatBytes(downloadProgress.totalBytes)}
                  </Text>
                )}
              </View>

              <View
                style={[
                  styles.progressBarTrack,
                  { backgroundColor: theme.colors.border },
                ]}
              >
                <View
                  style={[
                    styles.progressBarFill,
                    {
                      width: `${downloadProgress.percent}%`,
                      backgroundColor: theme.colors.accent,
                    },
                  ]}
                />
              </View>

              <TouchableOpacity
                onPress={handleCancelDownload}
                style={[
                  styles.cancelButton,
                  { borderColor: theme.colors.border },
                ]}
              >
                <Text style={[styles.cancelButtonText, { color: theme.colors.textSecondary }]}>
                  Cancel
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Action Buttons (when not downloading) */}
          {!downloading && (
            <View style={styles.actionsContainer}>
              {isDownloaded ? (
                <TouchableOpacity
                  onPress={handleManualInstall}
                  activeOpacity={0.85}
                  style={[styles.primaryButton, { backgroundColor: theme.colors.accent }]}
                >
                  <Ionicons name="checkmark-done" size={18} color="#ffffff" style={{ marginRight: 8 }} />
                  <Text style={styles.primaryButtonText}>Install Update</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  onPress={handleStartDownload}
                  activeOpacity={0.85}
                  style={[styles.primaryButton, { backgroundColor: theme.colors.accent }]}
                >
                  <Ionicons name="cloud-download-outline" size={18} color="#ffffff" style={{ marginRight: 8 }} />
                  <Text style={styles.primaryButtonText}>Update Now</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={onDismiss}
                activeOpacity={0.7}
                style={[styles.secondaryButton, { borderColor: theme.colors.border }]}
              >
                <Text style={[styles.secondaryButtonText, { color: theme.colors.textSecondary }]}>
                  Later
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  host: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1000,
    justifyContent: "flex-end",
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
  },
  panel: {
    marginHorizontal: SIDE_INSET,
    borderRadius: 24,
    borderWidth: 1,
    overflow: "hidden",
  },
  fitScroll: {
    flexGrow: 0,
  },
  inner: {
    padding: 20,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 18,
    fontWeight: "600",
    fontFamily: "Poppins",
  },
  versionBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  versionBadge: {
    fontSize: 13,
    fontFamily: "Poppins",
  },
  versionBadgeHighlight: {
    fontSize: 12,
    fontWeight: "600",
    fontFamily: "Poppins",
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
  },
  releaseTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "500",
    fontFamily: "Poppins",
    marginBottom: 12,
  },
  infoPillRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  infoPillItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  infoPillText: {
    fontSize: 12,
    fontFamily: "Poppins",
  },
  infoPillLink: {
    fontSize: 12,
    fontWeight: "500",
    fontFamily: "Poppins",
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    fontFamily: "Poppins",
  },
  progressSection: {
    marginTop: 4,
    marginBottom: 8,
  },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  progressStatus: {
    fontSize: 13,
    fontWeight: "600",
    fontFamily: "Poppins",
  },
  progressBytes: {
    fontSize: 12,
    fontFamily: "Poppins",
  },
  progressBarTrack: {
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
    width: "100%",
    marginBottom: 14,
  },
  progressBarFill: {
    height: "100%",
    borderRadius: 4,
  },
  cancelButton: {
    alignSelf: "center",
    paddingVertical: 6,
    paddingHorizontal: 18,
    borderRadius: 8,
    borderWidth: 1,
  },
  cancelButtonText: {
    fontSize: 13,
    fontFamily: "Poppins",
  },
  actionsContainer: {
    flexDirection: "column",
    gap: 10,
    marginTop: 6,
  },
  primaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 13,
    borderRadius: 14,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "600",
    fontFamily: "Poppins",
  },
  secondaryButton: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontFamily: "Poppins",
  },
});

