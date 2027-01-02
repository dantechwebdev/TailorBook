/**
 * TailorStudioScreen — AI Studio as a conversation.
 *
 * Reginald (2026-12-31): "wouldn't we let the user chat with our text
 * based ai… The refiner options are too much… for a busy tailor."
 * Concept approved ("Perfect"): quiet header, context chip, AI bubbles
 * left, tailor bubbles right, understanding bubble with one button,
 * input bar, and BELOW the text area a horizontal collage of selectable
 * option pills. Tapping an option sends it as the tailor's own chat
 * message. No brief form anywhere.
 *
 * Entry modes: through a job (fabric locked to the customer's cloth,
 * thread saved per job) or free tinkering from the drawer (add photos,
 * past-job starter in ⋯, save a liked design to a job afterwards).
 * Customer name and phone are never sent with the design.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, TextInput, Image,
  Alert, KeyboardAvoidingView, Platform,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import {
  Typography, Spacing, Radius, Opacity, ColorPalette, ShadowTokens, CardLayout, TouchTarget, ScreenLayout,
} from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useStore } from '../../context/store';
import { SparkleIcon, SvgIcon, OutfitIcon } from '../../components/common/Icons';
import { ScreenHeader, OptionsSheet, OptionAction } from '../../components/common/OptionsMenu';
import { BottomSheet } from '../../components/common/BottomSheet';
import { ShareDesignSheet, ShareDesignTarget } from '../../components/studio/ShareDesignSheet';
import { FadeSlideIn, PressableScale, TypingDots } from '../../components/common/motion';
import { showSuccessMoment } from '../../components/success/SuccessMoment';
import { Motion } from '../../constants/theme';
import * as db from '../../utils/database';
import { generateId } from '../../utils/helpers';
import { persistPhoto } from '../../utils/photoStorage';
import { StudioConcept, GeneratedImage, StudioChatMessageRecord, StudioChatThreadRecord } from '../../types';
import { generateDesign, fetchCredits, refineBrief, sendStudioFeedback, StudioError } from '../../services/studio/studioClient';
import {
  saveGeneratedImage, downscaleReference, readImageBase64, saveToGallery,
} from '../../services/studio/studioImages';
import { deriveFitLanguage } from '../../services/studio/fitLanguage';
import {
  buildBriefFromJob, serializeBrief, nextConceptStatuses,
} from '../../services/studio/studioLogic';
import {
  ChatStage, ChatOption, applyChatText, nextStage, optionsForStage,
  questionForStage, replayConversation, localSummary, threadKeyFor, ChatBriefState,
  shouldWarnOnLeave, savedChatTitle,
} from '../../services/studio/studioChat';
import type { StudioBrief } from '../../services/studio/studioTypes';
import { resolveApprovedDesign } from '../../services/studio/approvalLogic';

type ConceptStatus = 'draft' | 'sent' | 'approved' | 'changes_requested';
type Credits = Awaited<ReturnType<typeof fetchCredits>>;
type ReferenceRole = 'outfit' | 'fabric';
interface ReferencePhoto { role: ReferenceRole; uri: string }

const SAMPLE_DISCLAIMER =
  'AI design sample — fabric pattern and fit will differ in the sewn garment.';

function conceptStatus(concept: StudioConcept): ConceptStatus {
  return concept.status ?? 'draft';
}
function selectedImageOf(concept: StudioConcept): GeneratedImage | undefined {
  return concept.images.find((img) => img.id === concept.selectedImageId) ?? concept.images[0];
}
function timeLabel(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
function payloadOf(message: StudioChatMessageRecord): Record<string, any> {
  try { return message.payloadJson ? JSON.parse(message.payloadJson) : {}; } catch { return {}; }
}

/** Plain-language failure copy for an error bubble. */
function describeStudioError(error: unknown): string {
  const kind = error instanceof StudioError ? error.kind : 'unknown';
  switch (kind) {
    case 'daily_limit':
      return "Today's free samples are used up. More unlock tomorrow — your designs here are safe.";
    case 'offline':
    case 'not_configured':
    case 'unauthorized':
      return 'Studio needs internet for that. Check your data or Wi-Fi, then tap Try again.';
    case 'validation':
      return 'Something in that description needs a fix. Tell me the outfit and colour, then try again.';
    default:
      return 'Studio could not finish that. Nothing was lost — tap Try again in a moment.';
  }
}

const TailorStudioScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { colors, shadow } = useTheme();
  const styles = useMemo(() => createStyles(colors, shadow), [colors, shadow]);

  const jobId = route.params?.jobId as string | undefined;
  const customerIdParam = route.params?.customerId as string | undefined;
  const entryMode: 'job' | 'free' = jobId ? 'job' : 'free';
  const fabricLocked = entryMode === 'job';

  const { getJob, getCustomer, getMeasurementsByCustomer, settings, jobs } = useStore();
  const job = jobId ? getJob(jobId) : undefined;
  const customer = customerIdParam
    ? getCustomer(customerIdParam)
    : job ? getCustomer(job.customerId) : undefined;
  const customerId = customer?.id ?? customerIdParam;
  const measurements = useMemo(
    () => (customer ? getMeasurementsByCustomer(customer.id) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [customer?.id]
  );

  const [starterJobId, setStarterJobId] = useState<string | null>(null);
  const starterJob = starterJobId ? getJob(starterJobId) : undefined;
  const contextJob = job ?? starterJob;

  const baseBrief = useMemo<StudioBrief>(() => {
    if (contextJob) {
      const raw = buildBriefFromJob(
        contextJob,
        contextJob === job ? measurements : getMeasurementsByCustomer(contextJob.customerId)
      );
      return { ...raw, entryMode };
    }
    return { entryMode, fitLanguage: deriveFitLanguage(measurements, '') || undefined };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextJob?.id, entryMode]);

  // ── Thread state ─────────────────────────────────────────────────────────
  const [threadKey, setThreadKey] = useState<string>(() => threadKeyFor(jobId, customerId));
  const [messages, setMessages] = useState<StudioChatMessageRecord[]>([]);
  const [concepts, setConcepts] = useState<StudioConcept[]>([]);
  const [briefState, setBriefState] = useState<ChatBriefState>(() =>
    replayConversation(baseBrief, [], { fabricLocked })
  );
  const [stage, setStage] = useState<ChatStage>(() => nextStage(replayConversation(baseBrief, []), entryMode));
  const [references, setReferences] = useState<ReferencePhoto[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState<null | 'thinking' | 'generating'>(null);
  const [credits, setCredits] = useState<Credits | null>(null);
  const [checkingSamples, setCheckingSamples] = useState(true);
  const [selected, setSelected] = useState<{ conceptId: string; imageId: string } | null>(null);
  const [sampleSheetOpen, setSampleSheetOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<ShareDesignTarget | null>(null);
  // Uri of the design locked as this job's approved design, if any.
  const [approvedUri, setApprovedUri] = useState<string | null>(null);
  const [pastJobOpen, setPastJobOpen] = useState(false);
  const [saveJobOpen, setSaveJobOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [feedbackGiven, setFeedbackGiven] = useState<Record<string, 'approved' | 'rejected'>>({});
  const [lastTapped, setLastTapped] = useState<string | null>(null);
  const [pendingColourChange, setPendingColourChange] = useState(false);
  const [savedChat, setSavedChat] = useState(entryMode === 'job');
  const [savedChats, setSavedChats] = useState<StudioChatThreadRecord[]>([]);
  const [savedListOpen, setSavedListOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<StudioChatThreadRecord | null>(null);
  const [renameText, setRenameText] = useState('');
  const [leaveOpen, setLeaveOpen] = useState(false);
  const pendingLeaveRef = useRef<(() => void) | null>(null);
  const [savedThumbs, setSavedThumbs] = useState<Record<string, string>>({});
  const sessionConceptIdsRef = useRef<string[]>([]);
  const allowLeaveRef = useRef(false);
  const savedChatRef = useRef(entryMode === 'job');
  savedChatRef.current = savedChat;
  const scrollRef = useRef<ScrollViewInstance>(null);
  const inputRef = useRef<TextInputInstance>(null);
  const loadedThreadRef = useRef<string | null>(null);

  const scrollToEnd = useCallback(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, []);

  const appendMessage = useCallback(async (
    role: 'tailor' | 'ai',
    kind: StudioChatMessageRecord['kind'],
    text: string,
    extra: Partial<StudioChatMessageRecord> = {},
    keyOverride?: string
  ): Promise<StudioChatMessageRecord> => {
    const message: StudioChatMessageRecord = {
      id: generateId(),
      threadKey: keyOverride ?? threadKey,
      role, kind, text,
      createdAt: new Date().toISOString(),
      ...extra,
    };
    setMessages((prev) => [...prev, message]);
    // Job/customer chats persist by rule. Tinkering chats stay in memory
    // until the tailor explicitly saves the chat.
    if (entryMode === 'job' || customerId || savedChatRef.current) {
      db.addStudioChatMessage(message).catch(() => {});
    }
    scrollToEnd();
    return message;
  }, [threadKey, scrollToEnd, entryMode, customerId]);

  const greetingText = useCallback((): string => {
    if (job) {
      const outfit = (job.outfitType || 'outfit').toLowerCase();
      return `Tell me the design you want for this ${outfit}. Type it, add a fabric photo, or tap an option below.`;
    }
    if (starterJob) {
      return `Starting from that ${(starterJob.outfitType || 'outfit').toLowerCase()} — tell me what design you want this time.`;
    }
    return 'What are we designing today? Tap an outfit, type it, or add a photo. Save the chat from the options if you want to keep it.';
  }, [job, starterJob]);

  const loadThread = useCallback(async (key: string) => {
    const [history, conceptHistory] = await Promise.all([
      db.getStudioChatMessages(key).catch(() => [] as StudioChatMessageRecord[]),
      (jobId
        ? db.getStudioConceptsByJob(jobId)
        : customerId
          ? db.getStudioConceptsByCustomer(customerId)
          : db.getAllStudioConcepts(50)
      ).catch(() => [] as StudioConcept[]),
    ]);
    setConcepts(conceptHistory);
    const tailorTexts = history.filter((m) => m.role === 'tailor' && m.kind === 'text').map((m) => m.text);
    const replayed = replayConversation(baseBrief, tailorTexts, {
      fabricLocked,
      job: contextJob ? { customerName: contextJob.customerName, customerPhone: contextJob.customerPhone } : undefined,
    });
    setBriefState(replayed);
    setReferences(
      history
        .filter((m) => m.kind === 'photo' && m.imageUri)
        .map((m) => ({ role: (payloadOf(m).photoRole === 'outfit' ? 'outfit' : 'fabric') as ReferenceRole, uri: m.imageUri! }))
    );
    const lastSamples = [...history].reverse().find((m) => m.kind === 'samples');
    const lastUnderstanding = [...history].reverse().find((m) => m.kind === 'understanding');
    if (lastSamples && (!lastUnderstanding || lastSamples.createdAt >= lastUnderstanding.createdAt)) {
      setStage('samples');
      const concept = conceptHistory.find((c) => c.id === lastSamples.conceptId);
      const image = concept ? selectedImageOf(concept) : undefined;
      if (concept && image) setSelected({ conceptId: concept.id, imageId: image.id });
    } else if (lastUnderstanding && history[history.length - 1]?.id === lastUnderstanding.id) {
      setStage('understanding');
    } else {
      setStage(nextStage(replayed, entryMode));
    }
    if (history.length === 0) {
      const greeting: StudioChatMessageRecord = {
        id: generateId(), threadKey: key, role: 'ai', kind: 'text',
        text: greetingText(), createdAt: new Date().toISOString(),
      };
      setMessages([greeting]);
      db.addStudioChatMessage(greeting).catch(() => {});
    } else {
      setMessages(history);
    }
    scrollToEnd();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, customerId, entryMode, fabricLocked, greetingText]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (entryMode === 'free' && !customerId) {
        // Drawer tinkering always opens a NEW chat. Saved chats resume
        // only from the saved list, never automatically.
        const key = `free:${generateId()}`;
        if (cancelled) return;
        setThreadKey(key);
        setSavedChat(false);
        loadedThreadRef.current = key;
        const greeting: StudioChatMessageRecord = {
          id: generateId(), threadKey: key, role: 'ai', kind: 'text',
          text: greetingText(), createdAt: new Date().toISOString(),
        };
        setMessages([greeting]);
        db.getAllStudioConcepts(50).then(setConcepts).catch(() => {});
        return;
      }
      const key = threadKeyFor(jobId, customerId);
      if (cancelled) return;
      setThreadKey(key);
      setSavedChat(true);
      loadedThreadRef.current = key;
      loadThread(key);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, customerId]);

  const refreshCredits = useCallback(async () => {
    try {
      setCredits(await fetchCredits());
    } catch {
      setCredits(null);
    } finally {
      setCheckingSamples(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { refreshCredits(); }, [refreshCredits]));

  const samplesLeftLabel = checkingSamples && !credits
    ? 'Opening Studio…'
    : credits
      ? credits.remainingToday === 1
        ? '1 sample left today'
        : `${Math.max(0, credits.remainingToday)} samples left today`
      : 'Studio needs internet';
  const knownZeroCredits = !!credits && credits.remainingToday <= 0;

  const contextChip = job
    ? [job.outfitType, `${job.customerName.split(/\s+/)[0]}'s job`]
        .filter(Boolean).join(' · ')
    : starterJob
      ? [starterJob.outfitType, starterJob.fabric || null, 'past job starter']
          .filter(Boolean).join(' · ')
      : 'Free design — any outfit';

  const activeConcept = selected
    ? concepts.find((c) => c.id === selected.conceptId) ?? null
    : concepts[0] ?? null;
  const selectedImage = activeConcept
    ? activeConcept.images.find((img) => img.id === selected?.imageId) ?? selectedImageOf(activeConcept)
    : undefined;

  const patchConcept = useCallback(async (concept: StudioConcept, patch: Partial<StudioConcept>) => {
    await db.updateStudioConcept(concept.id, patch);
    setConcepts((prev) => prev.map((c) => (c.id === concept.id ? { ...c, ...patch } : c)));
  }, []);

  // ── Generation (fresh samples or a new version of the selected one) ──────
  const runGeneration = useCallback(async (options: {
    parentConcept?: StudioConcept;
    editInstruction?: string;
    briefOverride?: StudioBrief;
  }): Promise<boolean> => {
    const brief = options.briefOverride ?? briefState.brief;
    if (!brief.outfitType) {
      await appendMessage('ai', 'text', 'Tell me the outfit first — agbada, senator, gown, suit…');
      setStage('outfit');
      return false;
    }
    setBusy('generating');
    try {
      const referenceImages = [];
      for (const reference of references) {
        const downscaled = await downscaleReference(reference.uri);
        referenceImages.push({ base64: downscaled.base64, mimeType: downscaled.mimeType, role: reference.role });
      }
      let parentImage: { base64: string; mimeType: string } | undefined;
      if (options.parentConcept) {
        const parent = selectedImageOf(options.parentConcept);
        if (parent) parentImage = await readImageBase64(parent.uri);
      }
      const result = await generateDesign({
        brief,
        referenceImages: referenceImages.length ? referenceImages : undefined,
        parentImage,
        editInstruction: options.editInstruction,
        count: 4,
        aspectRatio: '3:4',
      });
      const prompt = result.prompt || brief.notes || brief.outfitType;
      const savedImages: GeneratedImage[] = [];
      for (const image of result.images) {
        try {
          const uri = await saveGeneratedImage(image.base64, image.mimeType);
          savedImages.push({ id: generateId(), uri, prompt, provider: 'tailor-studio', createdAt: new Date().toISOString() });
        } catch { /* partial result handled below */ }
      }
      if (!savedImages.length) throw new Error('save-failed');
      const concept: StudioConcept = {
        id: generateId(),
        jobId, customerId,
        parentConceptId: options.parentConcept?.id,
        prompt,
        images: savedImages,
        outfitType: brief.outfitType,
        colorNotes: brief.colour,
        fabricNotes: brief.fabric,
        styleMode: brief.styleMode,
        colour: brief.colours?.main ?? brief.colour,
        occasion: brief.occasion,
        briefJson: serializeBrief(brief),
        status: 'draft',
        favourite: false,
        selectedImageId: savedImages[0].id,
        createdAt: new Date().toISOString(),
      };
      await db.createStudioConcept(concept);
      sessionConceptIdsRef.current = [...sessionConceptIdsRef.current, concept.id];
      setConcepts((prev) => [concept, ...prev]);
      setSelected({ conceptId: concept.id, imageId: savedImages[0].id });
      if (result.credits && typeof result.credits.remainingToday === 'number') {
        setCredits(result.credits);
      } else {
        refreshCredits();
      }
      await appendMessage(
        'ai', 'samples',
        options.parentConcept ? 'Here is the new version. Tap one you like.' : 'Here are 4 samples. Tap one you like.',
        { conceptId: concept.id }
      );
      setStage('samples');
      return true;
    } catch (error) {
      await appendMessage('ai', 'error', describeStudioError(error), {
        payloadJson: JSON.stringify({
          retry: options.parentConcept ? 'iterate' : 'generate',
          editInstruction: options.editInstruction ?? null,
          parentConceptId: options.parentConcept?.id ?? null,
        }),
      });
      refreshCredits();
      return false;
    } finally {
      setBusy(null);
    }
  }, [briefState.brief, references, jobId, customerId, appendMessage, refreshCredits]);

  /** Ask the refiner for the plain summary and show the understanding bubble. */
  const showUnderstanding = useCallback(async (state: ChatBriefState) => {
    setBusy('thinking');
    let summary = localSummary(state.brief);
    try {
      const refined = await refineBrief(state.brief);
      if (refined.plainSummary) summary = refined.plainSummary;
    } catch {
      // Local summary keeps the conversation moving offline.
    } finally {
      setBusy(null);
    }
    await appendMessage('ai', 'understanding', summary, {
      payloadJson: JSON.stringify({ summary }),
    });
    setStage('understanding');
  }, [appendMessage]);

  /** One tailor message in — typed or tapped, it lands as chat text. */
  const sendTailorText = useCallback(async (rawText: string) => {
    const text = rawText.trim();
    if (!text || busy) return;
    setInput('');
    await appendMessage('tailor', 'text', text);
    const next = applyChatText(briefState, text, {
      fabricLocked,
      job: contextJob ? { customerName: contextJob.customerName, customerPhone: contextJob.customerPhone } : undefined,
    });
    setBriefState(next);

    // After samples, replies are fine-tune instructions on the chosen sample.
    if (stage === 'samples' && activeConcept) {
      if (/^change colour$/i.test(text)) {
        setPendingColourChange(true);
        setStage('colour');
        await appendMessage('ai', 'text', 'Which colour should it become?');
        return;
      }
      await appendMessage('ai', 'text', `Got it — ${text.charAt(0).toLowerCase()}${text.slice(1)}. Making a new version…`);
      await runGeneration({ parentConcept: activeConcept, editInstruction: text, briefOverride: next.brief });
      return;
    }
    if (pendingColourChange && activeConcept) {
      setPendingColourChange(false);
      await appendMessage('ai', 'text', `Changing it to ${text.toLowerCase()}…`);
      await runGeneration({
        parentConcept: activeConcept,
        editInstruction: `Change the main colour of the outfit to ${text}. Keep everything else exactly the same.`,
        briefOverride: next.brief,
      });
      return;
    }

    const upcoming = nextStage(next, entryMode);
    if (upcoming === 'understanding') {
      await showUnderstanding(next);
    } else {
      setStage(upcoming);
      setBusy('thinking');
      setTimeout(async () => {
        setBusy(null);
        await appendMessage('ai', 'text', questionForStage(upcoming, next.brief.outfitType));
      }, 350);
    }
  }, [busy, briefState, fabricLocked, contextJob, stage, activeConcept, pendingColourChange,
      appendMessage, runGeneration, showUnderstanding, entryMode]);

  const handleOptionTap = useCallback(async (option: ChatOption) => {
    if (busy) return;
    setLastTapped(option.id);
    setTimeout(() => setLastTapped(null), 600);
    if (option.action === 'add-fabric-photo' || option.action === 'add-style-photo') {
      handlePickPhoto(option.action === 'add-fabric-photo' ? 'fabric' : 'outfit');
      return;
    }
    // While typing, an option joins the draft instead of replacing it —
    // keyboard stays up, tailor keeps composing, sends when ready.
    if (input.trim()) {
      const addition = option.sendText ?? option.label;
      setInput((current) => `${current.trimEnd()} ${addition}`.trimStart());
      inputRef.current?.focus();
      return;
    }
    await sendTailorText(option.sendText ?? option.label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, sendTailorText, input]);

  const handlePickPhoto = useCallback(async (role: ReferenceRole) => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Photo access needed', 'Allow photo access so Studio can use your fabric or style photo.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const uri = await persistPhoto(result.assets[0].uri);
      setReferences((current) => [...current.filter((r) => r.role !== role), { role, uri }]);
      await appendMessage(
        'tailor', 'photo',
        role === 'fabric' ? 'Here is the fabric.' : 'Here is the style I mean.',
        { imageUri: uri, payloadJson: JSON.stringify({ photoRole: role }) }
      );
      if (stage === 'samples') {
        await appendMessage('ai', 'text', 'Got the photo. Tell me what to change, or tap an option below.');
      } else if (stage === 'understanding') {
        await appendMessage('ai', 'text', 'Got the photo — I will use it for the samples. Ready when you are.');
      } else {
        const upcoming = nextStage(briefState, entryMode);
        if (upcoming === 'understanding') {
          await showUnderstanding(briefState);
        } else {
          await appendMessage('ai', 'text', `Got the photo. ${questionForStage(upcoming, briefState.brief.outfitType)}`);
        }
      }
    } catch {
      Alert.alert('Could not add photo', 'Please try again.');
    }
  }, [appendMessage, stage, briefState, entryMode, showUnderstanding]);

  const handleMakeSamples = useCallback(async () => {
    if (busy) return;
    await appendMessage('tailor', 'text', 'Make 4 samples');
    await runGeneration({});
  }, [busy, appendMessage, runGeneration]);

  const handleChangeSomething = useCallback(async () => {
    await appendMessage('ai', 'text', 'No problem — tell me what to change, in your own words.');
    inputRef.current?.focus();
  }, [appendMessage]);

  const handleRetry = useCallback(async (message: StudioChatMessageRecord) => {
    const payload = payloadOf(message);
    if (payload.retry === 'iterate' && payload.parentConceptId) {
      const parent = concepts.find((c) => c.id === payload.parentConceptId) ?? activeConcept;
      if (parent) {
        await runGeneration({ parentConcept: parent, editInstruction: payload.editInstruction ?? undefined });
        return;
      }
    }
    await runGeneration({});
  }, [concepts, activeConcept, runGeneration]);

  useFocusEffect(
    useCallback(() => {
      if (!jobId) return;
      let live = true;
      db.getJobImages(jobId)
        .then((images) => {
          if (live) setApprovedUri(resolveApprovedDesign(images)?.uri ?? null);
        })
        .catch(() => {});
      return () => { live = false; };
    }, [jobId])
  );

  /** Save the selected sample on a job and lock it as approved there. */
  const lockDesignToJob = useCallback(async (targetJobId: string) => {
    if (!activeConcept || !selectedImage) return;
    const existing = await db.getJobImages(targetJobId);
    let row = existing.find(
      (img) => img.uri === selectedImage.uri &&
        (img.category === 'approved_design' || img.category === 'ai_concept')
    );
    if (!row) {
      row = {
        id: generateId(), jobId: targetJobId, category: 'ai_concept',
        uri: selectedImage.uri, caption: 'AI design sample',
        sourceConceptId: activeConcept.id, createdAt: new Date().toISOString(),
      };
      await db.addJobImage(row);
    }
    await db.setApprovedJobImage(targetJobId, row.id);
    if (targetJobId === jobId) setApprovedUri(selectedImage.uri);
  }, [activeConcept, selectedImage, jobId]);

  // ── Sample actions (options sheet) ───────────────────────────────────────
  const doApprove = useCallback(async () => {
    if (!activeConcept || !selectedImage || !jobId || actionBusy) return;
    setActionBusy('approve');
    try {
      await patchConcept(activeConcept, { status: 'approved', selectedImageId: selectedImage.id });
      sendStudioFeedback('approved');
      await lockDesignToJob(jobId);
      await appendMessage('ai', 'text', 'Approved and locked to this job. This is the chosen design — share it with the customer when ready.');
      showSuccessMoment({
        kind: 'design_approved',
        seed: activeConcept.id,
        context: {
          customerName: customer?.name ?? job?.customerName,
          garment: activeConcept.outfitType ?? briefState.brief.outfitType,
        },
        actions: [
          {
            label: 'Share picture',
            icon: 'logo-whatsapp',
            primary: true,
            onPress: () => setShareTarget({
              uri: selectedImage.uri,
              customerName: customer?.name ?? job?.customerName,
              outfitType: activeConcept.outfitType ?? briefState.brief.outfitType,
              shopName: settings?.shopName || undefined,
              kind: 'design',
            }),
          },
          {
            label: 'View job',
            icon: 'briefcase-outline',
            onPress: () => navigation.navigate('JobDetail', { jobId }),
          },
          {
            label: 'Keep designing',
            icon: 'sparkles-outline',
            onPress: () => {},
          },
        ],
      });
    } catch {
      Alert.alert('Could not approve', 'Something went wrong saving the approval. Please try again.');
    } finally {
      setActionBusy(null);
    }
  }, [activeConcept, selectedImage, actionBusy, patchConcept, jobId, appendMessage, briefState, customer, job, navigation, settings?.shopName, lockDesignToJob]);

  const handleApprove = useCallback(async () => {
    if (!activeConcept || !selectedImage || actionBusy) return;
    if (!jobId) {
      // Approving locks a design to a job — pick which job first.
      setSaveJobOpen(true);
      return;
    }
    if (approvedUri === selectedImage.uri) return;
    const existing = await db.getJobImages(jobId).catch(() => []);
    const previous = resolveApprovedDesign(existing);
    if (previous && previous.uri !== selectedImage.uri) {
      Alert.alert(
        'Replace approved design?',
        'This job already has an approved design. Lock this one as the chosen design instead?',
        [
          { text: 'Keep approved', style: 'cancel' },
          { text: 'Replace', onPress: () => { doApprove(); } },
        ]
      );
      return;
    }
    await doApprove();
  }, [activeConcept, selectedImage, actionBusy, jobId, approvedUri, doApprove]);

  const handleRemoveApproval = useCallback(async () => {
    if (!activeConcept || !selectedImage || !jobId || actionBusy) return;
    setActionBusy('unapprove');
    try {
      const existing = await db.getJobImages(jobId);
      const row = existing.find((img) => img.uri === selectedImage.uri && img.isApproved)
        ?? resolveApprovedDesign(existing);
      if (row) await db.clearApprovedJobImage(jobId, row.id);
      setApprovedUri(null);
      await patchConcept(activeConcept, { status: 'draft' });
      await appendMessage('ai', 'text', 'Approval removed. This job has no chosen design now.');
    } catch {
      Alert.alert('Could not remove approval', 'Please try again.');
    } finally {
      setActionBusy(null);
    }
  }, [activeConcept, selectedImage, jobId, actionBusy, patchConcept, appendMessage]);

  const handleShare = useCallback(() => {
    if (!activeConcept || !selectedImage) return;
    setShareTarget({
      uri: selectedImage.uri,
      customerName: customer?.name ?? job?.customerName,
      outfitType: activeConcept.outfitType ?? briefState.brief.outfitType,
      shopName: settings?.shopName || undefined,
      kind: 'design',
    });
  }, [activeConcept, selectedImage, customer?.name, job?.customerName,
      briefState.brief.outfitType, settings?.shopName]);

  const handleShared = useCallback(() => {
    if (!activeConcept || conceptStatus(activeConcept) === 'approved') return;
    Alert.alert('Picture shared', 'Mark this design as Sent?', [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Mark sent', onPress: () => { patchConcept(activeConcept, { status: 'sent' }).catch(() => {}); } },
    ]);
  }, [activeConcept, patchConcept]);

  const handleDownload = useCallback(async () => {
    if (!selectedImage || actionBusy) return;
    setActionBusy('download');
    try {
      await saveToGallery(selectedImage.uri);
      Alert.alert('Saved', 'The sample was saved to your phone gallery.');
    } catch (error) {
      Alert.alert('Could not save to gallery', error instanceof Error ? error.message : 'Allow photo access and try again.');
    } finally {
      setActionBusy(null);
    }
  }, [selectedImage, actionBusy]);

  const handleFeedback = useCallback(async (outcome: 'approved' | 'rejected') => {
    if (!activeConcept) return;
    setFeedbackGiven((prev) => ({ ...prev, [activeConcept.id]: outcome }));
    sendStudioFeedback(outcome);
    await appendMessage('ai', 'text', outcome === 'approved'
      ? 'Noted — more like this one next time.'
      : 'Noted — I will steer away from this direction.');
  }, [activeConcept, appendMessage]);

  const handleReport = useCallback(async () => {
    sendStudioFeedback('rejected');
    await appendMessage('ai', 'text', 'Thank you — that sample has been reported and will not guide future designs.');
  }, [appendMessage]);

  const handleSetStatus = useCallback(async (status: ConceptStatus) => {
    if (!activeConcept || actionBusy) return;
    setActionBusy(`status:${status}`);
    try {
      await patchConcept(activeConcept, { status });
    } catch {
      Alert.alert('Could not save', 'The change could not be saved on this phone.');
    } finally {
      setActionBusy(null);
    }
  }, [activeConcept, actionBusy, patchConcept]);

  const saveConceptToJob = useCallback(async (
    targetJob: (typeof jobs)[number],
    confirmed = false
  ) => {
    if (!activeConcept || !selectedImage) return;
    try {
      if (!confirmed) {
        const existing = await db.getJobImages(targetJob.id).catch(() => []);
        const previous = resolveApprovedDesign(existing);
        if (previous && previous.uri !== selectedImage.uri) {
          setSaveJobOpen(false);
          Alert.alert(
            'Replace approved design?',
            `${targetJob.customerName.split(/\s+/)[0]}'s job already has an approved design. Lock this one instead?`,
            [
              { text: 'Keep approved', style: 'cancel', onPress: () => setSaveJobOpen(true) },
              { text: 'Replace', onPress: () => { saveConceptToJob(targetJob, true); } },
            ]
          );
          return;
        }
      }
      await patchConcept(activeConcept, {
        jobId: targetJob.id, customerId: targetJob.customerId,
        status: 'approved', selectedImageId: selectedImage.id,
      });
      await lockDesignToJob(targetJob.id);
      setSaveJobOpen(false);
      await appendMessage('ai', 'text', `Approved and locked to ${targetJob.customerName.split(/\s+/)[0]}'s ${targetJob.outfitType.toLowerCase()} job.`);
      // Saved to the job — offer the share right away, picture attached.
      setTimeout(() => setShareTarget({
        uri: selectedImage.uri,
        customerName: targetJob.customerName,
        outfitType: targetJob.outfitType,
        shopName: settings?.shopName || undefined,
        kind: 'design',
      }), 280);
    } catch {
      Alert.alert('Could not save', 'Something went wrong saving this design to the job. Please try again.');
    }
  }, [activeConcept, selectedImage, patchConcept, appendMessage, settings?.shopName, lockDesignToJob]);

  const startNewChat = useCallback(async (starter?: (typeof jobs)[number]) => {
    const key = `free:${generateId()}`;
    setStarterJobId(starter?.id ?? null);
    setSavedChat(false);
    savedChatRef.current = false;
    sessionConceptIdsRef.current = [];
    setThreadKey(key);
    loadedThreadRef.current = key;
    setMessages([]);
    setSelected(null);
    setReferences([]);
    setPendingColourChange(false);
    const base: StudioBrief = starter
      ? { ...buildBriefFromJob(starter, getMeasurementsByCustomer(starter.customerId)), entryMode: 'free' }
      : { entryMode: 'free' };
    const fresh = replayConversation(base, []);
    setBriefState(fresh);
    setStage(nextStage(fresh, 'free'));
    const greeting: StudioChatMessageRecord = {
      id: generateId(), threadKey: key, role: 'ai', kind: 'text',
      text: starter
        ? `Starting from that ${(starter.outfitType || 'outfit').toLowerCase()} — tell me what design you want this time.`
        : 'What are we designing today? Tap an outfit, type it, or add a photo. Save the chat from the options if you want to keep it.',
      createdAt: new Date().toISOString(),
    };
    setMessages([greeting]);
    // Unsaved tinkering stays in memory until Save chat.
  }, [getMeasurementsByCustomer]);

  const clearThread = useCallback(async () => {
    await db.clearStudioChatThread(threadKey).catch(() => {});
    setSelected(null);
    setReferences([]);
    setPendingColourChange(false);
    const fresh = replayConversation(baseBrief, [], { fabricLocked });
    setBriefState(fresh);
    setStage(nextStage(fresh, entryMode));
    const greeting: StudioChatMessageRecord = {
      id: generateId(), threadKey, role: 'ai', kind: 'text',
      text: greetingText(), createdAt: new Date().toISOString(),
    };
    setMessages([greeting]);
    if (entryMode === 'job' || savedChatRef.current) db.addStudioChatMessage(greeting).catch(() => {});
  }, [threadKey, baseBrief, fabricLocked, entryMode, greetingText]);


  // ── Session rules: job chats persist; tinkering saved only on request ────
  const tailorMessageCount = messages.filter((m) => m.role === 'tailor').length;
  const sampleCount = messages.filter((m) => m.kind === 'samples').length;
  const warnOnLeave = shouldWarnOnLeave({
    entryMode, saved: savedChat, tailorMessageCount, sampleCount,
  });
  const warnRef = useRef(false);
  warnRef.current = warnOnLeave;

  const saveChat = useCallback(async () => {
    const now = new Date().toISOString();
    for (const message of messages) {
      await db.addStudioChatMessage(message).catch(() => {});
    }
    const existing = await db.getStudioChatThread(threadKey).catch(() => null);
    await db.upsertStudioChatThread({
      threadKey,
      title: existing?.title ?? savedChatTitle(messages),
      saved: true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }).catch(() => {});
    setSavedChat(true);
    savedChatRef.current = true;
    await appendMessage('ai', 'text', 'Chat saved. Find it any time in Saved chats.');
  }, [messages, threadKey, appendMessage]);

  const discardUnsaved = useCallback(async () => {
    // Unsaved tinkering is lost, including its samples — except designs
    // already saved into a job, which belong to that job now.
    for (const conceptId of sessionConceptIdsRef.current) {
      const concept = concepts.find((c) => c.id === conceptId);
      if (concept && !concept.jobId) {
        await db.deleteStudioConcept(conceptId).catch(() => {});
      }
    }
    sessionConceptIdsRef.current = [];
  }, [concepts]);

  const confirmLeave = useCallback((action: () => void) => {
    if (!warnRef.current) { action(); return; }
    pendingLeaveRef.current = action;
    setLeaveOpen(true);
  }, []);

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e: any) => {
      if (allowLeaveRef.current || !warnRef.current) return;
      e.preventDefault();
      confirmLeave(() => navigation.dispatch(e.data.action));
    });
    return unsubscribe;
  }, [navigation, confirmLeave]);

  const openSavedChats = useCallback(async () => {
    const list = await db.listSavedStudioChats().catch(() => [] as StudioChatThreadRecord[]);
    setSavedChats(list);
    const thumbs: Record<string, string> = {};
    for (const thread of list) {
      const history = await db.getStudioChatMessages(thread.threadKey).catch(() => []);
      const samples = [...history].reverse().find((m) => m.kind === 'samples' && m.conceptId);
      const concept = concepts.find((c) => c.id === samples?.conceptId)
        ?? (samples?.conceptId ? await db.getStudioConceptById(samples.conceptId).catch(() => null) : null);
      const image = concept ? selectedImageOf(concept) : undefined;
      if (image) thumbs[thread.threadKey] = image.uri;
    }
    setSavedThumbs(thumbs);
    setSavedListOpen(true);
  }, [concepts]);

  const resumeSavedChat = useCallback((thread: StudioChatThreadRecord) => {
    const open = async () => {
      setSavedListOpen(false);
      setStarterJobId(null);
      setThreadKey(thread.threadKey);
      setSavedChat(true);
      savedChatRef.current = true;
      sessionConceptIdsRef.current = [];
      loadedThreadRef.current = thread.threadKey;
      await loadThread(thread.threadKey);
    };
    if (thread.threadKey === threadKey) { setSavedListOpen(false); return; }
    confirmLeave(open);
  }, [threadKey, confirmLeave, loadThread]);

  const deleteSavedChat = useCallback((thread: StudioChatThreadRecord) => {
    Alert.alert('Delete saved chat?', `"${thread.title}" will be removed from Saved chats.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete chat', style: 'destructive',
        onPress: async () => {
          await db.deleteStudioChatThread(thread.threadKey).catch(() => {});
          setSavedChats((prev) => prev.filter((t) => t.threadKey !== thread.threadKey));
          if (thread.threadKey === threadKey) setSavedChat(false);
        },
      },
    ]);
  }, [threadKey]);

  const renameSavedChat = useCallback(async () => {
    if (!renameTarget || !renameText.trim()) return;
    const updated = { ...renameTarget, title: renameText.trim(), updatedAt: new Date().toISOString() };
    await db.upsertStudioChatThread(updated).catch(() => {});
    setSavedChats((prev) => prev.map((t) => (t.threadKey === updated.threadKey ? updated : t)));
    setRenameTarget(null);
  }, [renameTarget, renameText]);

  const menuActions: OptionAction[] = [
    ...(entryMode === 'free'
      ? [
          ...(savedChat
            ? [{ label: 'Chat saved', icon: 'checkmark-circle-outline', selected: true, onPress: () => {} }]
            : [{ label: 'Save chat', hint: 'Keep this conversation and its samples', icon: 'folder-outline', onPress: saveChat }]),
          { label: 'Saved chats', icon: 'chat-outline', onPress: openSavedChats },
          { label: 'Use a past job as starting point', icon: 'briefcase-outline', onPress: () => confirmLeave(() => setPastJobOpen(true)) },
          { label: 'Start a new design chat', icon: 'add-circle-outline', onPress: () => confirmLeave(() => startNewChat()) },
        ]
      : []),
    ...(entryMode === 'free' && activeConcept && selectedImage
      ? [{ label: 'Save this design to a job', icon: 'folder-outline', onPress: () => setSaveJobOpen(true) }]
      : []),
    { label: 'Add fabric photo', icon: 'camera', onPress: () => handlePickPhoto('fabric') },
    { label: 'Add style photo', icon: 'image-outline', onPress: () => handlePickPhoto('outfit') },
    { label: 'Start this chat again', icon: 'refresh-outline', destructive: true, onPress: clearThread },
  ];

  const selectedIsApproved = !!selectedImage && approvedUri === selectedImage.uri;
  const sampleActions: OptionAction[] = activeConcept && selectedImage ? [
    {
      label: selectedIsApproved ? 'Approved design' : 'Approve design',
      hint: selectedIsApproved
        ? 'Locked as this job\'s chosen design'
        : jobId
          ? 'Lock as this job\'s chosen design'
          : 'Pick a job to lock it to',
      icon: 'checkmark-circle-outline',
      selected: selectedIsApproved,
      onPress: handleApprove,
    },
    ...(selectedIsApproved
      ? [{
          label: 'Remove approval',
          hint: 'This job will have no chosen design',
          icon: 'close-circle',
          onPress: handleRemoveApproval,
        }]
      : []),
    {
      label: 'Fine-tune this one',
      hint: 'Tell Studio what to change',
      icon: 'create-outline',
      onPress: async () => {
        await appendMessage('ai', 'text', 'Tell me what to change on this one — sleeves, colour, embroidery…');
        inputRef.current?.focus();
      },
    },
    { label: 'Share picture', hint: 'Pick WhatsApp — picture attached', icon: 'logo-whatsapp', onPress: handleShare },
    { label: 'Download sample', icon: 'download-outline', onPress: handleDownload },
    ...(entryMode === 'free'
      ? [{ label: 'Save to a job', icon: 'folder-outline', onPress: () => setSaveJobOpen(true) }]
      : []),
    {
      label: 'This works',
      icon: 'thumbs-up-outline',
      selected: feedbackGiven[activeConcept.id] === 'approved',
      onPress: () => handleFeedback('approved'),
    },
    {
      label: 'Not right',
      icon: 'thumbs-down-outline',
      selected: feedbackGiven[activeConcept.id] === 'rejected',
      onPress: () => handleFeedback('rejected'),
    },
    ...(activeConcept.images.some((img) => img.uri === approvedUri) ? [] : nextConceptStatuses(conceptStatus(activeConcept))
      .filter((s) => s !== 'approved'))
      .map((s) => ({
        label: s === 'sent' ? 'Mark as Sent' : s === 'changes_requested' ? 'Mark Changes requested' : 'Back to Draft',
        icon: 'time-outline',
        onPress: () => handleSetStatus(s),
      })),
    { label: 'Report this sample', icon: 'warning-outline', destructive: true, onPress: handleReport },
  ] : [];

  const collageOptions = optionsForStage(stage, entryMode);

  // ── Rendering ────────────────────────────────────────────────────────────
  const renderSamplesBubble = (message: StudioChatMessageRecord) => {
    const concept = concepts.find((c) => c.id === message.conceptId);
    return (
      <View style={styles.samplesCard}>
        <Text style={styles.bubbleText}>{message.text}</Text>
        {concept ? (
          <>
            <View style={styles.sampleGrid}>
              {concept.images.map((image, imageIndex) => {
                const isSelected = selected?.conceptId === concept.id && selected?.imageId === image.id;
                const fresh = Date.now() - Date.parse(message.createdAt) < 4000;
                return (
                  <FadeSlideIn key={image.id} index={imageIndex} distance={10} animate={fresh} style={{ flexBasis: '48%', flexGrow: 1 }}>
                  <TouchableOpacity
                    style={[styles.sampleTile, isSelected && styles.sampleTileSelected]}
                    activeOpacity={Opacity.pressed}
                    accessibilityRole="button"
                    accessibilityLabel={approvedUri === image.uri ? 'Approved design. Tap for options.' : 'Design sample. Tap for options.'}
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => {
                      setSelected({ conceptId: concept.id, imageId: image.id });
                      patchConcept(concept, { selectedImageId: image.id }).catch(() => {});
                      setSampleSheetOpen(true);
                    }}
                    onLongPress={() => {
                      setSelected({ conceptId: concept.id, imageId: image.id });
                      setSampleSheetOpen(true);
                    }}
                  >
                    <Image source={{ uri: image.uri }} style={styles.sampleImage} resizeMode="cover" />
                    <View style={[styles.sampleLabel, approvedUri === image.uri && styles.sampleLabelApproved]}>
                      <Text style={styles.sampleLabelText}>
                        {approvedUri === image.uri ? 'Approved design' : 'AI design sample'}
                      </Text>
                    </View>
                    {isSelected ? (
                      <View style={styles.sampleTick}>
                        <SvgIcon name="checkmark" size={14} color={colors.onPrimary} />
                      </View>
                    ) : null}
                  </TouchableOpacity>
                  </FadeSlideIn>
                );
              })}
            </View>
            <Text style={styles.disclaimer}>{SAMPLE_DISCLAIMER}</Text>
            <View style={styles.sampleMetaRow}>
              <Text style={styles.sampleMeta}>
                {concept.images.some((img) => img.uri === approvedUri)
                  ? 'Approved — locked to this job'
                  : conceptStatus(concept) === 'draft' ? 'Not sent yet'
                  : conceptStatus(concept) === 'sent' ? 'Sent to customer'
                  : conceptStatus(concept) === 'approved' ? 'Approved'
                  : 'Changes requested'}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  const image = selectedImageOf(concept);
                  if (image) setSelected({ conceptId: concept.id, imageId: image.id });
                  setSampleSheetOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Sample options"
                style={styles.sampleOptionsBtn}
              >
                <SvgIcon name="ellipsis-horizontal" size={20} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <Text style={styles.disclaimer}>These samples are in your design history.</Text>
        )}
      </View>
    );
  };

  const renderMessage = (message: StudioChatMessageRecord) => {
    const fresh = Date.now() - Date.parse(message.createdAt) < 4000;
    if (message.role === 'tailor') {
      return (
        <FadeSlideIn key={message.id} index={0} distance={Motion.bubbleDistance} animate={fresh} style={styles.tailorRow}>
          <View style={styles.tailorBubble}>
            {message.kind === 'photo' && message.imageUri ? (
              <Image source={{ uri: message.imageUri }} style={styles.photoThumb} resizeMode="cover" />
            ) : null}
            <Text style={styles.tailorText}>{message.text}</Text>
          </View>
          <View style={styles.timeRow}>
            <Text style={styles.timeText}>{timeLabel(message.createdAt)}</Text>
            <SvgIcon name="checkmark-done" size={14} color={colors.primary} />
          </View>
        </FadeSlideIn>
      );
    }
    return (
      <FadeSlideIn key={message.id} index={0} distance={Motion.bubbleDistance} animate={fresh} style={styles.aiRow}>
        <View style={styles.aiAvatar}>
          <SparkleIcon size={18} color={colors.onPrimary} />
        </View>
        <View style={styles.aiColumn}>
          {message.kind === 'samples' ? renderSamplesBubble(message)
          : message.kind === 'understanding' ? (
            <View style={styles.understandingCard}>
              <Text style={styles.understandingEyebrow}>HERE'S WHAT I UNDERSTOOD</Text>
              <Text style={styles.understandingText}>{message.text}</Text>
              <TouchableOpacity
                style={[styles.makeSamplesBtn, (busy || knownZeroCredits) && styles.btnDisabled]}
                disabled={!!busy || knownZeroCredits}
                onPress={handleMakeSamples}
                activeOpacity={Opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Make 4 samples"
              >
                <SparkleIcon size={16} color={colors.onPrimary} />
                <Text style={styles.makeSamplesText}>
                  {knownZeroCredits ? 'Samples used up today' : 'Make 4 samples'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleChangeSomething}
                accessibilityRole="button"
                accessibilityLabel="Change something"
                style={styles.changeBtn}
              >
                <Text style={styles.changeText}>Change something</Text>
                <SvgIcon name="chevron-forward" size={14} color={colors.primary} />
              </TouchableOpacity>
            </View>
          ) : message.kind === 'error' ? (
            <View style={styles.aiBubble}>
              <Text style={styles.bubbleText}>{message.text}</Text>
              <TouchableOpacity
                onPress={() => handleRetry(message)}
                disabled={!!busy}
                accessibilityRole="button"
                accessibilityLabel="Try again"
                style={styles.retryBtn}
              >
                <SvgIcon name="refresh-outline" size={15} color={colors.primary} />
                <Text style={styles.retryText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.aiBubble}>
              <Text style={styles.bubbleText}>{message.text}</Text>
            </View>
          )}
          <Text style={styles.timeText}>AI Studio · {timeLabel(message.createdAt)}</Text>
        </View>
      </FadeSlideIn>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="AI Studio"
        onBack={() => confirmLeave(() => {
          allowLeaveRef.current = true;
          if (jobId && navigation.canGoBack()) navigation.goBack();
          else navigation.navigate('MainTabs');
        })}
        backLabel="Back"
        menuActions={menuActions}
        menuTitle="AI Studio"
        style={styles.header}
      />
      <View style={styles.contextRow}>
        <View style={styles.contextChip}>
          <OutfitIcon outfitType={contextJob?.outfitType ?? briefState.brief.outfitType} size={16} color={colors.primary} />
          <Text style={styles.contextChipText} numberOfLines={1}>{contextChip}</Text>
          {fabricLocked ? <SvgIcon name="lock-closed-outline" size={13} color={colors.textSecondary} /> : null}
        </View>
        <View style={styles.samplesLeft}>
          <View style={[styles.samplesDot, knownZeroCredits && styles.samplesDotWarn]} />
          <Text style={styles.samplesLeftText}>{samplesLeftLabel}</Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.threadContent}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={scrollToEnd}
          keyboardShouldPersistTaps="handled"
        >
          {messages.map(renderMessage)}
          {busy ? (
            <View style={styles.aiRow}>
              <View style={styles.aiAvatar}>
                <SparkleIcon size={18} color={colors.onPrimary} />
              </View>
              <View style={[styles.aiBubble, styles.typingBubble]}>
                <TypingDots />
                <Text style={styles.typingText}>
                  {busy === 'generating' ? 'Making your samples…' : 'Studio is thinking…'}
                </Text>
              </View>
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.composer}>
          <View style={styles.inputBar}>
            <TouchableOpacity
              style={styles.cameraBtn}
              onPress={() => handlePickPhoto('fabric')}
              accessibilityRole="button"
              accessibilityLabel="Add a fabric photo"
            >
              <SvgIcon name="camera" size={22} color={colors.primary} />
            </TouchableOpacity>
            <TextInput
              ref={inputRef}
              style={styles.input}
              value={input}
              onChangeText={setInput}
              placeholder="Describe the design…"
              placeholderTextColor={colors.textTertiary}
              multiline
              maxLength={500}
              returnKeyType="send"
              underlineColorAndroid="transparent"
              onSubmitEditing={() => sendTailorText(input)}
              accessibilityLabel="Describe the design"
            />
            <TouchableOpacity
              style={[styles.sendBtn, (!input.trim() || busy) && styles.btnDisabled]}
              disabled={!input.trim() || !!busy}
              onPress={() => sendTailorText(input)}
              accessibilityRole="button"
              accessibilityLabel="Send message"
            >
              <SvgIcon name="paper-plane-outline" size={20} color={colors.onPrimary} />
            </TouchableOpacity>
          </View>

          {/* Compact options directly above the keyboard while typing. */}
          <ScrollView
            horizontal
            nestedScrollEnabled
            directionalLockEnabled
            decelerationRate="normal"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.collageContent}
            style={styles.collage}
            keyboardShouldPersistTaps="handled"
          >
            {collageOptions.map((option) => {
              const isTapped = lastTapped === option.id;
              return (
                <PressableScale
                  key={option.id}
                  style={[styles.optionPill, isTapped && styles.optionPillSelected]}
                  onPress={() => handleOptionTap(option)}
                  hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                  disabled={!!busy}
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected: isTapped, disabled: !!busy }}
                >
                  {isTapped ? <SvgIcon name="checkmark" size={14} color={colors.onPrimary} /> : null}
                  {option.colourDot ? (
                    <View style={[styles.colourDot, { backgroundColor: option.colourDot }]} />
                  ) : null}
                  {option.icon && !isTapped ? (
                    <SvgIcon name={option.icon} size={15} color={colors.primary} />
                  ) : null}
                  <Text style={[styles.optionPillText, isTapped && styles.optionPillTextSelected]}>
                    {option.label}
                  </Text>
                </PressableScale>
              );
            })}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      <ShareDesignSheet
        target={shareTarget}
        onClose={() => setShareTarget(null)}
        onShared={handleShared}
      />

      <OptionsSheet
        visible={sampleSheetOpen}
        onClose={() => setSampleSheetOpen(false)}
        title="This sample"
        actions={sampleActions}
      />

      <BottomSheet visible={pastJobOpen} onClose={() => setPastJobOpen(false)}>
        <Text style={styles.sheetTitle}>Use a past job as starting point</Text>
        <Text style={styles.sheetHint}>Copies the outfit, fabric and style. Nothing is locked.</Text>
        {jobs.slice(0, 30).map((pastJob) => (
          <TouchableOpacity
            key={pastJob.id}
            style={styles.jobRow}
            onPress={() => { setPastJobOpen(false); startNewChat(pastJob); }}
            accessibilityRole="button"
            accessibilityLabel={`Start from ${pastJob.customerName} ${pastJob.outfitType}`}
          >
            <OutfitIcon outfitType={pastJob.outfitType} size={22} color={colors.primary} />
            <View style={styles.jobRowText}>
              <Text style={styles.jobRowTitle} numberOfLines={1}>
                {pastJob.customerName} · {pastJob.outfitType}
              </Text>
              <Text style={styles.jobRowHint} numberOfLines={1}>
                {[pastJob.fabric, pastJob.style].filter(Boolean).join(' · ') || 'No fabric noted'}
              </Text>
            </View>
            <SvgIcon name="chevron-forward" size={16} color={colors.textTertiary} />
          </TouchableOpacity>
        ))}
        {jobs.length === 0 ? <Text style={styles.sheetHint}>No past jobs yet.</Text> : null}
      </BottomSheet>

      <BottomSheet visible={saveJobOpen} onClose={() => setSaveJobOpen(false)}>
        <Text style={styles.sheetTitle}>Save this design to a job</Text>
        {jobs.slice(0, 30).map((targetJob) => (
          <TouchableOpacity
            key={targetJob.id}
            style={styles.jobRow}
            onPress={() => saveConceptToJob(targetJob)}
            accessibilityRole="button"
            accessibilityLabel={`Save to ${targetJob.customerName} ${targetJob.outfitType}`}
          >
            <OutfitIcon outfitType={targetJob.outfitType} size={22} color={colors.primary} />
            <View style={styles.jobRowText}>
              <Text style={styles.jobRowTitle} numberOfLines={1}>
                {targetJob.customerName} · {targetJob.outfitType}
              </Text>
              <Text style={styles.jobRowHint} numberOfLines={1}>{targetJob.fabric || 'No fabric noted'}</Text>
            </View>
            <SvgIcon name="chevron-forward" size={16} color={colors.textTertiary} />
          </TouchableOpacity>
        ))}
        {jobs.length === 0 ? <Text style={styles.sheetHint}>No jobs yet — create a job first.</Text> : null}
      </BottomSheet>


      <BottomSheet visible={leaveOpen} onClose={() => setLeaveOpen(false)}>
        <Text style={styles.sheetTitle}>Leave without saving?</Text>
        <Text style={styles.sheetHint}>
          This chat will be lost. Save it to keep the conversation and samples.
        </Text>
        <TouchableOpacity
          style={styles.makeSamplesBtn}
          accessibilityRole="button"
          accessibilityLabel="Save chat"
          onPress={async () => {
            setLeaveOpen(false);
            await saveChat();
            allowLeaveRef.current = true;
            pendingLeaveRef.current?.();
            pendingLeaveRef.current = null;
          }}
        >
          <Text style={styles.makeSamplesText}>Save chat</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.leaveBtn}
          accessibilityRole="button"
          accessibilityLabel="Leave without saving"
          onPress={async () => {
            setLeaveOpen(false);
            await discardUnsaved();
            allowLeaveRef.current = true;
            pendingLeaveRef.current?.();
            pendingLeaveRef.current = null;
          }}
        >
          <Text style={styles.leaveBtnText}>Leave without saving</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.changeBtn}
          accessibilityRole="button"
          accessibilityLabel="Stay in chat"
          onPress={() => { setLeaveOpen(false); pendingLeaveRef.current = null; }}
        >
          <Text style={styles.changeText}>Stay</Text>
        </TouchableOpacity>
      </BottomSheet>

      <BottomSheet visible={savedListOpen} onClose={() => setSavedListOpen(false)}>
        <Text style={styles.sheetTitle}>Saved chats</Text>
        <Text style={styles.sheetHint}>Your saved tinkering chats. Job chats stay with their jobs.</Text>
        {savedChats.map((thread) => (
          <View key={thread.threadKey} style={styles.jobRow}>
            {savedThumbs[thread.threadKey] ? (
              <Image source={{ uri: savedThumbs[thread.threadKey] }} style={styles.savedThumb} resizeMode="cover" />
            ) : (
              <View style={styles.savedThumbEmpty}>
                <SparkleIcon size={18} color={colors.primary} />
              </View>
            )}
            <TouchableOpacity
              style={styles.jobRowText}
              onPress={() => resumeSavedChat(thread)}
              accessibilityRole="button"
              accessibilityLabel={`Open saved chat ${thread.title}`}
            >
              <Text style={styles.jobRowTitle} numberOfLines={2}>{thread.title}</Text>
              <Text style={styles.jobRowHint}>
                {new Date(thread.updatedAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}
                {thread.threadKey === threadKey ? ' · Open now' : ''}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.sampleOptionsBtn}
              accessibilityRole="button"
              accessibilityLabel={`Rename ${thread.title}`}
              onPress={() => { setRenameTarget(thread); setRenameText(thread.title); }}
            >
              <SvgIcon name="create-outline" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.sampleOptionsBtn}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${thread.title}`}
              onPress={() => deleteSavedChat(thread)}
            >
              <SvgIcon name="trash-outline" size={18} color={colors.overdue} />
            </TouchableOpacity>
          </View>
        ))}
        {savedChats.length === 0 ? (
          <Text style={styles.sheetHint}>No saved chats yet. Save a chat from the options to keep it here.</Text>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={!!renameTarget} onClose={() => setRenameTarget(null)}>
        <Text style={styles.sheetTitle}>Rename chat</Text>
        <TextInput
          style={styles.renameInput}
          value={renameText}
          onChangeText={setRenameText}
          placeholder="Chat name"
          placeholderTextColor={colors.textTertiary}
          maxLength={80}
          accessibilityLabel="Chat name"
        />
        <TouchableOpacity
          style={[styles.makeSamplesBtn, !renameText.trim() && styles.btnDisabled]}
          disabled={!renameText.trim()}
          onPress={renameSavedChat}
          accessibilityRole="button"
          accessibilityLabel="Save chat name"
        >
          <Text style={styles.makeSamplesText}>Save name</Text>
        </TouchableOpacity>
      </BottomSheet>
    </SafeAreaView>
  );
};

