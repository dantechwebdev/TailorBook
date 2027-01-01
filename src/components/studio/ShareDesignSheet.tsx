/**
 * ShareDesignSheet — send a design picture to the customer.
 *
 * One sheet for every entry point (a saved Studio design, a design
 * attached to a job): the picture, the short message that goes with
 * it, one Share button. Sharing opens the phone's share sheet with
 * the picture attached — pick WhatsApp there. A WhatsApp link alone
 * can never attach a picture, so the label never promises that.
 * If sharing fails, saving to the gallery is right there as the
 * fallback. Plain labels, no text wall.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import {
  CardLayout,
  ColorPalette,
  Opacity,
  Radius,
  Spacing,
  TouchTarget,
  Typography,
} from '../../constants/theme';
import { BottomSheet } from '../common/BottomSheet';
import { SvgIcon } from '../common/Icons';
import { buildShareCaption } from '../../services/studio/shareLogic';
import { saveToGallery, shareImage } from '../../services/studio/studioImages';

export interface ShareDesignTarget {
  uri: string;
  customerName?: string;
  outfitType?: string;
  shopName?: string;
  kind?: 'design' | 'picture';
}

interface ShareDesignSheetProps {
  target: ShareDesignTarget | null;
  onClose: () => void;
  /** Called after the share sheet was handed the picture. */
  onShared?: () => void;
}

export const ShareDesignSheet: React.FC<ShareDesignSheetProps> = ({
  target,
  onClose,
  onShared,
}) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (target) {
      setBusy(null);
      setError(null);
      setSaved(false);
    }
  }, [target]);

  const caption = target ? buildShareCaption(target) : '';
  const firstName = target?.customerName?.trim().split(/\s+/)[0];
  const title = firstName ? `Share with ${firstName}` : 'Share picture';

  const handleShare = async () => {
    if (!target || busy) return;
    setBusy('share');
    setError(null);
    try {
      await shareImage(target.uri, caption, target);
      onClose();
      onShared?.();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Sharing did not work. Save the picture to your gallery, then send it from there.'
      );
    } finally {
      setBusy(null);
    }
  };

  const handleSave = async () => {
    if (!target || busy) return;
    setBusy('save');
    setError(null);
    try {
      await saveToGallery(target.uri, target);
      setSaved(true);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'The picture could not be saved. Allow photo access and try again.'
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet visible={!!target} onClose={onClose}>
      {target ? (
        <View>
          <Text style={styles.title}>{title}</Text>
          <View style={styles.row}>
            <Image
              source={{ uri: target.uri }}
              style={styles.thumb}
              resizeMode="cover"
              accessibilityLabel="Design picture to share"
            />
            <View style={styles.messageWrap}>
              <Text style={styles.messageLabel}>Your message</Text>
              <Text style={styles.message} selectable>
                {caption}
              </Text>
            </View>
          </View>
          <Text style={styles.hint}>
            {Platform.OS === 'ios'
              ? 'Pick WhatsApp in the list — the picture and message go together.'
              : 'Pick WhatsApp in the list — the picture is attached. Add your message in the chat.'}
          </Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {saved ? (
            <Text style={styles.savedNote}>Saved to your gallery.</Text>
          ) : null}
          <TouchableOpacity
            style={[styles.shareBtn, busy ? styles.btnBusy : null]}
            onPress={handleShare}
            disabled={!!busy}
            activeOpacity={Opacity.pressed}
            accessibilityRole="button"
            accessibilityLabel="Share picture"
            accessibilityHint="Opens the share list with the picture attached. Pick WhatsApp there."
          >
            {busy === 'share' ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <SvgIcon name="logo-whatsapp" size={20} color={colors.onPrimary} />
            )}
            <Text style={styles.shareBtnText}>Share picture</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.saveBtn}
            onPress={handleSave}
            disabled={!!busy || saved}
            activeOpacity={Opacity.pressed}
            accessibilityRole="button"
            accessibilityLabel="Save to gallery"
          >
            {busy === 'save' ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <SvgIcon name="download-outline" size={18} color={colors.primary} />
            )}
            <Text style={styles.saveBtnText}>
              {saved ? 'Saved to gallery' : 'Save to gallery'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </BottomSheet>
  );
};

const createStyles = (Colors: ColorPalette) =>
  StyleSheet.create({
    title: {
      fontSize: Typography.lg,
      fontWeight: Typography.bold,
      color: Colors.textPrimary,
      marginBottom: Spacing.md,
    },
    row: { flexDirection: 'row', gap: Spacing.md },
    thumb: {
      width: 84,
      aspectRatio: CardLayout.mediaAspectRatio,
      borderRadius: Radius.md,
      backgroundColor: Colors.borderLight,
    },
    messageWrap: { flex: 1 },
    messageLabel: {
      fontSize: Typography.xs,
      fontWeight: Typography.semibold,
      color: Colors.textTertiary,
      marginBottom: Spacing.xs,
    },
    message: {
      fontSize: Typography.sm,
      lineHeight: 20,
      color: Colors.textSecondary,
    },
    hint: {
      fontSize: Typography.sm,
      lineHeight: 20,
      color: Colors.textTertiary,
      marginTop: Spacing.md,
    },
    error: {
      fontSize: Typography.sm,
      lineHeight: 20,
      color: Colors.overdue,
      marginTop: Spacing.sm,
    },
    savedNote: {
      fontSize: Typography.sm,
      lineHeight: 20,
      color: Colors.whatsappText,
      marginTop: Spacing.sm,
    },
    shareBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      minHeight: TouchTarget.minimum,
      backgroundColor: Colors.whatsapp,
      borderRadius: Radius.lg,
      paddingVertical: Spacing.md,
      marginTop: Spacing.md,
    },
    btnBusy: { opacity: Opacity.disabled },
    shareBtnText: {
      fontSize: Typography.base,
      fontWeight: Typography.semibold,
      color: Colors.onPrimary,
    },
    saveBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      minHeight: TouchTarget.minimum,
      paddingVertical: Spacing.sm,
      marginTop: Spacing.xs,
    },
    saveBtnText: {
      fontSize: Typography.base,
      fontWeight: Typography.semibold,
      color: Colors.primary,
    },
  });
