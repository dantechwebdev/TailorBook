import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  Modal, Pressable, Alert, Platform, KeyboardAvoidingView, Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, DrawerActions, useFocusEffect } from '@react-navigation/native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useStore } from '../../context/store';
import { Typography, Spacing, Radius, NOTE_INK_COLORS, ScreenLayout } from '../../constants/theme';
import {
  NotepadIcon, CheckIcon, SvgIcon,
} from '../../components/common/Icons';
import { ScreenHeader, OptionsMenu, OptionsSheet } from '../../components/common/OptionsMenu';
import { showSuccessMoment } from '../../components/success/SuccessMoment';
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
  parseMoneyToKobo, koboToInput, formatNaira, invoiceTotals, TEMPLATE_LABELS, designNoteJobCheck,
} from '../../services/scratch/templates';
import { createLatestSaver } from '../../services/scratch/autosave';

// Scratch Pad — quick notes for designs.
// Opens straight to a blank note, ready to write. Previous notes,
// templates (invoice/price list/design note) live in the options menu.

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

interface EditorSnapshot {
  title: string; html: string; plain: string;
  noteType: NoteTemplateType; payload: TemplatePayload | null;
}

const ScratchPadScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const {
    scratchNotes, saveScratchNote, updateScratchNote, toggleScratchNote, deleteScratchNote,
    customers, settings, addJob, addCustomer, updateCustomer, jobs,
  } = useStore();
  const { colors: Colors, shadow, isDark } = useTheme();

  const [query, setQuery] = useState('');
  const [showDone, setShowDone] = useState(false);
  // Editor session
  const [editing, setEditing] = useState<ScratchNote | null | 'new'>('new');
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
  const [cardMenuFor, setCardMenuFor] = useState<ScratchNote | null>(null);
  const [formatOpen, setFormatOpen] = useState(false);
  const [noteType, setNoteType] = useState<NoteTemplateType>('note');
  const [payload, setPayload] = useState<TemplatePayload | null>(null);
  const [editorNonce, setEditorNonce] = useState(0);
  const businessName = settings?.shopName || settings?.tailorName || '';
  const currency = settings?.currency || '₦';
  const editorRef = useRef<RichEditorHandle>(null);
  const noteIdRef = useRef<string | undefined>(undefined);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autosaveRef = useRef(autosave);
  autosaveRef.current = autosave;
  const saveNoteRef = useRef(saveScratchNote);
  saveNoteRef.current = saveScratchNote;
  const lastSavedRef = useRef<ScratchNote | undefined>(undefined);
  // Every edit lands here synchronously; a save always writes the newest
  // snapshot, so the final keystroke can never be one edit behind.
  const saverRef = useRef<ReturnType<typeof createLatestSaver<EditorSnapshot>> | null>(null);
  if (!saverRef.current) {
    saverRef.current = createLatestSaver<EditorSnapshot>(async (snap) => {
      if (!snap.title.trim() && !snap.plain.trim()) return;
      setSaveState('saving');
      const saved = await saveNoteRef.current({
        id: noteIdRef.current, title: snap.title.trim(), text: snap.plain.trim(),
        content: sanitizeHtml(snap.html), noteType: snap.noteType,
        payload: snap.payload ? JSON.stringify(snap.payload) : undefined,
      });
      noteIdRef.current = saved.id;
      lastSavedRef.current = saved;
      setSaveState('saved');
    });
  }
  const saver = saverRef.current;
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

  const recordEdit = useCallback((snap: EditorSnapshot) => {
    saver.edit(snap);
    setSaveState('unsaved');
    if (!autosaveRef.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    // The timer saves whatever is newest when it fires — never a stale copy.
    saveTimer.current = setTimeout(() => { void saver.flush(); }, 900);
  }, [saver]);

  /** Flush the newest snapshot now; returns the saved note when there is one. */
  const persist = useCallback(async (): Promise<ScratchNote | undefined> => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const snap = saver.latest();
    if (!snap || (!snap.title.trim() && !snap.plain.trim())) return undefined;
    await saver.flush();
    return lastSavedRef.current;
  }, [saver]);

  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    // Leaving the screen entirely must not strand a pending final edit.
    void saver.flush();
  }, [saver]);

  const openTemplate = (type: NoteTemplateType) => {
    setTemplateOpen(false);
    if (type === 'note') { openEditor(null); return; }
    const p = type === 'invoice' ? defaultInvoice(businessName)
      : type === 'price_list' ? defaultPriceList(businessName) : defaultDesignNote();
    noteIdRef.current = undefined; lastSavedRef.current = undefined;
    const t = templateTitle(type, p);
    const h = templateBodyHtml(type, p, currency);
    const pl = templatePlain(type, p, currency);
    saver.reset({ title: t, html: h, plain: pl, noteType: type, payload: p });
    setNoteType(type); setPayload(p);
    setTitle(t); setHtml(h); setPlain(pl);
    setSaveState('unsaved'); setEditorNonce(n => n + 1); setEditing('new');
  };
  const updatePayload = (p: TemplatePayload) => {
    setPayload(p);
    const t = templateTitle(noteType, p);
    const h = templateBodyHtml(noteType, p, currency);
    const pl = templatePlain(noteType, p, currency);
    setTitle(t); setHtml(h); setPlain(pl); setEditorNonce(n => n + 1);
    recordEdit({ title: t, html: h, plain: pl, noteType, payload: p });
  };
  const openEditor = (note: ScratchNote | null) => {
    const type = (note?.noteType as NoteTemplateType) || 'note';
    const p = note ? parseTemplatePayload(note.noteType, note.payload) : null;
    const body = note ? noteHtml(note.content, note.text) : '';
    const pl = note ? htmlToPlain(body) || note.text : '';
    noteIdRef.current = note?.id;
    lastSavedRef.current = note ?? undefined;
    saver.reset({ title: note?.title || '', html: body, plain: pl, noteType: type, payload: p });
    setNoteType(type); setPayload(p);
    setTitle(note?.title || ''); setHtml(body); setPlain(pl);
    setSaveState(note ? 'saved' : 'idle');
    setEditing(note ?? 'new');
    setTimeout(() => editorRef.current?.focus(), 450);
  };

  const editingRef = useRef(editing);
  editingRef.current = editing;
  const firstFocusRef = useRef(true);
  useFocusEffect(useCallback(() => {
    if (firstFocusRef.current) { firstFocusRef.current = false; return; }
    if (editingRef.current === null) openEditor(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []));

  const closeEditor = async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const snap = saver.latest();
    const empty = !snap || (!snap.title.trim() && !snap.plain.trim());
    if (empty) {
      // No clutter: an empty scratch never becomes a note.
      saver.reset();
      if (noteIdRef.current) await deleteScratchNote(noteIdRef.current);
    } else {
      // Always flush on close: the final edit persists even if the
      // autosave timer had not fired yet (or autosave is off).
      await saver.flush();
    }
    noteIdRef.current = undefined;
    lastSavedRef.current = undefined;
    setEditing(null);
    setMenuOpen(false);
  };

  const handleChange = (h: string, p: string) => {
    setHtml(h);
    setPlain(p);
    const base = saver.latest();
    recordEdit({
      title: base?.title ?? title, html: h, plain: p,
      noteType: base?.noteType ?? noteType, payload: base?.payload ?? payload,
    });
  };

  const handleTitle = (t: string) => {
    setTitle(t);
    const base = saver.latest();
    recordEdit({
      title: t, html: base?.html ?? html, plain: base?.plain ?? plain,
      noteType: base?.noteType ?? noteType, payload: base?.payload ?? payload,
    });
  };

  const saveNow = async () => {
    setMenuOpen(false);
    const snap = saver.latest();
    if (!snap || (!snap.title.trim() && !snap.plain.trim())) {
      Alert.alert('Nothing to save yet', 'Write a few words first, then save.');
      return;
    }
    await persist();
  };

  const saveAsCopy = async () => {
    setMenuOpen(false);
    const snap = saver.latest();
    if (!snap || (!snap.title.trim() && !snap.plain.trim())) return;
    const copy = await saveScratchNote({
      title: `${noteTitle(snap.title, snap.plain)} (copy)`, text: snap.plain.trim(),
      content: sanitizeHtml(snap.html), noteType: snap.noteType,
      payload: snap.payload ? JSON.stringify(snap.payload) : undefined,
    });
    noteIdRef.current = copy.id;
    lastSavedRef.current = copy;
    saver.reset({ ...snap, title: copy.title || '' });
    setTitle(copy.title || '');
    setSaveState('saved');
    Alert.alert('Saved as a copy', 'You are now editing the copy. The first note is unchanged.');
  };

  const newNote = async () => {
    setMenuOpen(false);
    await persist();
    openEditor(null);
  };

  const sharePdf = async () => {
    setMenuOpen(false);
    const snap = saver.latest();
    const snapTitle = snap?.title ?? title;
    const snapPlain = snap?.plain ?? plain;
    const snapHtml = snap?.html ?? html;
    const snapPayload = snap?.payload ?? payload;
    const snapType = snap?.noteType ?? noteType;
    if (!snapTitle.trim() && !snapPlain.trim()) {
      Alert.alert('Nothing to share yet', 'Write a few words first.');
      return;
    }
    const name = noteTitle(snapTitle, snapPlain);
    const dateLabel = new Date().toLocaleDateString('en-NG', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
    try {
      if (Platform.OS === 'web') {
        await Print.printAsync({ html: snapPayload && snapType !== 'note' ? buildTemplatePdfHtml(snapType, snapPayload, dateLabel, currency) : buildPdfHtml(name, dateLabel, snapHtml) });
        return;
      }
      const { uri } = await Print.printToFileAsync({ html: snapPayload && snapType !== 'note' ? buildTemplatePdfHtml(snapType, snapPayload, dateLabel, currency) : buildPdfHtml(name, dateLabel, snapHtml) });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf', dialogTitle: pdfFileName(name), UTI: 'com.adobe.pdf',
        });
      } else {
        await Share.share({ message: `${name}\n\n${snapPlain}` });
      }
      if (snapType === 'invoice') {
        showSuccessMoment({
          kind: 'invoice_sent',
          seed: `${name}:${Date.now()}`,
          context: {},
          actions: [
            {
              label: 'Back to notes',
              icon: 'document-text-outline',
              primary: true,
              onPress: () => {},
            },
          ],
        });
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
          if (saveTimer.current) clearTimeout(saveTimer.current);
          saver.reset();
          if (noteIdRef.current) await deleteScratchNote(noteIdRef.current);
          noteIdRef.current = undefined;
          lastSavedRef.current = undefined;
          setEditing(null);
        },
      },
    ]);
  };

  const applyReminder = async (date: Date | null) => {
    // Reminder needs a saved note to attach to.
    const snap = saver.latest();
    if (!snap || (!snap.title.trim() && !snap.plain.trim())) {
      Alert.alert('Write the note first', 'Add a few words, then set the reminder.');
      return;
    }
    // Flush first so the reminder attaches to the newest saved note.
    const note = (await persist()) ?? currentNote;
    if (!note) return;
    const fresh = { ...note, title: snap.title.trim(), text: snap.plain.trim(), content: sanitizeHtml(snap.html) };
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
    iconBtn: {
      width: 44, height: 44, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center',
    },
    scroll: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: 40 },
    quickBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm,
      backgroundColor: Colors.primary, borderRadius: Radius.lg,
      minHeight: ScreenLayout.primaryMinHeight, paddingHorizontal: Spacing.lg, marginBottom: Spacing.lg, ...shadow.md,
    },
    quickBtnText: { color: Colors.onPrimary, fontSize: Typography.lg, fontWeight: Typography.bold },
    quickBtnSub: { color: Colors.onPrimary, fontSize: Typography.xs, opacity: 0.85 },
    search: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
      backgroundColor: Colors.surface,
      borderRadius: Radius.full, paddingHorizontal: Spacing.base, minHeight: 52, marginBottom: Spacing.lg,
    },
    searchInput: { flex: 1, fontSize: Typography.base, color: Colors.textPrimary, paddingVertical: 10 },
    empty: { alignItems: 'center', paddingTop: 56, gap: Spacing.sm },
    emptyTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: Colors.textPrimary },
    emptySub: {
      fontSize: Typography.base, color: Colors.textSecondary, textAlign: 'center',
      paddingHorizontal: Spacing.xl, lineHeight: 20,
    },
    card: {
      paddingVertical: Spacing.lg,
      borderBottomWidth: 1, borderBottomColor: Colors.borderLight,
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
      paddingHorizontal: Spacing.md, paddingVertical: 5, minHeight: 44,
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
      backgroundColor: Colors.surface,
    },
    savedText: { flex: 1, fontSize: Typography.sm, color: Colors.textSecondary, marginLeft: Spacing.xs },
    titleInput: {
      fontSize: 26, lineHeight: 32, fontWeight: Typography.extrabold, color: Colors.textPrimary,
      paddingHorizontal: ScreenLayout.gutter, paddingTop: Spacing.lg, paddingBottom: 2, backgroundColor: Colors.surface,
    },
    wordBar: {
      flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
      paddingHorizontal: ScreenLayout.gutter, paddingVertical: 6, backgroundColor: Colors.surface,
    },
    wordText: { fontSize: Typography.xs, color: Colors.textTertiary },
    toolbar: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around',
      backgroundColor: Colors.surface, paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs,
    },
    toolBtn: {
      minWidth: 44, minHeight: 44, borderRadius: Radius.md,
      alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6,
    },
    toolBtnActive: { backgroundColor: Colors.primaryFaint },
    toolLetter: { fontSize: 17, color: Colors.textPrimary },
    toolLetterActive: { color: Colors.primary },
    // ── Sheets ──
    overlay: { ...StyleSheet.absoluteFill, backgroundColor: Colors.overlay },
    sheetWrap: { position: 'absolute', bottom: 0, left: 0, right: 0 },
    sheet: {
      backgroundColor: Colors.surfaceElevated, borderTopLeftRadius: Radius.xxl,
      borderTopRightRadius: Radius.xxl, paddingHorizontal: ScreenLayout.gutter, paddingTop: Spacing.lg, paddingBottom: 36, gap: 4,
    },
    sheetTitle: {
      fontSize: Typography.lg, fontWeight: Typography.bold,
      color: Colors.textPrimary, marginBottom: Spacing.sm,
    },
    menuText: { flex: 1, fontSize: Typography.base, color: Colors.textPrimary },
    menuHint: { fontSize: Typography.xs, color: Colors.textTertiary },
    presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    presetChip: {
      borderRadius: Radius.full,
      paddingHorizontal: Spacing.md, minHeight: 44, justifyContent: 'center',
      backgroundColor: Colors.background,
    },
    presetText: { fontSize: Typography.sm, color: Colors.textPrimary, fontWeight: Typography.medium },
    stepperRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      minHeight: 52,
    },
    stepperLabel: { fontSize: Typography.base, color: Colors.textPrimary },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    stepBtn: {
      width: 44, height: 44, borderRadius: Radius.full,
      backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center',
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
      borderRadius: Radius.lg,
      paddingHorizontal: Spacing.base, paddingVertical: Spacing.md, fontSize: Typography.base, color: Colors.textPrimary,
      backgroundColor: Colors.inputBackground, minHeight: 52, marginVertical: 4,
    },
    swatchRow: { flexDirection: 'row', gap: Spacing.md, flexWrap: 'wrap', paddingVertical: Spacing.sm },
    swatch: { alignItems: 'center', gap: 6, minWidth: 52 },
    swatchDot: { width: 40, height: 40, borderRadius: 20 },
    swatchLabel: { fontSize: Typography.xs, color: Colors.textSecondary },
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
        onLongPress={() => setCardMenuFor(note)}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`Open note ${heading}`}
        accessibilityHint="Long press for note options"
      >
        <View style={styles.cardTop}>
          <Text style={[styles.cardTitle, note.isDone && styles.cardTitleDone]} numberOfLines={2}>
            {heading}
          </Text>
          <TouchableOpacity
            style={styles.checkBtn}
            onPress={() => toggleScratchNote(note.id)}
            accessibilityRole="button"
            accessibilityLabel={note.isDone ? 'Mark note not done' : 'Mark note done'}
            accessibilityState={{ checked: note.isDone }}
          >
            <View style={[styles.checkCircle, note.isDone && styles.checkCircleDone]}>
              {note.isDone && <CheckIcon size={13} color={Colors.onPrimary} />}
            </View>
          </TouchableOpacity>
          <OptionsMenu
            title={heading}
            accessibilityLabel={`Options for note ${heading}`}
            actions={[
              { label: 'Open note', icon: 'create-outline', onPress: () => openEditor(note) },
              { label: note.isDone ? 'Mark not done' : 'Mark done', icon: 'checkmark-circle-outline', onPress: () => toggleScratchNote(note.id) },
              { label: note.reminderAt ? 'Change reminder' : 'Set a reminder', hint: note.reminderAt ? reminderLabel(note.reminderAt) : undefined, icon: 'notifications-outline', onPress: () => { setReminderFor(note); setReminderOpen(true); } },
              { label: 'Delete note', icon: 'trash-outline', destructive: true, onPress: () => Alert.alert('Delete this note?', 'It will be removed from your Scratch Pad.', [{ text: 'Keep it', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => deleteScratchNote(note.id) }]) },
            ]}
          />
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
          <TouchableOpacity style={styles.iconBtn} onPress={closeEditor} accessibilityRole="button" accessibilityLabel="Close note">
            <SvgIcon name="chevron-back" size={24} color={Colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.savedText} accessibilityLiveRegion="polite">
            {saveState === 'saving' ? 'Saving…'
              : saveState === 'saved' ? 'Saved'
              : saveState === 'unsaved' ? (autosave ? 'Saving soon…' : 'Not saved yet')
              : 'New note'}
            {currentNote?.reminderAt ? ` · ${reminderLabel(currentNote.reminderAt)}` : ''}
          </Text>
          <OptionsMenu
            title="This note"
            accessibilityLabel="Note options"
            actions={[
              { label: 'All notes', hint: 'Previous notes and templates', icon: 'list-outline', onPress: closeEditor },
              { label: 'Invoice', icon: 'receipt-outline', onPress: async () => { await persist(); openTemplate('invoice'); } },
              { label: 'Price list', icon: 'pricetag-outline', onPress: async () => { await persist(); openTemplate('price_list'); } },
              { label: 'Design note', icon: 'cut-outline', onPress: async () => { await persist(); openTemplate('design_note'); } },
              { label: 'Share as PDF', icon: 'share-outline', onPress: sharePdf },
              { label: currentNote?.reminderAt ? 'Change reminder' : 'Remind me', hint: currentNote?.reminderAt ? reminderLabel(currentNote.reminderAt) : undefined, icon: 'notifications-outline', onPress: () => { setReminderFor(null); setReminderOpen(true); } },
              { label: 'Save now', hint: autosave ? 'Also saves itself as you write' : undefined, icon: 'checkmark', onPress: saveNow },
              { label: 'Save by itself as I write', icon: 'time-outline', selected: autosave, onPress: () => { const next = !autosave; setAutosave(next); if (next) void saver.flush(); } },
              { label: 'Save as a copy', icon: 'copy-outline', onPress: saveAsCopy },
              { label: 'New note', icon: 'create-outline', onPress: newNote },
              { label: 'Delete note', icon: 'trash-outline', destructive: true, onPress: deleteCurrent },
              { label: 'Close note', icon: 'close', onPress: closeEditor },
            ]}
          />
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
          <Text style={styles.wordText}>{noteType !== 'note' ? TEMPLATE_LABELS[noteType] : ''}</Text>
          <Text style={styles.wordText}>{words} {words === 1 ? 'word' : 'words'}</Text>
        </View>


        {payload && noteType !== 'note' && (
          <ScrollView style={{maxHeight: noteType === 'design_note' ? 500 : 340}} contentContainerStyle={{paddingHorizontal:18,paddingBottom:12}} keyboardShouldPersistTaps="handled">
            {noteType === 'invoice' && (() => { const inv = payload as InvoicePayload; const tot = invoiceTotals(inv); const setInv = (patch: Partial<InvoicePayload>) => updatePayload({...inv,...patch}); return (<>
              <View style={styles.presetGrid}>
                {(['invoice','receipt'] as const).map(k=>(
                  <TouchableOpacity key={k} style={[styles.presetChip, inv.kind===k&&{backgroundColor:Colors.primary}]} onPress={()=>setInv({kind:k})} accessibilityRole="button" accessibilityLabel={k==='invoice'?'Invoice':'Receipt'} accessibilityState={{selected:inv.kind===k}}>
                    <Text style={[styles.presetText, inv.kind===k&&{color:Colors.onPrimary}]}>{k==='invoice'?'Invoice':'Receipt'}</Text></TouchableOpacity>))}
              </View>
              <TextInput style={styles.linkInput} value={inv.customerName} onChangeText={v=>setInv({customerName:v})} placeholder="Customer name" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Customer name" />
              <View style={styles.presetGrid}>{customers.slice(0,8).map(c=>(
                <TouchableOpacity key={c.id} style={styles.presetChip} onPress={()=>setInv({customerName:c.name,customerId:c.id})} accessibilityRole="button" accessibilityLabel={`Customer ${c.name}`}><Text style={styles.presetText}>{c.name}</Text></TouchableOpacity>))}</View>
              {inv.items.map((row,i)=>(
                <View key={i} style={{flexDirection:'row',gap:8,alignItems:'center'}}>
                  <TextInput style={[styles.linkInput,{flex:1}]} value={row.description} onChangeText={v=>setInv({items:inv.items.map((r,j)=>j===i?{...r,description:v}:r)})} placeholder="What for? e.g. Sewing" placeholderTextColor={Colors.textTertiary} accessibilityLabel={`Item ${i+1}`} />
                  <TextInput style={[styles.linkInput,{width:96}]} value={koboToInput(row.amountKobo)} onChangeText={v=>setInv({items:inv.items.map((r,j)=>j===i?{...r,amountKobo:parseMoneyToKobo(v)}:r)})} placeholder={`${currency}0`} keyboardType="numeric" placeholderTextColor={Colors.textTertiary} accessibilityLabel={`Amount ${i+1}`} />
                  <TouchableOpacity style={styles.iconBtn} onPress={()=>setInv({items:inv.items.filter((_,j)=>j!==i)})} accessibilityLabel={`Remove item ${i+1}`}><SvgIcon name="trash-outline" size={20} color={Colors.textSecondary} /></TouchableOpacity>
                </View>))}
              <TouchableOpacity style={styles.plainBtn} onPress={()=>setInv({items:[...inv.items,{description:'',amountKobo:0}]})} accessibilityRole="button" accessibilityLabel="Add item"><Text style={[styles.plainBtnText,{color:Colors.primary}]}>Add item</Text></TouchableOpacity>
              <TextInput style={styles.linkInput} value={koboToInput(inv.depositKobo)} onChangeText={v=>setInv({depositKobo:parseMoneyToKobo(v)})} placeholder={inv.kind==='receipt'?`Amount received ${currency}`:`Deposit paid ${currency}`} keyboardType="numeric" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Deposit paid" />
              <Text style={[styles.menuText,{marginTop:8}]}>Total {formatNaira(tot.totalKobo, currency)} · Balance {inv.kind==='receipt'?'remaining':'due'} {formatNaira(tot.balanceKobo, currency)}</Text>
            </>); })()}
            {noteType === 'price_list' && (() => { const pl = payload as PriceListPayload; const setPl=(patch:Partial<PriceListPayload>)=>updatePayload({...pl,...patch}); return (<>
              {pl.rows.map((row,i)=>(
                <View key={i} style={{flexDirection:'row',gap:8,alignItems:'center'}}>
                  <TextInput style={[styles.linkInput,{flex:1}]} value={row.description} onChangeText={v=>setPl({rows:pl.rows.map((r,j)=>j===i?{...r,description:v}:r)})} placeholder="Service" placeholderTextColor={Colors.textTertiary} accessibilityLabel={`Service ${i+1}`} />
                  <TextInput style={[styles.linkInput,{width:96}]} value={koboToInput(row.amountKobo)} onChangeText={v=>setPl({rows:pl.rows.map((r,j)=>j===i?{...r,amountKobo:parseMoneyToKobo(v)}:r)})} placeholder={`${currency}0`} keyboardType="numeric" placeholderTextColor={Colors.textTertiary} accessibilityLabel={`Price ${i+1}`} />
                  <TouchableOpacity style={styles.iconBtn} onPress={()=>setPl({rows:pl.rows.filter((_,j)=>j!==i)})} accessibilityLabel={`Remove service ${i+1}`}><SvgIcon name="trash-outline" size={20} color={Colors.textSecondary} /></TouchableOpacity>
                </View>))}
              <TouchableOpacity style={styles.plainBtn} onPress={()=>setPl({rows:[...pl.rows,{description:'',amountKobo:0}]})} accessibilityRole="button" accessibilityLabel="Add service"><Text style={[styles.plainBtnText,{color:Colors.primary}]}>Add service</Text></TouchableOpacity>
            </>); })()}
            {noteType === 'design_note' && (() => { const d = payload as DesignNotePayload; const setD=(patch:Partial<DesignNotePayload>)=>updatePayload({...d,...patch});
              const matched = customers.find(c=>c.id===d.customerId) || customers.find(c=>c.name.toLowerCase()===d.customerName.trim().toLowerCase());
              const check = designNoteJobCheck(d, matched);
              const openJob = async (jobId: string) => {
                await persist();
                navigation.navigate('MainTabs', { screen: 'JobsStack', params: { screen: 'JobDetail', params: { jobId } } });
              };
              return (<>
              <TextInput style={styles.linkInput} value={d.customerName} onChangeText={v=>setD({customerName:v})} placeholder="Customer name" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Customer name" />
              <View style={styles.presetGrid}>{customers.slice(0,8).map(c=>(
                <TouchableOpacity key={c.id} style={styles.presetChip} onPress={()=>setD({customerName:c.name,customerId:c.id,customerPhone:c.phone||d.customerPhone||''})} accessibilityRole="button" accessibilityLabel={`Customer ${c.name}`}><Text style={styles.presetText}>{c.name}</Text></TouchableOpacity>))}</View>
              <TextInput style={styles.linkInput} value={d.customerPhone || ''} onChangeText={v=>setD({customerPhone:v})} placeholder="Customer phone e.g. 0803 123 4567" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Customer phone number" keyboardType="phone-pad" autoComplete="tel" />
              <TextInput style={styles.linkInput} value={d.outfit} onChangeText={v=>setD({outfit:v})} placeholder="Outfit e.g. Senator" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Outfit" />
              <TextInput style={styles.linkInput} value={d.fabric} onChangeText={v=>setD({fabric:v})} placeholder="Fabric e.g. ankara" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Fabric" />
              <View style={{flexDirection:'row',gap:8}}>
                <TextInput style={[styles.linkInput,{flex:1}]} value={koboToInput(d.priceKobo || 0)} onChangeText={v=>setD({priceKobo:parseMoneyToKobo(v)})} placeholder={`Price ${currency}`} placeholderTextColor={Colors.textTertiary} accessibilityLabel="Price" keyboardType="numeric" />
                <TextInput style={[styles.linkInput,{flex:1}]} value={koboToInput(d.depositKobo || 0)} onChangeText={v=>setD({depositKobo:parseMoneyToKobo(v)})} placeholder={`Deposit ${currency}`} placeholderTextColor={Colors.textTertiary} accessibilityLabel="Deposit paid" keyboardType="numeric" />
              </View>
              <TextInput style={styles.linkInput} value={d.deliveryDate} onChangeText={v=>setD({deliveryDate:v})} placeholder="Delivery date e.g. 2027-01-20" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Delivery date" />
              <View style={styles.presetGrid}>{(['cut','sew','fit','finish'] as const).map(k=>(
                <TouchableOpacity key={k} style={[styles.presetChip,d.checklist[k]&&{backgroundColor:Colors.primary}]} onPress={()=>setD({checklist:{...d.checklist,[k]:!d.checklist[k]}})} accessibilityRole="button" accessibilityLabel={`${k} ${d.checklist[k]?'done':'to do'}`} accessibilityState={{selected:d.checklist[k]}}>
                  <Text style={[styles.presetText, d.checklist[k]&&{color:Colors.onPrimary}]}>{d.checklist[k]?'Done: ':'To do: '}{k}</Text></TouchableOpacity>))}</View>
              {!d.convertedJobId && !check.ok && (
                <Text style={[styles.menuText,{marginTop:8}]}>To turn this into a job, add: {check.missing.join(', ')}.</Text>
              )}
              <TouchableOpacity style={styles.primaryBtn} accessibilityRole="button" accessibilityLabel={d.convertedJobId?'Open job':'Turn into a job'}
                onPress={async()=>{
                  if(d.convertedJobId){ await openJob(d.convertedJobId); return; }
                  if(!check.ok){
                    Alert.alert('Not ready to be a job yet', `Add the ${check.missing.join(', ')} first — a job needs a reachable customer and a price.`);
                    return;
                  }
                  let customer = matched;
                  if(!customer) {
                    customer = await addCustomer({ name: d.customerName.trim(), phone: check.phone });
                  } else if (!customer.phone && check.phone) {
                    await updateCustomer({ ...customer, phone: check.phone });
                    customer = { ...customer, phone: check.phone };
                  }
                  const job = await addJob({
                    customerId: customer.id, customerName: customer.name, customerPhone: check.phone,
                    outfitType: d.outfit.trim(), fabric: d.fabric.trim() || undefined,
                    style: d.styleNotes.trim() || undefined,
                    deliveryDate: d.deliveryDate.trim() || new Date(Date.now()+7*86400000).toISOString().slice(0,10),
                    deliveryType: 'pickup', price: check.price, deposit: check.deposit,
                    balance: check.balance, status: 'Pending',
                    notes: d.styleNotes.trim() || undefined,
                  } as any);
                  updatePayload({...d, customerId: customer.id, customerPhone: check.phone, convertedJobId: job.id});
                  Alert.alert('Job created', `${d.outfit} for ${customer.name} is now in your jobs.`, [
                    { text: 'Stay here', style: 'cancel' },
                    { text: 'Open job', onPress: () => { void openJob(job.id); } },
                  ]);
                }}>
                <Text style={styles.primaryBtnText}>{d.convertedJobId?'Open job':'Turn into a job'}</Text>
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
          <View style={styles.toolbar}>
            {tool('Bold', editorState.bold, () => editorRef.current?.command('bold'),
              letter('B', editorState.bold, { fontWeight: '800' }))}
            {tool('Italic', editorState.italic, () => editorRef.current?.command('italic'),
              letter('I', editorState.italic, { fontStyle: 'italic', fontFamily: 'serif' }))}
            {tool('Bullet list', editorState.bullet,
              () => editorRef.current?.command('insertUnorderedList'),
              <SvgIcon name="list-outline" size={21} color={editorState.bullet ? Colors.primary : Colors.textPrimary} />)}
            {tool('Text colour', colourOpen, () => setColourOpen(true),
              letter('A', false, { color: Colors.primary, fontWeight: '700' }))}
            {tool('Add a link', false, () => setLinkOpen(true),
              <SvgIcon name="link-outline" size={21} color={Colors.textPrimary} />)}
            {tool('Undo', false, () => editorRef.current?.command('undo'),
              <SvgIcon name="arrow-undo-outline" size={21} color={Colors.textPrimary} />)}
            {tool('More formatting', formatOpen, () => setFormatOpen(true),
              <SvgIcon name="ellipsis-horizontal" size={21} color={Colors.textPrimary} />)}
          </View>
          <OptionsSheet
            visible={formatOpen}
            onClose={() => setFormatOpen(false)}
            title="More formatting"
            actions={[
              { label: 'Underline', icon: 'create-outline', selected: editorState.underline, onPress: () => editorRef.current?.command('underline') },
              ...FONT_SIZES.map((sz) => ({ label: `Text size ${sz.label}`, icon: 'document-text-outline', onPress: () => editorRef.current?.command('fontSizePx', sz.px) })),
              { label: 'Numbered list', icon: 'list-outline', selected: editorState.numbered, onPress: () => editorRef.current?.command('insertOrderedList') },
              { label: 'Align left', icon: 'align-left', onPress: () => editorRef.current?.command('justifyLeft') },
              { label: 'Align centre', icon: 'align-center', onPress: () => editorRef.current?.command('justifyCenter') },
              { label: 'Align right', icon: 'align-right', onPress: () => editorRef.current?.command('justifyRight') },
              { label: 'Redo', icon: 'arrow-redo-outline', onPress: () => editorRef.current?.command('redo') },
            ]}
          />
        </KeyboardAvoidingView>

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
      <ScreenHeader
        title="Scratch Pad"
        subtitle={scratchNotes.length ? `${activeNotes.length} open${doneNotes.length ? ` · ${doneNotes.length} done` : ''}` : 'Quick notes, invoices and price lists'}
        onBack={() => navigation.navigate('MainTabs')}
        backLabel="Back to home"
        menuTitle="Scratch Pad"
        menuActions={[
          { label: 'Blank note', hint: 'Jot anything, your way', icon: 'create-outline', onPress: () => openTemplate('note') },
          { label: 'Invoice', hint: 'Bill a customer, share as PDF', icon: 'receipt-outline', onPress: () => openTemplate('invoice') },
          { label: 'Price list', hint: 'Your services and prices, ready to send', icon: 'pricetag-outline', onPress: () => openTemplate('price_list') },
          { label: 'Design note', hint: 'Capture a design, turn it into a job', icon: 'cut-outline', onPress: () => openTemplate('design_note') },
          ...(doneNotes.length ? [{ label: showDone ? 'Hide done notes' : 'Show done notes', icon: 'checkmark-circle-outline', selected: showDone, onPress: () => setShowDone((v) => !v) }] : []),
          { label: 'Open menu', icon: 'list-outline', onPress: () => navigation.dispatch(DrawerActions.openDrawer()) },
        ]}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <TouchableOpacity
          style={styles.quickBtn}
          onPress={() => openEditor(null)}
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
            {query ? (
              <TouchableOpacity
                onPress={() => setQuery('')}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.lg }}
              >
                <Text style={{ color: Colors.primary, fontWeight: Typography.bold, fontSize: Typography.base }}>Clear search</Text>
              </TouchableOpacity>
            ) : null}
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

      <OptionsSheet
        visible={templateOpen}
        onClose={() => setTemplateOpen(false)}
        title="Start a quick scratch"
        actions={[
          { label: 'Blank note', hint: 'Jot anything, your way', icon: 'create-outline', onPress: () => openTemplate('note') },
          { label: 'Invoice', hint: 'Bill a customer, share as PDF', icon: 'receipt-outline', onPress: () => openTemplate('invoice') },
          { label: 'Price list', hint: 'Your services and prices, ready to send', icon: 'pricetag-outline', onPress: () => openTemplate('price_list') },
          { label: 'Design note', hint: 'Capture a design, turn it into a job', icon: 'cut-outline', onPress: () => openTemplate('design_note') },
        ]}
      />
      <OptionsSheet
        visible={!!cardMenuFor}
        onClose={() => setCardMenuFor(null)}
        title={cardMenuFor ? noteTitle(cardMenuFor.title, cardMenuFor.text) : undefined}
        actions={cardMenuFor ? [
          { label: 'Open note', icon: 'create-outline', onPress: () => openEditor(cardMenuFor) },
          { label: cardMenuFor.isDone ? 'Mark not done' : 'Mark done', icon: 'checkmark-circle-outline', onPress: () => toggleScratchNote(cardMenuFor.id) },
          { label: cardMenuFor.reminderAt ? 'Change reminder' : 'Set a reminder', icon: 'notifications-outline', onPress: () => { setReminderFor(cardMenuFor); setReminderOpen(true); } },
          { label: 'Delete note', icon: 'trash-outline', destructive: true, onPress: () => Alert.alert('Delete this note?', 'It will be removed from your Scratch Pad.', [{ text: 'Keep it', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => deleteScratchNote(cardMenuFor.id) }]) },
        ] : []}
      />

      {reminderSheet(applyCardReminder, !!reminderFor?.reminderAt)}
    </SafeAreaView>
  );
};

export default ScratchPadScreen;
