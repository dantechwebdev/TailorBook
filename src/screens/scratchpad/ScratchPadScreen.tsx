import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  Modal, Pressable, Alert, Platform, KeyboardAvoidingView, Linking, Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useStore } from '../../context/store';
import { Typography, Spacing, Radius, NOTE_INK_COLORS, CardLayout, TouchTarget } from '../../constants/theme';
import {
  MenuIcon, NotepadIcon, CheckIcon, SvgIcon, BackIcon,
} from '../../components/common/Icons';
import { ScratchNote } from '../../types';
import { useTheme } from '../../context/ThemeContext';
import RichEditor, { RichEditorHandle, EditorState } from './RichEditor';
import {
  noteHtml, htmlToPlain, wordCount, noteTitle, buildPdfHtml, pdfFileName,
  reminderPresets, sanitizeHtml,
} from '../../services/scratch/richText';
import {
  NoteTemplateType, TemplatePayload, InvoicePayload, PriceListPayload, DesignNotePayload,
  defaultInvoice, defaultPriceList, defaultDesignNote, parseTemplatePayload,
  templateTitle, templatePlain, templateBodyHtml, buildTemplatePdfHtml,
  parseMoneyToKobo, koboToInput, formatNaira, invoiceTotals, TEMPLATE_LABELS,
} from '../../services/scratch/templates';

// Scratch Pad — quick notes for designs.
// Dashboard of previous notes with one big "Quick scratch" button (no small
// add button), tap a note to open the writing page. Reminders live inside
// the editor (bell) and stay visible/manageable on the dashboard card.

