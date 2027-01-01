/**
 * BottomSheet
 *
 * Several screens (JobDetailScreen's status picker, summary sheet) hand-roll
 * the same Modal + overlay + slide-up-panel + drag-handle pattern locally.
 * This is that pattern, once, reusable. Existing call sites aren't forced to
 * migrate immediately, but any new sheet should start here.
 */

import React, { useEffect, useRef } from 'react';
import {
  Modal,
  View,
  TouchableOpacity,
  Animated,
  StyleSheet,
  Dimensions,
  ScrollView,
  PanResponder,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { Spacing, Radius, Motion } from '../../constants/theme';
import { useReducedMotion } from '../../utils/animations';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxHeightRatio?: number; // fraction of screen height, default 0.85
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  visible,
  onClose,
  children,
  maxHeightRatio = 0.85,
}) => {
  const { colors, shadow } = useTheme();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const translateY = useRef(new Animated.Value(SCREEN_HEIGHT)).current;
  const overlayOpacity = useRef(new Animated.Value(0)).current;
  // Swipe down on the drag handle to dismiss (back button and overlay tap
  // already dismiss via onRequestClose / overlay press).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const handlePan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) => gesture.dy > 8,
      onPanResponderMove: (_evt, gesture) => {
        if (gesture.dy > 0) translateY.setValue(gesture.dy);
      },
      onPanResponderRelease: (_evt, gesture) => {
        if (gesture.dy > 64 || gesture.vy > 0.6) {
          onCloseRef.current();
        } else {
          Animated.spring(translateY, {
            toValue: 0, useNativeDriver: true, ...Motion.spring,
          }).start();
        }
      },
    })
  ).current;
  // Track whether the Modal itself should be mounted, separate from `visible`,
  // so the close animation can finish playing before the Modal unmounts.
  const [mounted, setMounted] = React.useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      if (reducedMotion) {
        translateY.setValue(0);
        Animated.timing(overlayOpacity, { toValue: 1, duration: Motion.duration.fast, useNativeDriver: true }).start();
        return;
      }
      Animated.parallel([
        Animated.timing(overlayOpacity, { toValue: 1, duration: Motion.duration.fast, useNativeDriver: true }),
        Animated.spring(translateY, { toValue: 0, useNativeDriver: true, ...Motion.spring }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(overlayOpacity, { toValue: 0, duration: Motion.duration.fast, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: SCREEN_HEIGHT, duration: Motion.duration.base, useNativeDriver: true }),
      ]).start(() => setMounted(false));
    }
  }, [visible, reducedMotion]);

  if (!mounted) return null;

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.overlay, { opacity: overlayOpacity, backgroundColor: colors.overlay }]}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
        </Animated.View>
        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surfaceElevated,
              maxHeight: SCREEN_HEIGHT * maxHeightRatio,
              paddingBottom: insets.bottom + Spacing.base,
              transform: [{ translateY }],
            },
            shadow.lg,
          ]}
        >
          <View {...handlePan.panHandlers} style={styles.handleTouch} accessibilityLabel="Drag down to close">
            <View style={[styles.handle, { backgroundColor: colors.border }]} />
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: Spacing.base }}>
            {children}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {},
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: Radius.xxl,
    borderTopRightRadius: Radius.xxl,
    paddingTop: Spacing.sm,
  },
  handleTouch: {
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
  },
});
