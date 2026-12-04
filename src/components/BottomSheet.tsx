/**
 * Floating frosted panel — fade/scale presence, no slide or drag.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Animated,
  BackHandler,
  Platform,
  TouchableWithoutFeedback,
  Dimensions,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import type { ThemeColors } from '../context/ThemeContext';
import { FrostedGlass } from './FrostedGlass';
import { useFadeScalePresence } from '../hooks/useFadeScalePresence';
import { OVERLAY_MOTION } from '../utils/animationConfig';
import { useFloatingBackBottom } from '../utils/layoutInsets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /** Fraction of screen height (0–1). Default 0.55. Ignored when fitContent is true. */
  height?: number;
  /** Shrink-wrap to content instead of a fixed height fraction. */
  fitContent?: boolean;
  /** Max height as a screen fraction when fitContent is true. Default 0.85. */
  maxHeight?: number;
  headerRight?: React.ReactNode;
  subtitle?: string;
  /** After exit fade finishes and the panel unmounts. */
  onCloseComplete?: () => void;
}

const SIDE_INSET = 14;

export const BottomSheet: React.FC<BottomSheetProps> = ({
  visible,
  onClose,
  title,
  children,
  height = 0.55,
  fitContent = false,
  maxHeight = 0.85,
  headerRight,
  subtitle,
  onCloseComplete,
}) => {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  // Same bottom clearance as floating Back — avoids hugging the system nav.
  const bottomInset = useFloatingBackBottom();
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(OVERLAY_MOTION.FROM_SCALE)).current;
  const mounted = useFadeScalePresence(visible, opacity, scale, onCloseComplete);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [screenHeight, setScreenHeight] = useState(
    () => Dimensions.get('window').height,
  );

  useEffect(() => {
    const sub = Dimensions.addEventListener('change', ({ window }) => {
      setScreenHeight(window.height);
    });
    return () => sub?.remove();
  }, []);

  useEffect(() => {
    if (!visible || Platform.OS !== 'android') {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onCloseRef.current();
      return true;
    });
    return () => sub.remove();
  }, [visible]);

  const panelHeight = useMemo(
    () => Math.round(screenHeight * height),
    [screenHeight, height],
  );
  const panelMaxHeight = useMemo(
    () => Math.round(screenHeight * maxHeight),
    [screenHeight, maxHeight],
  );
  const styles = useMemo(() => createStyles(theme.colors), [theme.colors]);

  const header = (title || subtitle || headerRight) ? (
    <View style={styles.header}>
      <View style={styles.headerLeft}>
        {!!title && <Text style={styles.title}>{title}</Text>}
        {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
      </View>
      {headerRight ? (
        <View style={styles.headerRight}>{headerRight}</View>
      ) : null}
    </View>
  ) : null;

  if (!mounted) {
    return null;
  }

  return (
    <View style={styles.root} pointerEvents="box-none">
      <TouchableWithoutFeedback onPress={onClose}>
        <Animated.View
          style={[
            styles.overlay,
            insets.top > 0 ? { top: -insets.top } : null,
            { opacity },
          ]}
          pointerEvents={visible ? 'auto' : 'none'}
        />
      </TouchableWithoutFeedback>

      <Animated.View
        pointerEvents={visible ? 'auto' : 'none'}
        style={[
          styles.panel,
          fitContent
            ? { maxHeight: panelMaxHeight }
            : { height: panelHeight },
          {
            bottom: Math.max(SIDE_INSET, bottomInset),
            opacity,
            transform: [{ scale }],
          },
        ]}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
          <FrostedGlass variant="panel" style={StyleSheet.absoluteFillObject} />
        </View>
        {fitContent ? (
          <ScrollView
            style={styles.fitScroll}
            contentContainerStyle={styles.innerFit}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
            bounces={false}
            showsVerticalScrollIndicator={false}
          >
            {header}
            <View style={styles.contentFit}>{children}</View>
          </ScrollView>
        ) : (
          <View style={styles.inner}>
            {header}
            <View style={styles.content}>{children}</View>
          </View>
        )}
      </Animated.View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 1000,
      elevation: 1000,
    },
    overlay: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: 'rgba(0, 0, 0, 0.28)',
    },
    panel: {
      position: 'absolute',
      left: SIDE_INSET,
      right: SIDE_INSET,
      backgroundColor: 'transparent',
      borderRadius: 20,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      overflow: 'hidden',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.16,
      shadowRadius: 18,
      elevation: 12,
    },
    inner: {
      flex: 1,
      minHeight: 0,
      paddingHorizontal: 16,
      paddingTop: 16,
      paddingBottom: 12,
    },
    fitScroll: {
      flexGrow: 0,
    },
    innerFit: {
      paddingHorizontal: 16,
      paddingTop: 16,
      paddingBottom: 12,
    },
    header: {
      marginBottom: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    headerLeft: {
      flex: 1,
      minWidth: 0,
    },
    title: {
      fontSize: 18,
      fontFamily: 'Poppins',
      fontWeight: '600',
      color: colors.text,
      textAlign: 'left',
    },
    subtitle: {
      fontSize: 14,
      fontFamily: 'Poppins',
      color: colors.textSecondary,
      marginTop: 4,
    },
    headerRight: {
      marginLeft: 12,
    },
    content: {
      flex: 1,
      minHeight: 0,
    },
    contentFit: {
      flexGrow: 0,
    },
  });