const createStyles = (colors: ColorPalette, shadow: ShadowTokens) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    flex: { flex: 1 },
    header: { paddingBottom: Spacing.sm },
    contextRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: ScreenLayout.gutter, paddingBottom: Spacing.md, gap: Spacing.sm,
    },
    contextChip: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.xs,
      backgroundColor: colors.primaryFaint, borderRadius: Radius.full,
      paddingHorizontal: Spacing.sm + 2, paddingVertical: Spacing.xs + 2,
      maxWidth: '74%', flexShrink: 1,
    },
    contextChipText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: colors.primary },
    samplesLeft: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    samplesDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.accent },
    samplesDotWarn: { backgroundColor: colors.overdue },
    samplesLeftText: { fontSize: Typography.xs - 1, color: colors.textSecondary },
    threadContent: {
      paddingHorizontal: ScreenLayout.gutter, paddingTop: Spacing.sm,
      paddingBottom: Spacing.lg, gap: Spacing.lg,
    },
    aiRow: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' },
    aiAvatar: {
      width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primary,
      alignItems: 'center', justifyContent: 'center', marginTop: 2,
    },
    aiColumn: { flex: 1, gap: Spacing.xs },
    aiBubble: {
      alignSelf: 'flex-start', maxWidth: '92%',
      backgroundColor: colors.surface, borderRadius: Radius.xl, borderTopLeftRadius: Radius.sm,
      paddingHorizontal: Spacing.base, paddingVertical: Spacing.md,
      borderWidth: 1, borderColor: colors.borderLight, ...shadow.sm,
    },
    bubbleText: { fontSize: Typography.base, lineHeight: 23, color: colors.textPrimary },
    typingBubble: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    typingText: { fontSize: Typography.sm, color: colors.textSecondary },
    understandingCard: {
      alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: Radius.xl,
      borderTopLeftRadius: Radius.sm, padding: Spacing.base,
      borderWidth: 1, borderColor: colors.borderLight, ...shadow.sm,
    },
    understandingEyebrow: {
      fontSize: Typography.xs, fontWeight: Typography.bold, letterSpacing: 1.2,
      color: colors.primary, marginBottom: Spacing.sm,
    },
    understandingText: { fontSize: Typography.lg, lineHeight: 27, color: colors.textPrimary },
    makeSamplesBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm,
      backgroundColor: colors.primary, borderRadius: Radius.full,
      minHeight: 54, marginTop: Spacing.base,
    },
    makeSamplesText: { fontSize: Typography.base, fontWeight: Typography.bold, color: colors.onPrimary },
    changeBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2,
      minHeight: TouchTarget.minimum, marginTop: Spacing.xs,
    },
    changeText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: colors.primary },
    retryBtn: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.xs,
      minHeight: TouchTarget.minimum, marginTop: Spacing.xs,
    },
    retryText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: colors.primary },
    samplesCard: {
      alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: Radius.xl,
      borderTopLeftRadius: Radius.sm, padding: Spacing.base,
      borderWidth: 1, borderColor: colors.borderLight, ...shadow.sm,
    },
    sampleGrid: {
      flexDirection: 'row', flexWrap: 'wrap', gap: CardLayout.gap, marginTop: Spacing.md,
    },
    sampleTile: {
      flex: 1, aspectRatio: CardLayout.mediaAspectRatio,
      borderRadius: Radius.lg, overflow: 'hidden', backgroundColor: colors.primaryFaint,
      borderWidth: 2, borderColor: 'transparent',
    },
    sampleTileSelected: { borderColor: colors.primary },
    sampleImage: { width: '100%', height: '100%' },
    sampleLabel: {
      position: 'absolute', left: Spacing.sm, bottom: Spacing.sm,
      backgroundColor: colors.overlay, borderRadius: Radius.full,
      paddingHorizontal: Spacing.sm, paddingVertical: 3,
    },
    sampleLabelText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: colors.onPrimary },
    sampleLabelApproved: { backgroundColor: colors.whatsapp },
    sampleTick: {
      position: 'absolute', top: Spacing.sm, right: Spacing.sm,
      width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primary,
      alignItems: 'center', justifyContent: 'center',
    },
    disclaimer: { fontSize: Typography.xs, lineHeight: 17, color: colors.textTertiary, marginTop: Spacing.md },
    sampleMetaRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      marginTop: Spacing.xs,
    },
    sampleMeta: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: colors.textSecondary },
    sampleOptionsBtn: {
      minWidth: TouchTarget.minimum, minHeight: TouchTarget.minimum,
      alignItems: 'center', justifyContent: 'center',
    },
    tailorRow: { alignItems: 'flex-end', gap: Spacing.xs },
    tailorBubble: {
      maxWidth: '82%', backgroundColor: colors.primary,
      borderRadius: Radius.xl, borderBottomRightRadius: Radius.sm,
      paddingHorizontal: Spacing.base, paddingVertical: Spacing.md, ...shadow.sm,
    },
    tailorText: { fontSize: Typography.base, lineHeight: 23, color: colors.onPrimary },
    photoThumb: {
      width: 180, height: 180, borderRadius: Radius.lg, marginBottom: Spacing.sm,
    },
    timeText: { fontSize: Typography.xs, color: colors.textTertiary },
    timeRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    composer: {
      paddingTop: Spacing.sm,
      paddingBottom: Spacing.sm, backgroundColor: colors.background,
      borderTopWidth: 1, borderTopColor: colors.borderLight,
    },
    inputBar: {
      marginHorizontal: ScreenLayout.gutter,
      flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.sm,
      backgroundColor: colors.surface, borderRadius: Radius.xl,
      borderWidth: 1, borderColor: colors.border,
      paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs, ...shadow.sm,
    },
    cameraBtn: {
      width: TouchTarget.minimum, height: TouchTarget.minimum,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.primaryFaint, borderRadius: Radius.full,
    },
    input: {
      flex: 1, fontSize: Typography.base, color: colors.textPrimary,
      minHeight: TouchTarget.minimum, maxHeight: 110, paddingVertical: Spacing.sm,
      // No inner rectangle: the composer pill carries the only border.
      // outline* kills the web focus outline; borderWidth 0 + transparent
      // underlineColorAndroid (on the TextInput) cover Android.
      borderWidth: 0,
      ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null),
    },
    sendBtn: {
      width: TouchTarget.minimum, height: TouchTarget.minimum, borderRadius: Radius.full,
      backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
    },
    btnDisabled: { opacity: Opacity.disabled },
    // Full-width row, no negative margin: a ScrollView wider than its
    // padded parent gets touch-clipped on Android and the chips feel stuck.
    collage: { marginTop: Spacing.sm, alignSelf: 'stretch', flexGrow: 0 },
    collageContent: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
      paddingLeft: ScreenLayout.gutter, paddingRight: ScreenLayout.gutter + Spacing.sm,
      paddingVertical: 6,
    },
    optionPill: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.xs,
      minHeight: 36, flexShrink: 0, paddingHorizontal: Spacing.md, paddingVertical: 6, borderRadius: Radius.full,
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, ...shadow.sm,
    },
    optionPillSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
    optionPillText: { fontSize: Typography.sm, lineHeight: 18, fontWeight: Typography.semibold, color: colors.textPrimary },
    optionPillTextSelected: { color: colors.onPrimary },
    colourDot: {
      width: 14, height: 14, borderRadius: 7,
      borderWidth: 1, borderColor: colors.border,
    },
    sheetTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: colors.textPrimary, marginBottom: Spacing.xs },
    sheetHint: { fontSize: Typography.sm, color: colors.textSecondary, marginBottom: Spacing.md },
    jobRow: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
      minHeight: 60, paddingVertical: Spacing.sm,
      borderBottomWidth: 1, borderBottomColor: colors.borderLight,
    },
    jobRowText: { flex: 1 },
    jobRowTitle: { fontSize: Typography.base, fontWeight: Typography.semibold, color: colors.textPrimary },
    jobRowHint: { fontSize: Typography.sm, color: colors.textSecondary, marginTop: 2 },
    savedThumb: { width: 52, height: 52, borderRadius: Radius.md, backgroundColor: colors.primaryFaint },
    savedThumbEmpty: {
      width: 52, height: 52, borderRadius: Radius.md, backgroundColor: colors.primaryFaint,
      alignItems: 'center', justifyContent: 'center',
    },
    leaveBtn: {
      alignItems: 'center', justifyContent: 'center', minHeight: 52,
      marginTop: Spacing.sm, borderRadius: Radius.full,
      borderWidth: 1, borderColor: colors.overdue,
    },
    leaveBtnText: { fontSize: Typography.base, fontWeight: Typography.semibold, color: colors.overdue },
    renameInput: {
      fontSize: Typography.base, color: colors.textPrimary,
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
      borderRadius: Radius.lg, paddingHorizontal: Spacing.base, minHeight: 52,
      marginBottom: Spacing.md,
    },
  });

export default TailorStudioScreen;