function formatWhen(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const mins = Math.round((now.getTime() - d.getTime()) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.round(hrs / 24);
    if (days === 1) return 'yesterday';
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch { return ''; }
}

function reminderLabel(iso: string): string {
  const d = new Date(iso);
  if (d.getTime() < Date.now()) return 'Reminder passed';
  return `Reminds ${d.toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

const FONT_SIZES = [
  { label: 'S', px: '14' }, { label: 'M', px: '17' },
  { label: 'L', px: '21' }, { label: 'XL', px: '26' },
];

const ScratchPadScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const {
    scratchNotes, saveScratchNote, updateScratchNote, toggleScratchNote, deleteScratchNote,
    customers, settings, addJob, addCustomer, jobs,
  } = useStore();
  const { colors: Colors, shadow, isDark } = useTheme();

  const [query, setQuery] = useState('');
  const [showDone, setShowDone] = useState(false);
  // Editor session
  const [editing, setEditing] = useState<ScratchNote | null | 'new'>(null);
  const [title, setTitle] = useState('');
  const [html, setHtml] = useState('');
  const [plain, setPlain] = useState('');
  const [autosave, setAutosave] = useState(true);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'unsaved'>('idle');
  const [editorState, setEditorState] = useState<EditorState>({
    bold: false, italic: false, underline: false, bullet: false, numbered: false,
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderFor, setReminderFor] = useState<ScratchNote | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkText, setLinkText] = useState('');
  const [colourOpen, setColourOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [noteType, setNoteType] = useState<NoteTemplateType>('note');
  const [payload, setPayload] = useState<TemplatePayload | null>(null);
  const [editorNonce, setEditorNonce] = useState(0);
  const businessName = settings?.shopName || settings?.tailorName || '';
  const editorRef = useRef<RichEditorHandle>(null);
  const noteIdRef = useRef<string | undefined>(undefined);
  const dirtyRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Custom reminder pickers
  const [pickDays, setPickDays] = useState(1);
  const [pickHour, setPickHour] = useState(8);
  const [pickMinute, setPickMinute] = useState(0);

  const inkColours = useMemo(() => NOTE_INK_COLORS(isDark), [isDark]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...scratchNotes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (!q) return sorted;
    return sorted.filter((n) =>
      (n.title || '').toLowerCase().includes(q) || n.text.toLowerCase().includes(q));
  }, [scratchNotes, query]);
  const activeNotes = visible.filter((n) => !n.isDone);
  const doneNotes = visible.filter((n) => n.isDone);

  const currentNote = useMemo(
    () => (noteIdRef.current ? scratchNotes.find((n) => n.id === noteIdRef.current) : undefined),
    [scratchNotes, editing],
  );

  const persist = useCallback(async (t: string, h: string, p: string) => {
    if (!t.trim() && !p.trim()) return undefined;
    setSaveState('saving');
    const saved = await saveScratchNote({
      id: noteIdRef.current, title: t.trim(), text: p.trim(), content: sanitizeHtml(h),
      noteType, payload: payload ? JSON.stringify(payload) : undefined,
    });
    noteIdRef.current = saved.id;
    dirtyRef.current = false;
    setSaveState('saved');
    return saved;
  }, [saveScratchNote, noteType, payload]);

  const scheduleAutosave = useCallback((t: string, h: string, p: string) => {
    dirtyRef.current = true;
    if (!autosave) { setSaveState('unsaved'); return; }
    setSaveState('unsaved');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { void persist(t, h, p); }, 900);
  }, [autosave, persist]);

  useEffect(() => () => { if (saveTimer.current) clearTimeout(saveTimer.current); }, []);

  const openTemplate = (type: NoteTemplateType) => {
    setTemplateOpen(false);
    if (type === 'note') { openEditor(null); return; }
    const p = type === 'invoice' ? defaultInvoice(businessName)
      : type === 'price_list' ? defaultPriceList(businessName) : defaultDesignNote();
    noteIdRef.current = undefined; dirtyRef.current = false;
    setNoteType(type); setPayload(p);
    setTitle(templateTitle(type, p));
    setHtml(templateBodyHtml(type, p)); setPlain(templatePlain(type, p));
    setSaveState('unsaved'); setEditorNonce(n => n + 1); setEditing('new');
  };
  const updatePayload = (p: TemplatePayload) => {
    setPayload(p);
    const t = templateTitle(noteType, p); const h = templateBodyHtml(noteType, p); const pl = templatePlain(noteType, p);
    setTitle(t); setHtml(h); setPlain(pl); setEditorNonce(n => n + 1);
    dirtyRef.current = true;
    if (autosave) {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => { void persist(t, h, pl); }, 900);
    } else setSaveState('unsaved');
  };
  const openEditor = (note: ScratchNote | null) => {
    setNoteType((note?.noteType as NoteTemplateType) || 'note');
    setPayload(note ? parseTemplatePayload(note.noteType, note.payload) : null);
    noteIdRef.current = note?.id;
    dirtyRef.current = false;
    setTitle(note?.title || '');
    const body = note ? noteHtml(note.content, note.text) : '';
    setHtml(body);
    setPlain(note ? htmlToPlain(body) || note.text : '');
    setSaveState(note ? 'saved' : 'idle');
    setEditing(note ?? 'new');
    setTimeout(() => editorRef.current?.focus(), 450);
  };

  const closeEditor = async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const empty = !title.trim() && !plain.trim();
    if (empty) {
      // No clutter: an empty scratch never becomes a note.
      if (noteIdRef.current) await deleteScratchNote(noteIdRef.current);
    } else if (dirtyRef.current) {
      await persist(title, html, plain);
    }
    noteIdRef.current = undefined;
    setEditing(null);
    setMenuOpen(false);
  };

  const handleChange = (h: string, p: string) => {
    setHtml(h);
    setPlain(p);
    scheduleAutosave(title, h, p);
  };

  const handleTitle = (t: string) => {
    setTitle(t);
    scheduleAutosave(t, html, plain);
  };

  const saveNow = async () => {
    setMenuOpen(false);
    if (!title.trim() && !plain.trim()) {
      Alert.alert('Nothing to save yet', 'Write a few words first, then save.');
      return;
    }
    await persist(title, html, plain);
  };

  const saveAsCopy = async () => {
    setMenuOpen(false);
    if (!title.trim() && !plain.trim()) return;
    const copy = await saveScratchNote({
      title: `${noteTitle(title, plain)} (copy)`, text: plain.trim(), content: sanitizeHtml(html),
    });
    noteIdRef.current = copy.id;
    setTitle(copy.title || '');
    setSaveState('saved');
    Alert.alert('Saved as a copy', 'You are now editing the copy. The first note is unchanged.');
  };

  const newNote = async () => {
    setMenuOpen(false);
    if (dirtyRef.current && (title.trim() || plain.trim())) await persist(title, html, plain);
    openEditor(null);
  };

  const sharePdf = async () => {
    setMenuOpen(false);
    if (!title.trim() && !plain.trim()) {
      Alert.alert('Nothing to share yet', 'Write a few words first.');
      return;
    }
    const name = noteTitle(title, plain);
    const dateLabel = new Date().toLocaleDateString('en-NG', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
    try {
      if (Platform.OS === 'web') {
        await Print.printAsync({ html: payload && noteType !== 'note' ? buildTemplatePdfHtml(noteType, payload, dateLabel) : buildPdfHtml(name, dateLabel, html) });
        return;
      }
      const { uri } = await Print.printToFileAsync({ html: payload && noteType !== 'note' ? buildTemplatePdfHtml(noteType, payload, dateLabel) : buildPdfHtml(name, dateLabel, html) });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf', dialogTitle: pdfFileName(name), UTI: 'com.adobe.pdf',
        });
      } else {
        await Share.share({ message: `${name}\n\n${plain}` });
      }
    } catch {
      Alert.alert('Could not make the PDF', 'Please try again in a moment.');
    }
  };

  const deleteCurrent = () => {
    setMenuOpen(false);
    Alert.alert('Delete this note?', 'It will be removed from your Scratch Pad.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          if (noteIdRef.current) await deleteScratchNote(noteIdRef.current);
          noteIdRef.current = undefined;
          setEditing(null);
        },
      },
    ]);
  };

  const applyReminder = async (date: Date | null) => {
    // Reminder needs a saved note to attach to.
    let note = currentNote;
    if (!note) {
      if (!title.trim() && !plain.trim()) {
        Alert.alert('Write the note first', 'Add a few words, then set the reminder.');
        return;
      }
      note = await persist(title, html, plain);
    }
    if (!note) return;
    const fresh = { ...note, title: title.trim(), text: plain.trim(), content: sanitizeHtml(html) };
    await updateScratchNote(fresh, date);
    setReminderOpen(false);
    setReminderFor(null);
    if (date) {
      Alert.alert('Reminder set', `We will remind you ${reminderLabel(date.toISOString()).replace('Reminds ', 'on ')}.`);
    }
  };

  const applyCardReminder = async (date: Date | null) => {
    if (!reminderFor) return;
    await updateScratchNote(reminderFor, date);
    setReminderOpen(false);
    setReminderFor(null);
    if (date) Alert.alert('Reminder set', `We will remind you ${reminderLabel(date.toISOString()).replace('Reminds ', 'on ')}.`);
  };

  const insertLink = () => {
    const url = linkText.trim();
    if (!url) return;
    const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    editorRef.current?.command('createLink', href);
    setLinkText('');
    setLinkOpen(false);
  };

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: Spacing.base, paddingVertical: Spacing.md,
    },
    headerTitle: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.textPrimary },
    iconBtn: {
      width: 44, height: 44, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center',
    },
    scroll: { paddingHorizontal: Spacing.base, paddingBottom: 40 },
    quickBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm,
      backgroundColor: Colors.primary, borderRadius: Radius.lg,
      minHeight: 60, paddingHorizontal: Spacing.lg, marginBottom: Spacing.md, ...shadow.md,
    },
    quickBtnText: { color: Colors.onPrimary, fontSize: Typography.lg, fontWeight: Typography.bold },
    quickBtnSub: { color: Colors.onPrimary, fontSize: Typography.xs, opacity: 0.85 },
    search: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
      backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
      borderRadius: Radius.lg, paddingHorizontal: Spacing.md, minHeight: 48, marginBottom: Spacing.md,
    },
    searchInput: { flex: 1, fontSize: Typography.base, color: Colors.textPrimary, paddingVertical: 10 },
    empty: { alignItems: 'center', paddingTop: 56, gap: Spacing.sm },
    emptyTitle: { fontSize: Typography.lg, fontWeight: Typography.semibold, color: Colors.textSecondary },
    emptySub: {
      fontSize: Typography.sm, color: Colors.textTertiary, textAlign: 'center',
      paddingHorizontal: Spacing.xl, lineHeight: 20,
    },
    card: {
      backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border,
      borderRadius: CardLayout.radius, padding: CardLayout.padding, marginBottom: CardLayout.rowGap, ...shadow.sm,
    },
    cardDone: { opacity: 0.62 },
    cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
    cardTitle: {
      flex: 1, fontSize: Typography.base, fontWeight: Typography.bold,
      color: Colors.textPrimary, lineHeight: 22, minHeight: 44,
    },
    cardTitleDone: { textDecorationLine: 'line-through', color: Colors.textSecondary },
    cardPreview: { fontSize: Typography.sm, color: Colors.textSecondary, lineHeight: 20, minHeight: 40, marginTop: Spacing.xs },
    cardMeta: {
      flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', minHeight: 28,
      gap: Spacing.sm, marginTop: Spacing.sm,
    },
    cardTime: { fontSize: Typography.xs, color: Colors.textTertiary },
    reminderChip: {
      flexDirection: 'row', alignItems: 'center', gap: 5,
      backgroundColor: Colors.primaryFaint, borderRadius: Radius.full,
      paddingHorizontal: Spacing.sm, paddingVertical: 5, minHeight: 28,
    },
    reminderChipText: { fontSize: Typography.xs, color: Colors.primary, fontWeight: Typography.semibold },
    checkBtn: {
      width: 44, height: 44, margin: -8, alignItems: 'center', justifyContent: 'center',
    },
    checkCircle: {
      width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: Colors.border,
      alignItems: 'center', justifyContent: 'center',
    },
    checkCircleDone: { backgroundColor: Colors.ready, borderColor: Colors.ready },
    sectionHeader: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      minHeight: 44, marginTop: Spacing.sm,
    },
    sectionTitle: {
      fontSize: Typography.sm, fontWeight: Typography.semibold,
      color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5,
    },
    // ── Editor ──
    editorWrap: { flex: 1, backgroundColor: Colors.surface },
    editorTop: {
      flexDirection: 'row', alignItems: 'center', gap: 2,
      paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs,
      borderBottomWidth: 1, borderBottomColor: Colors.border, backgroundColor: Colors.surface,
    },
    savedText: { flex: 1, fontSize: Typography.xs, color: Colors.textTertiary, marginLeft: Spacing.xs },
    titleInput: {
      fontSize: 24, fontWeight: Typography.bold, color: Colors.textPrimary,
      paddingHorizontal: 18, paddingTop: 16, paddingBottom: 2, backgroundColor: Colors.surface,
    },
    wordBar: {
      flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
      paddingHorizontal: 18, paddingVertical: 6, backgroundColor: Colors.surface,
    },
    wordText: { fontSize: Typography.xs, color: Colors.textTertiary },
    toolbar: {
      flexDirection: 'row', alignItems: 'center',
      borderTopWidth: 1, borderTopColor: Colors.border,
      backgroundColor: Colors.surface, paddingHorizontal: Spacing.xs, paddingVertical: 4,
    },
    toolBtn: {
      minWidth: 44, minHeight: 44, borderRadius: Radius.md,
      alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6,
    },
    toolBtnActive: { backgroundColor: Colors.primaryFaint },
    toolLetter: { fontSize: 17, color: Colors.textPrimary },
    toolLetterActive: { color: Colors.primary },
    toolDivider: { width: 1, height: 26, backgroundColor: Colors.border, marginHorizontal: 2 },
    // ── Sheets ──
    overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: Colors.overlay },
    sheetWrap: { position: 'absolute', bottom: 0, left: 0, right: 0 },
    sheet: {
      backgroundColor: Colors.surface, borderTopLeftRadius: Radius.xxl,
      borderTopRightRadius: Radius.xxl, padding: Spacing.xl, paddingBottom: 36, gap: 4,
    },
    sheetTitle: {
      fontSize: Typography.lg, fontWeight: Typography.bold,
      color: Colors.textPrimary, marginBottom: Spacing.sm,
    },
    menuRow: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
      minHeight: 52, borderRadius: Radius.md, paddingHorizontal: Spacing.sm,
    },
    menuText: { flex: 1, fontSize: Typography.base, color: Colors.textPrimary },
    menuHint: { fontSize: Typography.xs, color: Colors.textTertiary },
    presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    presetChip: {
      borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.full,
      paddingHorizontal: Spacing.md, minHeight: 44, justifyContent: 'center',
      backgroundColor: Colors.surface,
    },
    presetText: { fontSize: Typography.sm, color: Colors.textPrimary, fontWeight: Typography.medium },
    stepperRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      minHeight: 52,
    },
    stepperLabel: { fontSize: Typography.base, color: Colors.textPrimary },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    stepBtn: {
      width: 44, height: 44, borderRadius: Radius.md, borderWidth: 1,
      borderColor: Colors.border, alignItems: 'center', justifyContent: 'center',
    },
    stepValue: { minWidth: 74, textAlign: 'center', fontSize: Typography.base, color: Colors.textPrimary, fontWeight: Typography.semibold },
    primaryBtn: {
      backgroundColor: Colors.primary, borderRadius: Radius.lg, minHeight: 54,
      alignItems: 'center', justifyContent: 'center', marginTop: Spacing.md,
    },
    primaryBtnText: { color: Colors.onPrimary, fontSize: Typography.base, fontWeight: Typography.bold },
    plainBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    plainBtnText: { fontSize: Typography.base, color: Colors.overdue, fontWeight: Typography.semibold },
    linkInput: {
      borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.lg,
      padding: Spacing.md, fontSize: Typography.base, color: Colors.textPrimary,
      backgroundColor: Colors.background, minHeight: 52,
    },
    swatchRow: { flexDirection: 'row', gap: Spacing.md, flexWrap: 'wrap', paddingVertical: Spacing.sm },
    swatch: { alignItems: 'center', gap: 6, minWidth: 52 },
    swatchDot: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: Colors.border },
    swatchLabel: { fontSize: Typography.xs, color: Colors.textSecondary },
    sizeRow: { flexDirection: 'row', gap: Spacing.sm },
  }), [Colors, shadow]);

  const tool = (
    label: string, active: boolean, onPress: () => void, content: React.ReactNode,
  ) => (
    <TouchableOpacity
      key={label}
      style={[styles.toolBtn, active && styles.toolBtnActive]}
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      activeOpacity={0.75}
    >
      {content}
    </TouchableOpacity>
  );
  const letter = (ch: string, active: boolean, extra?: object) => (
    <Text style={[styles.toolLetter, active && styles.toolLetterActive, extra]}>{ch}</Text>
  );

  const renderCard = (note: ScratchNote) => {
    const body = note.text.trim();
    const heading = noteTitle(note.title, body);
    const preview = body.replace(heading, '').trim() || body;
    return (
      <TouchableOpacity
        key={note.id}
        style={[styles.card, note.isDone && styles.cardDone]}
        onPress={() => openEditor(note)}
        activeOpacity={0.85}
        accessibilityLabel={`Open note ${heading}`}
      >
        <View style={styles.cardTop}>
          <Text style={[styles.cardTitle, note.isDone && styles.cardTitleDone]} numberOfLines={2}>
            {heading}
          </Text>
          <TouchableOpacity
            style={styles.checkBtn}
            onPress={() => toggleScratchNote(note.id)}
            accessibilityLabel={note.isDone ? 'Mark note not done' : 'Mark note done'}
          >
            <View style={[styles.checkCircle, note.isDone && styles.checkCircleDone]}>
              {note.isDone && <CheckIcon size={13} color={Colors.onPrimary} />}
            </View>
          </TouchableOpacity>
        </View>
        <Text style={styles.cardPreview} numberOfLines={2}>
          {preview && preview !== heading ? preview : '\u00A0'}
        </Text>
        <View style={styles.cardMeta}>
          {!!note.noteType && note.noteType !== 'note' && (
            <View style={styles.reminderChip}><Text style={styles.reminderChipText}>{TEMPLATE_LABELS[note.noteType as NoteTemplateType]}</Text></View>
          )}
          <Text style={styles.cardTime}>{formatWhen(note.updatedAt)}</Text>
          {note.reminderAt && !note.isDone ? (
            <TouchableOpacity
              style={styles.reminderChip}
              onPress={() => { setReminderFor(note); setReminderOpen(true); }}
              accessibilityLabel="Change reminder"
            >
              <SvgIcon name="notifications-outline" size={14} color={Colors.primary} />
              <Text style={styles.reminderChipText}>{reminderLabel(note.reminderAt)}</Text>
            </TouchableOpacity>
          ) : !note.isDone ? (
            <TouchableOpacity
              style={styles.reminderChip}
              onPress={() => { setReminderFor(note); setReminderOpen(true); }}
              accessibilityLabel="Set a reminder for this note"
            >
              <SvgIcon name="notifications-outline" size={14} color={Colors.primary} />
              <Text style={styles.reminderChipText}>Remind me</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  const reminderSheet = (onPick: (d: Date | null) => void, hasReminder: boolean) => (
    <Modal visible={reminderOpen} transparent animationType="slide" onRequestClose={() => setReminderOpen(false)}>
      <Pressable style={styles.overlay} onPress={() => setReminderOpen(false)} />
      <View style={styles.sheetWrap}>
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>Remind me about this note</Text>
          <View style={styles.presetGrid}>
            {reminderPresets().map((p) => (
              <TouchableOpacity key={p.label} style={styles.presetChip} onPress={() => onPick(p.date)}>
                <Text style={styles.presetText}>{p.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={[styles.sheetTitle, { fontSize: Typography.base, marginTop: Spacing.md }]}>
            Or pick a day and time
          </Text>
          <View style={styles.stepperRow}>
            <Text style={styles.stepperLabel}>Day</Text>
            <View style={styles.stepper}>
              <TouchableOpacity style={styles.stepBtn} onPress={() => setPickDays(Math.max(0, pickDays - 1))} accessibilityLabel="One day earlier">
                <Text style={styles.toolLetter}>−</Text>
              </TouchableOpacity>
              <Text style={styles.stepValue}>
                {pickDays === 0 ? 'Today' : pickDays === 1 ? 'Tomorrow' : `In ${pickDays} days`}
              </Text>
              <TouchableOpacity style={styles.stepBtn} onPress={() => setPickDays(Math.min(60, pickDays + 1))} accessibilityLabel="One day later">
                <Text style={styles.toolLetter}>+</Text>
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.stepperRow}>
            <Text style={styles.stepperLabel}>Time</Text>
            <View style={styles.stepper}>
              <TouchableOpacity style={styles.stepBtn} onPress={() => setPickHour((pickHour + 23) % 24)} accessibilityLabel="One hour earlier">
                <Text style={styles.toolLetter}>−</Text>
              </TouchableOpacity>
              <Text style={styles.stepValue}>
                {`${((pickHour + 11) % 12) + 1}:${String(pickMinute).padStart(2, '0')} ${pickHour < 12 ? 'am' : 'pm'}`}
              </Text>
              <TouchableOpacity style={styles.stepBtn} onPress={() => setPickHour((pickHour + 1) % 24)} accessibilityLabel="One hour later">
                <Text style={styles.toolLetter}>+</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.stepBtn} onPress={() => setPickMinute((pickMinute + 15) % 60)} accessibilityLabel="Change minutes">
                <Text style={[styles.toolLetter, { fontSize: 13 }]}>:15</Text>
              </TouchableOpacity>
            </View>
          </View>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => {
              const d = new Date();
              d.setDate(d.getDate() + pickDays);
              d.setHours(pickHour, pickMinute, 0, 0);
              if (d.getTime() <= Date.now()) {
                Alert.alert('That time has passed', 'Pick a time still ahead of us.');
                return;
              }
              onPick(d);
            }}
          >
            <Text style={styles.primaryBtnText}>Set reminder</Text>
          </TouchableOpacity>
          {hasReminder && (
            <TouchableOpacity style={styles.plainBtn} onPress={() => onPick(null)}>
              <Text style={styles.plainBtnText}>Remove reminder</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );

  // ─── Editor ────────────────────────────────────────────────────────────────
  if (editing !== null) {
    const words = wordCount(plain);
    return (
      <SafeAreaView style={styles.editorWrap} edges={['top', 'bottom']}>
        <View style={styles.editorTop}>
          <TouchableOpacity style={styles.iconBtn} onPress={closeEditor} accessibilityLabel="Close note">
            <SvgIcon name="chevron-back" size={24} color={Colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.savedText}>
            {saveState === 'saving' ? 'Saving…'
              : saveState === 'saved' ? 'Saved'
              : saveState === 'unsaved' ? (autosave ? 'Saving soon…' : 'Not saved yet')
              : 'New note'}
          </Text>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => { setReminderFor(null); setReminderOpen(true); }}
            accessibilityLabel="Set a reminder for this note"
          >
            <SvgIcon
              name="notifications-outline" size={22}
              color={currentNote?.reminderAt ? Colors.primary : Colors.textPrimary}
            />
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={sharePdf} accessibilityLabel="Share as PDF">
            <SvgIcon name="share-outline" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={() => setMenuOpen(true)} accessibilityLabel="Note options">
            <SvgIcon name="ellipsis-horizontal" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <TextInput
          style={styles.titleInput}
          value={title}
          onChangeText={handleTitle}
          placeholder="Title"
          placeholderTextColor={Colors.textTertiary}
          keyboardAppearance={isDark ? 'dark' : 'light'}
          selectionColor={Colors.primary}
          returnKeyType="next"
          onSubmitEditing={() => editorRef.current?.focus()}
          accessibilityLabel="Note title"
        />
        <View style={styles.wordBar}>
          <Text style={styles.wordText}>
            {currentNote?.reminderAt ? reminderLabel(currentNote.reminderAt) : 'Tap the bell to be reminded'}
          </Text>
          <Text style={styles.wordText}>{words} {words === 1 ? 'word' : 'words'}</Text>
        </View>


        {payload && noteType !== 'note' && (
          <ScrollView style={{maxHeight: 340}} contentContainerStyle={{paddingHorizontal:18,paddingBottom:12}} keyboardShouldPersistTaps="handled">
            {noteType === 'invoice' && (() => { const inv = payload as InvoicePayload; const tot = invoiceTotals(inv); const setInv = (patch: Partial<InvoicePayload>) => updatePayload({...inv,...patch}); return (<>
              <View style={styles.presetGrid}>
                {(['invoice','receipt'] as const).map(k=>(
                  <TouchableOpacity key={k} style={[styles.presetChip, inv.kind===k&&{borderColor:Colors.primary,backgroundColor:Colors.primaryFaint}]} onPress={()=>setInv({kind:k})} accessibilityRole="button" accessibilityLabel={k==='invoice'?'Invoice':'Receipt'} accessibilityState={{selected:inv.kind===k}}>
                    <Text style={styles.presetText}>{k==='invoice'?'Invoice':'Receipt'}</Text></TouchableOpacity>))}
              </View>
              <TextInput style={styles.linkInput} value={inv.customerName} onChangeText={v=>setInv({customerName:v})} placeholder="Customer name" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Customer name" />
              <View style={styles.presetGrid}>{customers.slice(0,8).map(c=>(
                <TouchableOpacity key={c.id} style={styles.presetChip} onPress={()=>setInv({customerName:c.name,customerId:c.id})} accessibilityRole="button" accessibilityLabel={`Customer ${c.name}`}><Text style={styles.presetText}>{c.name}</Text></TouchableOpacity>))}</View>
              {inv.items.map((row,i)=>(
                <View key={i} style={{flexDirection:'row',gap:8,alignItems:'center'}}>
                  <TextInput style={[styles.linkInput,{flex:1}]} value={row.description} onChangeText={v=>setInv({items:inv.items.map((r,j)=>j===i?{...r,description:v}:r)})} placeholder="What for? e.g. Sewing" placeholderTextColor={Colors.textTertiary} accessibilityLabel={`Item ${i+1}`} />
                  <TextInput style={[styles.linkInput,{width:96}]} value={koboToInput(row.amountKobo)} onChangeText={v=>setInv({items:inv.items.map((r,j)=>j===i?{...r,amountKobo:parseMoneyToKobo(v)}:r)})} placeholder="₦0" keyboardType="numeric" placeholderTextColor={Colors.textTertiary} accessibilityLabel={`Amount ${i+1}`} />
                  <TouchableOpacity style={styles.iconBtn} onPress={()=>setInv({items:inv.items.filter((_,j)=>j!==i)})} accessibilityLabel={`Remove item ${i+1}`}><SvgIcon name="trash-outline" size={20} color={Colors.overdue} /></TouchableOpacity>
                </View>))}
              <TouchableOpacity style={styles.plainBtn} onPress={()=>setInv({items:[...inv.items,{description:'',amountKobo:0}]})} accessibilityRole="button" accessibilityLabel="Add item"><Text style={[styles.plainBtnText,{color:Colors.primary}]}>Add item</Text></TouchableOpacity>
              <TextInput style={styles.linkInput} value={koboToInput(inv.depositKobo)} onChangeText={v=>setInv({depositKobo:parseMoneyToKobo(v)})} placeholder={inv.kind==='receipt'?'Amount received ₦':'Deposit paid ₦'} keyboardType="numeric" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Deposit paid" />
              <Text style={[styles.menuText,{marginTop:8}]}>Total {formatNaira(tot.totalKobo)} · Balance {inv.kind==='receipt'?'remaining':'due'} {formatNaira(tot.balanceKobo)}</Text>
            </>); })()}
            {noteType === 'price_list' && (() => { const pl = payload as PriceListPayload; const setPl=(patch:Partial<PriceListPayload>)=>updatePayload({...pl,...patch}); return (<>
              {pl.rows.map((row,i)=>(
                <View key={i} style={{flexDirection:'row',gap:8,alignItems:'center'}}>
                  <TextInput style={[styles.linkInput,{flex:1}]} value={row.description} onChangeText={v=>setPl({rows:pl.rows.map((r,j)=>j===i?{...r,description:v}:r)})} placeholder="Service" placeholderTextColor={Colors.textTertiary} accessibilityLabel={`Service ${i+1}`} />
                  <TextInput style={[styles.linkInput,{width:96}]} value={koboToInput(row.amountKobo)} onChangeText={v=>setPl({rows:pl.rows.map((r,j)=>j===i?{...r,amountKobo:parseMoneyToKobo(v)}:r)})} placeholder="₦0" keyboardType="numeric" placeholderTextColor={Colors.textTertiary} accessibilityLabel={`Price ${i+1}`} />
                  <TouchableOpacity style={styles.iconBtn} onPress={()=>setPl({rows:pl.rows.filter((_,j)=>j!==i)})} accessibilityLabel={`Remove service ${i+1}`}><SvgIcon name="trash-outline" size={20} color={Colors.overdue} /></TouchableOpacity>
                </View>))}
              <TouchableOpacity style={styles.plainBtn} onPress={()=>setPl({rows:[...pl.rows,{description:'',amountKobo:0}]})} accessibilityRole="button" accessibilityLabel="Add service"><Text style={[styles.plainBtnText,{color:Colors.primary}]}>Add service</Text></TouchableOpacity>
            </>); })()}
            {noteType === 'design_note' && (() => { const d = payload as DesignNotePayload; const setD=(patch:Partial<DesignNotePayload>)=>updatePayload({...d,...patch}); return (<>
              <TextInput style={styles.linkInput} value={d.customerName} onChangeText={v=>setD({customerName:v})} placeholder="Customer name" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Customer name" />
              <View style={styles.presetGrid}>{customers.slice(0,8).map(c=>(
                <TouchableOpacity key={c.id} style={styles.presetChip} onPress={()=>setD({customerName:c.name,customerId:c.id})} accessibilityRole="button" accessibilityLabel={`Customer ${c.name}`}><Text style={styles.presetText}>{c.name}</Text></TouchableOpacity>))}</View>
              <TextInput style={styles.linkInput} value={d.outfit} onChangeText={v=>setD({outfit:v})} placeholder="Outfit e.g. Senator" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Outfit" />
              <TextInput style={styles.linkInput} value={d.fabric} onChangeText={v=>setD({fabric:v})} placeholder="Fabric e.g. ankara" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Fabric" />
              <TextInput style={styles.linkInput} value={d.deliveryDate} onChangeText={v=>setD({deliveryDate:v})} placeholder="Delivery date e.g. 2027-01-20" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Delivery date" />
              <View style={styles.presetGrid}>{(['cut','sew','fit','finish'] as const).map(k=>(
                <TouchableOpacity key={k} style={[styles.presetChip,d.checklist[k]&&{borderColor:Colors.primary,backgroundColor:Colors.primaryFaint}]} onPress={()=>setD({checklist:{...d.checklist,[k]:!d.checklist[k]}})} accessibilityRole="button" accessibilityLabel={`${k} ${d.checklist[k]?'done':'to do'}`} accessibilityState={{selected:d.checklist[k]}}>
                  <Text style={styles.presetText}>{d.checklist[k]?'Done: ':'To do: '}{k}</Text></TouchableOpacity>))}</View>
              <TouchableOpacity style={styles.primaryBtn} accessibilityRole="button" accessibilityLabel={d.convertedJobId?'Open job':'Turn into a job'}
                onPress={async()=>{
                  if(d.convertedJobId){ Alert.alert('Already a job','This design note is already turned into a job.'); return; }
                  if(!d.customerName.trim()||!d.outfit.trim()){ Alert.alert('Add customer and outfit','Fill the customer name and outfit first.'); return; }
                  let customer = customers.find(c=>c.id===d.customerId) || customers.find(c=>c.name.toLowerCase()===d.customerName.trim().toLowerCase());
                  if(!customer) customer = await addCustomer({name:d.customerName.trim()} as any);
                  const job = await addJob({customerId:customer.id,customerName:customer.name,outfitType:d.outfit.trim(),fabric:d.fabric.trim()||undefined,style:d.styleNotes.trim()||undefined,deliveryDate:d.deliveryDate.trim()||new Date(Date.now()+7*86400000).toISOString().slice(0,10),deliveryType:'pickup',price:0,deposit:0,balance:0,status:'Pending',notes:d.styleNotes.trim()||undefined} as any);
                  updatePayload({...d,customerId:customer.id,convertedJobId:job.id});
                  Alert.alert('Job created',`${d.outfit} for ${customer.name} is now in your jobs.`);
                }}>
                <Text style={styles.primaryBtnText}>{d.convertedJobId?'Already turned into a job':'Turn into a job'}</Text>
              </TouchableOpacity>
            </>); })()}
          </ScrollView>
        )}

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <RichEditor
            key={`${editing === 'new' ? 'new' : editing.id}-${editorNonce}`}
            ref={editorRef}
            initialHtml={html}
            onChange={handleChange}
            onState={setEditorState}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always">
            <View style={styles.toolbar}>
              {tool('Bold', editorState.bold, () => editorRef.current?.command('bold'),
                letter('B', editorState.bold, { fontWeight: '800' }))}
              {tool('Italic', editorState.italic, () => editorRef.current?.command('italic'),
                letter('I', editorState.italic, { fontStyle: 'italic', fontFamily: 'serif' }))}
              {tool('Underline', editorState.underline, () => editorRef.current?.command('underline'),
                letter('U', editorState.underline, { textDecorationLine: 'underline' }))}
              <View style={styles.toolDivider} />
              {FONT_SIZES.map((s) => tool(`Text size ${s.label}`, false,
                () => editorRef.current?.command('fontSizePx', s.px),
                <Text style={[styles.toolLetter, { fontSize: 11 + Number(s.px) / 3 }]}>{s.label}</Text>))}
              {tool('Text colour', colourOpen, () => setColourOpen(true),
                letter('A', false, { color: Colors.primary, fontWeight: '700' }))}
              <View style={styles.toolDivider} />
              {tool('Bullet list', editorState.bullet,
                () => editorRef.current?.command('insertUnorderedList'),
                <SvgIcon name="list-outline" size={21} color={editorState.bullet ? Colors.primary : Colors.textPrimary} />)}
              {tool('Numbered list', editorState.numbered,
                () => editorRef.current?.command('insertOrderedList'),
                letter('1.', editorState.numbered, { fontSize: 15 }))}
              {tool('Align left', false, () => editorRef.current?.command('justifyLeft'),
                <SvgIcon name="align-left" size={21} color={Colors.textPrimary} />)}
              {tool('Align centre', false, () => editorRef.current?.command('justifyCenter'),
                <SvgIcon name="align-center" size={21} color={Colors.textPrimary} />)}
              {tool('Align right', false, () => editorRef.current?.command('justifyRight'),
                <SvgIcon name="align-right" size={21} color={Colors.textPrimary} />)}
              <View style={styles.toolDivider} />
              {tool('Add a link', false, () => setLinkOpen(true),
                <SvgIcon name="link-outline" size={21} color={Colors.textPrimary} />)}
              {tool('Undo', false, () => editorRef.current?.command('undo'),
                <SvgIcon name="arrow-undo-outline" size={21} color={Colors.textPrimary} />)}
              {tool('Redo', false, () => editorRef.current?.command('redo'),
                <SvgIcon name="arrow-redo-outline" size={21} color={Colors.textPrimary} />)}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>

        {/* Note options (File menu in plain words) */}
        <Modal visible={menuOpen} transparent animationType="slide" onRequestClose={() => setMenuOpen(false)}>
          <Pressable style={styles.overlay} onPress={() => setMenuOpen(false)} />
          <View style={styles.sheetWrap}>
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>This note</Text>
              {[
                { icon: 'create-outline', label: 'New note', hint: '', onPress: newNote },
                { icon: 'checkmark', label: 'Save now', hint: autosave ? 'Also saves itself as you write' : '', onPress: saveNow },
                { icon: 'copy-outline', label: 'Save as a copy', hint: '', onPress: saveAsCopy },
                { icon: 'share-outline', label: 'Share as PDF', hint: '', onPress: sharePdf },
                {
                  icon: 'notifications-outline', label: 'Remind me',
                  hint: currentNote?.reminderAt ? reminderLabel(currentNote.reminderAt) : '',
                  onPress: () => { setMenuOpen(false); setReminderFor(null); setReminderOpen(true); },
                },
              ].map((row) => (
                <TouchableOpacity key={row.label} style={styles.menuRow} onPress={row.onPress}>
                  <SvgIcon name={row.icon} size={22} color={Colors.primary} />
                  <Text style={styles.menuText}>{row.label}</Text>
                  {!!row.hint && <Text style={styles.menuHint}>{row.hint}</Text>}
                </TouchableOpacity>
              ))}
              <TouchableOpacity
                style={styles.menuRow}
                onPress={() => setAutosave((v) => !v)}
                accessibilityState={{ checked: autosave }}
              >
                <SvgIcon name="time-outline" size={22} color={Colors.primary} />
                <Text style={styles.menuText}>Save by itself as I write</Text>
                <View style={[styles.checkCircle, autosave && styles.checkCircleDone]}>
                  {autosave && <CheckIcon size={13} color={Colors.onPrimary} />}
                </View>
              </TouchableOpacity>
              <TouchableOpacity style={styles.menuRow} onPress={deleteCurrent}>
                <SvgIcon name="trash-outline" size={22} color={Colors.overdue} />
                <Text style={[styles.menuText, { color: Colors.overdue }]}>Delete note</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.menuRow} onPress={closeEditor}>
                <SvgIcon name="close" size={22} color={Colors.textSecondary} />
                <Text style={styles.menuText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Link */}
        <Modal visible={linkOpen} transparent animationType="slide" onRequestClose={() => setLinkOpen(false)}>
          <Pressable style={styles.overlay} onPress={() => setLinkOpen(false)} />
          <View style={styles.sheetWrap}>
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>Add a link</Text>
              <Text style={styles.menuHint}>Select the words first, then paste the link here.</Text>
              <TextInput
                style={styles.linkInput}
                value={linkText}
                onChangeText={setLinkText}
                placeholder="example.com/design"
                placeholderTextColor={Colors.textTertiary}
                autoCapitalize="none"
                keyboardType="url"
                autoFocus
                accessibilityLabel="Link address"
              />
              <TouchableOpacity style={styles.primaryBtn} onPress={insertLink}>
                <Text style={styles.primaryBtnText}>Add link</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Colour */}
        <Modal visible={colourOpen} transparent animationType="slide" onRequestClose={() => setColourOpen(false)}>
          <Pressable style={styles.overlay} onPress={() => setColourOpen(false)} />
          <View style={styles.sheetWrap}>
            <View style={styles.sheet}>
              <Text style={styles.sheetTitle}>Text colour</Text>
              <View style={styles.swatchRow}>
                {inkColours.map((c) => (
                  <TouchableOpacity
                    key={c.label}
                    style={styles.swatch}
                    onPress={() => { editorRef.current?.command('foreColor', c.value); setColourOpen(false); }}
                    accessibilityLabel={`${c.label} text`}
                  >
                    <View style={[styles.swatchDot, { backgroundColor: c.value }]} />
                    <Text style={styles.swatchLabel}>{c.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        </Modal>

        {reminderSheet(applyReminder, !!currentNote?.reminderAt)}
      </SafeAreaView>
    );
  }

  // ─── Dashboard ─────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => navigation.navigate('MainTabs')}
            accessibilityLabel="Back to home"
          >
            <BackIcon size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
            accessibilityLabel="Open menu"
          >
            <MenuIcon size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <Text style={styles.headerTitle}>Scratch Pad</Text>
        <View style={{ width: 88 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <TouchableOpacity
          style={styles.quickBtn}
          onPress={() => setTemplateOpen(true)}
          activeOpacity={0.88}
          accessibilityLabel="Quick scratch, start a new note"
        >
          <SvgIcon name="create-outline" size={24} color={Colors.onPrimary} />
          <View>
            <Text style={styles.quickBtnText}>Quick scratch</Text>
            <Text style={styles.quickBtnSub}>Jot a design idea before it flies away</Text>
          </View>
        </TouchableOpacity>

        {scratchNotes.length > 0 && (
          <View style={styles.search}>
            <SvgIcon name="search-outline" size={19} color={Colors.textTertiary} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search your notes"
              placeholderTextColor={Colors.textTertiary}
              keyboardAppearance={isDark ? 'dark' : 'light'}
              selectionColor={Colors.primary}
              accessibilityLabel="Search your notes"
            />
          </View>
        )}

        {activeNotes.length === 0 && doneNotes.length === 0 && (
          <View style={styles.empty}>
            <NotepadIcon size={54} color={Colors.border} />
            <Text style={styles.emptyTitle}>
              {query ? 'No note matches that' : 'Nothing jotted down yet'}
            </Text>
            <Text style={styles.emptySub}>
              {query
                ? 'Try another word, or start a quick scratch above.'
                : 'Tap Quick scratch and write it like you would on paper — measurements, fabric ideas, anything.'}
            </Text>
          </View>
        )}

        {activeNotes.map(renderCard)}

        {doneNotes.length > 0 && (
          <>
            <TouchableOpacity
              style={styles.sectionHeader}
              onPress={() => setShowDone((v) => !v)}
              accessibilityLabel={showDone ? 'Hide done notes' : 'Show done notes'}
            >
              <Text style={styles.sectionTitle}>Done ({doneNotes.length})</Text>
              <SvgIcon
                name={showDone ? 'chevron-down' : 'chevron-forward'}
                size={18} color={Colors.textTertiary}
              />
            </TouchableOpacity>
            {showDone && doneNotes.map(renderCard)}
          </>
        )}
      </ScrollView>

      <Modal visible={templateOpen} transparent animationType="slide" onRequestClose={() => setTemplateOpen(false)}>
        <Pressable style={styles.overlay} onPress={() => setTemplateOpen(false)} />
        <View style={styles.sheetWrap}><View style={styles.sheet}>
          <Text style={styles.sheetTitle}>Start a quick scratch</Text>
          {([
            ['note','create-outline','Blank note','Jot anything, your way'],
            ['invoice','receipt-outline','Invoice','Bill a customer, share as PDF'],
            ['price_list','pricetag-outline','Price list','Your services and prices, ready to send'],
            ['design_note','cut-outline','Design note','Capture a design, turn it into a job'],
          ] as [NoteTemplateType,string,string,string][]).map(([type,icon,label,hint]) => (
            <TouchableOpacity key={type} style={styles.menuRow} onPress={() => openTemplate(type)} accessibilityRole="button" accessibilityLabel={`Start ${label}`}>
              <SvgIcon name={icon} size={24} color={Colors.primary} />
              <View style={{flex:1}}><Text style={styles.menuText}>{label}</Text><Text style={styles.menuHint}>{hint}</Text></View>
              <SvgIcon name="chevron-forward-outline" size={18} color={Colors.textTertiary} />
            </TouchableOpacity>))}
        </View></View>
      </Modal>

      {reminderSheet(applyCardReminder, !!reminderFor?.reminderAt)}
    </SafeAreaView>
  );
};

export default ScratchPadScreen;
