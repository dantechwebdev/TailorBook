/**
 * TailorStudioScreen — Tailor Studio pilot (Cloudflare Workers AI).
 *
 * Reached three ways:
 *   1. From JobDetailScreen's "Design Studio" button (JobStack/CustomerStack)
 *      with jobId + customerId params — concepts are scoped to that job and
 *      an approved sample can be saved into the job gallery.
 *   2. From the drawer with no params — a free-standing workspace; history
 *      shows the most recent concepts across all jobs/customers.
 *   3. With only a customerId — concepts scoped to that customer.
 *
 * Studio connects automatically — the tailor just opens it and creates.
 * Customer name and phone number are never included in the brief.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Image,
  ActivityIndicator,
  Alert,
  Modal,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useNavigation, useRoute, useFocusEffect, DrawerActions } from '@react-navigation/native';
import {
  Typography, Spacing, Radius, Opacity, ColorPalette, ShadowTokens, CardLayout, TouchTarget,
} from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useStore } from '../../context/store';
import { MenuIcon, SparkleIcon, BackIcon, SvgIcon } from '../../components/common/Icons';
import { Card } from '../../components/common/UI';
import * as db from '../../utils/database';
import { generateId } from '../../utils/helpers';
import { persistPhoto } from '../../utils/photoStorage';
import { StudioConcept, GeneratedImage } from '../../types';
import { generateDesign, fetchCredits, refineBrief, sendStudioFeedback, StudioError } from '../../services/studio/studioClient';
import {
  saveGeneratedImage, downscaleReference, readImageBase64, saveToGallery, shareImage,
} from '../../services/studio/studioImages';
import { deriveFitLanguage } from '../../services/studio/fitLanguage';
import {
  buildBriefFromJob, serializeBrief, FINE_TUNE_CHIPS, applyChipInstruction, whatsappCaption,
  nextConceptStatuses, COMMON_FABRICS, COLOUR_SWATCHES, PLACEMENT_ZONES, PLACEMENT_MOTIFS,
  PLACEMENT_INTENSITIES, briefSummaryLine, uniqueFabrics,
} from '../../services/studio/studioLogic';
import type { StudioColourRoles, StudioPlacement } from '../../services/studio/studioTypes';

// ─── Local view types (services/types layer owns the canonical shapes) ───────

type StyleMode = NonNullable<StudioConcept['styleMode']>;
type ConceptStatus = 'draft' | 'sent' | 'approved' | 'changes_requested';
type Credits = Awaited<ReturnType<typeof fetchCredits>>;

type ConceptView = StudioConcept;

type ReferenceRole = 'outfit' | 'fabric';
interface ReferencePhoto { role: ReferenceRole; uri: string }

const STYLE_MODES: { key: StyleMode; label: string }[] = [
  { key: 'modern', label: 'Modern' },
  { key: 'traditional', label: 'Traditional' },
  { key: 'luxury', label: 'Luxury' },
  { key: 'minimalist', label: 'Minimalist' },
  { key: 'streetwear', label: 'Streetwear' },
];

const STATUS_LABELS: Record<ConceptStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  approved: 'Approved',
  changes_requested: 'Changes requested',
};

const SAMPLE_DISCLAIMER =
  'AI sample for style discussion — fabric pattern and fit will differ in the sewn garment.';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function isFavourite(concept: ConceptView): boolean {
  return !!concept.favourite;
}

function conceptStatus(concept: ConceptView): ConceptStatus {
  return concept.status ?? 'draft';
}

function selectedImageOf(concept: ConceptView): GeneratedImage | undefined {
  return concept.images.find((img) => img.id === concept.selectedImageId) ?? concept.images[0];
}

function formatResetTime(resetsAt?: string): string | null {
  if (!resetsAt) return null;
  const d = new Date(resetsAt);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString([], {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });
}

/** Map a studio failure to an honest, actionable message for the tailor. */
function describeStudioError(error: unknown): { title: string; message: string; kind: string } {
  const kind =
    error instanceof StudioError
      ? error.kind
      : ((error as { kind?: string } | null)?.kind ?? 'unknown');
  const resetsAt =
    error instanceof StudioError
      ? error.resetsAt
      : (error as { resetsAt?: string } | null)?.resetsAt;
  const raw = error instanceof Error ? error.message : '';

  switch (kind) {
    case 'not_configured':
    case 'unauthorized':
      return {
        kind,
        title: 'Studio could not connect',
        message: 'Check your internet connection, then try again. Your saved designs are still here.',
      };
    case 'daily_limit': {
      const reset = formatResetTime(resetsAt);
      return {
        kind,
        title: 'Daily sample limit reached',
        message: reset
          ? `Today's AI samples are used up. More samples unlock at ${reset}. Your saved concepts are still here.`
          : "Today's AI samples are used up. More samples unlock tomorrow. Your saved concepts are still here.",
      };
    }
    case 'offline':
      return {
        kind,
        title: 'No connection to Studio',
        message: 'Studio needs internet. Check your data or Wi-Fi and try again. Your saved designs still open.',
      };
    case 'validation':
      return {
        kind,
        title: 'Brief needs a fix',
        message: 'Check the outfit details in the brief and try again.',
      };
    case 'provider_failure':
      return {
        kind,
        title: 'Samples not finished',
        message: 'Studio could not finish these samples. Nothing was saved — please try again in a moment.',
      };
    default:
      return {
        kind,
        title: 'Something went wrong',
        message: 'Could not make samples right now. Please try again.',
      };
  }
}

// ─── Screen ───────────────────────────────────────────────────────────────────

const TailorStudioScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { colors, shadow, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, shadow), [colors, shadow]);
  const { width: windowWidth } = useWindowDimensions();

  const jobId = route.params?.jobId as string | undefined;
  const customerIdParam = route.params?.customerId as string | undefined;

  const { getJob, getCustomer, getMeasurementsByCustomer, settings, jobs, getJobsByCustomer } = useStore();
  const job = jobId ? getJob(jobId) : undefined;
  const customer = customerIdParam
    ? getCustomer(customerIdParam)
    : job
      ? getCustomer(job.customerId)
      : undefined;
  const customerId = customer?.id ?? customerIdParam;
  const measurements = useMemo(
    () => (customer ? getMeasurementsByCustomer(customer.id) : []),
    // Store getters are stable enough for this screen's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [customer?.id]
  );

  // ── Brief draft ──────────────────────────────────────────────────────────
  const [outfitType, setOutfitType] = useState('');
  const [style, setStyle] = useState('');
  const [fabric, setFabric] = useState('');
  const [colour, setColour] = useState('');
  const [occasion, setOccasion] = useState('');
  const [styleMode, setStyleMode] = useState<StyleMode>('modern');
  const [notes, setNotes] = useState('');
  const [references, setReferences] = useState<ReferencePhoto[]>([]);
  const [colours, setColours] = useState<StudioColourRoles>({});
  const [colourRole, setColourRole] = useState<'main'|'accent'|'extra'>('main');
  const [customColour, setCustomColour] = useState('');
  const [placements, setPlacements] = useState<StudioPlacement[]>([]);
  const [placementsOpen, setPlacementsOpen] = useState(false);
  const [pastJobOpen, setPastJobOpen] = useState(false);
  const [saveJobOpen, setSaveJobOpen] = useState(false);
  const [starterJobId, setStarterJobId] = useState<string|null>(null);
  const entryMode: 'job'|'free' = jobId ? 'job' : 'free';
  const fabricLocked = entryMode==='job';
  const hasFabricPhoto = references.some(r=>r.role==='fabric');
  const fabricChips = uniqueFabrics([
    ...(customer ? getJobsByCustomer(customer.id).map(j=>j.fabric) : []),
    ...jobs.map(j=>j.fabric), ...COMMON_FABRICS,
  ]).slice(0,14);

  // Prefill once per job/customer context so focus reloads never clobber edits.
  const prefilledForRef = useRef<string | null>(null);
  useEffect(() => {
    const key = `${jobId ?? ''}:${customerId ?? ''}`;
    if (prefilledForRef.current === key) return;
    prefilledForRef.current = key;
    // buildBriefFromJob never includes customer name/phone and scrubs job
    // notes of identifiers; colour/occasion/styleMode start blank for the
    // tailor to confirm.
    const raw = job ? buildBriefFromJob(job, measurements) : null;
    setOutfitType(raw?.outfitType ?? job?.outfitType ?? '');
    setStyle(raw?.style ?? job?.style ?? '');
    setFabric(raw?.fabric ?? job?.fabric ?? '');
    setColour(raw?.colour ?? '');
    setOccasion(raw?.occasion ?? '');
    if (raw?.styleMode && STYLE_MODES.some((m) => m.key === raw.styleMode)) {
      setStyleMode(raw.styleMode);
    }
    setNotes(raw?.notes ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, customerId]);

  // Fit language is derived read-only from saved measurements — the tailor
  // sees exactly what shape guidance (never raw numbers with a name) is sent.
  const fitLanguage = useMemo(
    () => deriveFitLanguage(measurements, outfitType || job?.outfitType || '').trim(),
    [measurements, outfitType, job?.outfitType]
  );

  // ── Free samples left today (Studio connects by itself) ──────────────────
  const [credits, setCredits] = useState<Credits | null>(null);
  const [creditErrorKind, setCreditErrorKind] = useState<string | null>(null);
  const [checkingSamples, setCheckingSamples] = useState(true);
  const [briefPreview, setBriefPreview] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [feedbackGiven, setFeedbackGiven] = useState<Record<string, 'approved' | 'rejected'>>({});

  const refreshConfigAndCredits = useCallback(async () => {
    try {
      const next = await fetchCredits();
      setCredits(next);
      setCreditErrorKind(null);
    } catch (error) {
      setCredits(null);
      setCreditErrorKind(describeStudioError(error).kind);
    } finally {
      setCheckingSamples(false);
    }
  }, []);

  // ── Concepts / history ───────────────────────────────────────────────────
  const [concepts, setConcepts] = useState<ConceptView[]>([]);
  const [activeConceptId, setActiveConceptId] = useState<string | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const activeConceptIdRef = useRef<string | null>(null);
  activeConceptIdRef.current = activeConceptId;

  const loadConcepts = useCallback(async (openLatestIfNone: boolean) => {
    try {
      const history = (jobId
        ? await db.getStudioConceptsByJob(jobId)
        : customerId
          ? await db.getStudioConceptsByCustomer(customerId)
          : await db.getAllStudioConcepts(50)) as ConceptView[];
      setConcepts(history);
      const currentId = activeConceptIdRef.current;
      if (openLatestIfNone && !currentId && history.length > 0) {
        setActiveConceptId(history[0].id);
        setSelectedImageId(selectedImageOf(history[0])?.id ?? null);
      } else if (currentId && !history.some((c) => c.id === currentId)) {
        setActiveConceptId(null);
        setSelectedImageId(null);
      }
    } catch {
      // History is best-effort — the brief/generate flow still works.
    }
  }, [jobId, customerId]);

  useEffect(() => {
    loadConcepts(true);
  }, [loadConcepts]);

  // Returning to Studio refreshes samples-left + history without
  // touching the brief draft.
  useFocusEffect(
    useCallback(() => {
      refreshConfigAndCredits();
      loadConcepts(false);
    }, [refreshConfigAndCredits, loadConcepts])
  );

  const activeConcept = concepts.find((c) => c.id === activeConceptId) ?? null;
  const selectedImage =
    activeConcept?.images.find((img) => img.id === selectedImageId) ??
    (activeConcept ? selectedImageOf(activeConcept) : undefined);
  const activeVersion = activeConcept
    ? concepts.length - concepts.findIndex((c) => c.id === activeConcept.id)
    : null;

  const openConcept = useCallback((concept: ConceptView) => {
    setActiveConceptId(concept.id);
    setSelectedImageId(selectedImageOf(concept)?.id ?? null);
  }, []);

  const patchConcept = useCallback(async (concept: ConceptView, patch: Partial<ConceptView>) => {
    await db.updateStudioConcept(concept.id, patch);
    setConcepts((prev) => prev.map((c) => (c.id === concept.id ? { ...c, ...patch } : c)));
  }, []);

  const handleSelectImage = useCallback(
    (concept: ConceptView, image: GeneratedImage) => {
      setSelectedImageId(image.id);
      // Persist which sample is selected so history/compare reopen on it.
      patchConcept(concept, { selectedImageId: image.id }).catch(() => {});
    },
    [patchConcept]
  );

  // ── Reference photos ─────────────────────────────────────────────────────
  const handlePickReference = useCallback(async (role: ReferenceRole) => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Photo access needed', 'Allow photo-library access to add design references.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.85,
      });
      if (result.canceled || !result.assets?.[0]) return;
      // Persist out of the cache so the reference survives until generation.
      const uri = await persistPhoto(result.assets[0].uri);
      setReferences((current) => [
        ...current.filter((item) => item.role !== role),
        { role, uri },
      ]);
    } catch (error) {
      Alert.alert('Could not add photo', error instanceof Error ? error.message : 'Please try again.');
    }
  }, []);

  // ── Generation ───────────────────────────────────────────────────────────
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatingLabel, setGeneratingLabel] = useState('');
  const [editText, setEditText] = useState('');

  const buildBrief = useCallback(
    () => ({
      outfitType: outfitType.trim() || undefined,
      style: style.trim() || undefined,
      fabric: fabric.trim() || undefined,
      colour: colour.trim() || undefined,
      colours: Object.values(colours).some(Boolean) ? colours : undefined,
      placements: placements.length ? placements.slice(0,3) : undefined,
      entryMode,
      occasion: occasion.trim() || undefined,
      styleMode,
      fitLanguage: fitLanguage || undefined,
      notes: notes.trim() || undefined,
    }),
    [outfitType, style, fabric, colour, colours, placements, entryMode, occasion, styleMode, fitLanguage, notes]
  );

  const liveSummary = briefSummaryLine(buildBrief());
  const applyPastJob = useCallback((pastJob: (typeof jobs)[number]) => {
    const raw = buildBriefFromJob(pastJob, getMeasurementsByCustomer(pastJob.customerId));
    setStarterJobId(pastJob.id);
    setOutfitType(raw.outfitType ?? pastJob.outfitType ?? '');
    setStyle(raw.style ?? pastJob.style ?? '');
    setFabric(raw.fabric ?? pastJob.fabric ?? '');
    setNotes(raw.notes ?? '');
    setPastJobOpen(false);
  }, [jobs, getMeasurementsByCustomer]);
  const saveConceptToJob = useCallback(async (targetJob: (typeof jobs)[number]) => {
    if (!activeConcept || !selectedImage) return;
    try {
      await patchConcept(activeConcept, { jobId: targetJob.id, customerId: targetJob.customerId, status:'approved', selectedImageId:selectedImage.id });
      const existing = await db.getJobImages(targetJob.id);
      if (!existing.some(img=>img.category==='approved_design'&&img.uri===selectedImage.uri)) {
        await db.addJobImage({id:generateId(),jobId:targetJob.id,category:'approved_design',uri:selectedImage.uri,caption:'Approved AI design sample',sourceConceptId:activeConcept.id,createdAt:new Date().toISOString()});
      }
      setSaveJobOpen(false);
      Alert.alert('Saved to job', `This design is now in the gallery for ${targetJob.customerName}'s ${targetJob.outfitType}.`);
    } catch { Alert.alert('Could not save', 'Something went wrong saving this design to the job. Please try again.'); }
  }, [activeConcept, selectedImage, patchConcept]);
  const downscaledReferences = useCallback(async () => {
    const out: { base64: string; mimeType: string; role: ReferenceRole }[] = [];
    for (const reference of references) {
      const downscaled = await downscaleReference(reference.uri);
      out.push({ base64: downscaled.base64, mimeType: downscaled.mimeType, role: reference.role });
    }
    return out;
  }, [references]);

  /**
   * Shared generate path for a fresh concept and a fine-tuned new version.
   * Saves every returned sample to permanent storage, then writes one
   * concept row holding all of them.
   */
  const runGeneration = useCallback(
    async (options: { parentConcept?: ConceptView; editInstruction?: string }) => {
      if (isGenerating) return;
      if (!outfitType.trim()) {
        Alert.alert('Outfit needed', 'Add the outfit type (for example Agbada or Gown) before generating samples.');
        return;
      }
      setIsGenerating(true);
      setGeneratingLabel(
        options.parentConcept
          ? 'Generating a new version… this can take up to a minute'
          : 'Generating 4 samples… this can take up to a minute'
      );
      try {
        const referenceImages = await downscaledReferences();
        let parentImage: { base64: string; mimeType: string } | undefined;
        if (options.parentConcept) {
          const parent = selectedImageOf(options.parentConcept);
          if (!parent) {
            Alert.alert('No sample selected', 'Select a sample first, then generate a new version of it.');
            return;
          }
          parentImage = await readImageBase64(parent.uri);
        }

        const result = await generateDesign({
          brief: buildBrief(),
          referenceImages: referenceImages.length ? referenceImages : undefined,
          parentImage,
          editInstruction: options.editInstruction,
          count: 4,
          aspectRatio: '3:4',
        });

        if (!result.images?.length) {
          Alert.alert(
            'No samples returned',
            'The image service returned no samples this time. Nothing was saved — please try again.'
          );
          return;
        }

        const prompt = result.prompt || notes.trim() || outfitType.trim();
        const savedImages: GeneratedImage[] = [];
        for (const image of result.images) {
          try {
            const uri = await saveGeneratedImage(image.base64, image.mimeType);
            savedImages.push({
              id: generateId(),
              uri,
              prompt,
              provider: 'tailor-studio',
              createdAt: new Date().toISOString(),
            });
          } catch {
            // Counted below as a partial result rather than losing the rest.
          }
        }
        if (!savedImages.length) {
          Alert.alert('Could not save samples', 'Samples were generated but could not be saved on this phone. Check storage space and try again.');
          return;
        }

        const concept: ConceptView = {
          id: generateId(),
          jobId,
          customerId,
          parentConceptId: options.parentConcept?.id,
          prompt,
          images: savedImages,
          outfitType: outfitType.trim(),
          colorNotes: colour.trim() || undefined,
          fabricNotes: fabric.trim() || undefined,
          styleMode,
          colour: colour.trim() || undefined,
          occasion: occasion.trim() || undefined,
          briefJson: serializeBrief(buildBrief()),
          status: 'draft',
          favourite: false,
          selectedImageId: savedImages[0].id,
          createdAt: new Date().toISOString(),
        };

        await db.createStudioConcept(concept);
        setConcepts((prev) => [concept, ...prev]);
        setActiveConceptId(concept.id);
        setSelectedImageId(savedImages[0].id);
        if (options.parentConcept) setEditText('');

        if (result.credits && typeof result.credits.remainingToday === 'number') {
          setCredits(result.credits);
          setCreditErrorKind(null);
        } else {
          refreshConfigAndCredits();
        }

        const shortfall = 4 - savedImages.length;
        if (result.partial || shortfall > 0) {
          Alert.alert(
            'Some samples missing',
            `Got ${savedImages.length} of 4 samples${result.failures?.length ? ` (${result.failures.length} failed)` : ''}. The saved samples are ready below — generate again if you need more options.`
          );
        }
      } catch (error) {
        const { title, message, kind } = describeStudioError(error);
        if (kind === 'daily_limit') refreshConfigAndCredits();
        Alert.alert(title, message);
      } finally {
        setIsGenerating(false);
        setGeneratingLabel('');
      }
    },
    [
      isGenerating, outfitType, downscaledReferences, buildBrief, notes, colour,
      fabric, styleMode, occasion, jobId, customerId, refreshConfigAndCredits,
    ]
  );

  const handleGenerate = useCallback(async () => {
    if (!outfitType.trim()) {
      Alert.alert('Outfit needed', 'Add the outfit type (for example Agbada or Gown) before making samples.');
      return;
    }
    setPreviewBusy(true);
    try {
      const { plainSummary } = await refineBrief(buildBrief());
      setBriefPreview(plainSummary);
    } catch {
      // If the preview cannot load, go straight to samples rather than
      // blocking the tailor.
      runGeneration({});
    } finally {
      setPreviewBusy(false);
    }
  }, [outfitType, buildBrief, runGeneration]);

  const handleFineTune = useCallback(() => {
    if (!activeConcept) return;
    const instruction = editText.trim();
    if (!instruction) {
      Alert.alert('Describe the change', 'Tap a fine-tune chip or type what should change, then generate a new version.');
      return;
    }
    runGeneration({ parentConcept: activeConcept, editInstruction: instruction });
  }, [activeConcept, editText, runGeneration]);

  /**
   * Tapping a fine-tune chip puts its instruction in the edit box (appending
   * when the tailor already typed something). Colour/fabric chips take their
   * value from the brief fields; without one, the box is prefilled for the
   * tailor to finish the sentence.
   */
  const handleChipPress = useCallback(
    (chip: (typeof FINE_TUNE_CHIPS)[number]) => {
      let instruction: string;
      try {
        const value =
          chip.category === 'colour' ? colour : chip.category === 'fabric' ? fabric : undefined;
        instruction = applyChipInstruction(chip, value?.trim() || undefined);
      } catch {
        const prefix = chip.instruction.split('{value}')[0];
        setEditText(prefix);
        Alert.alert(
          chip.label,
          `Finish the sentence in the box below — for example "${prefix}${chip.valuePlaceholder?.replace(/^e\.g\.\s*/, '') ?? 'your choice'}".`
        );
        return;
      }
      setEditText((current) => {
        const trimmed = current.trim();
        if (!trimmed) return instruction;
        if (trimmed.includes(instruction)) return current;
        // Box holds only another chip's instruction: replace, don't stack.
        if (FINE_TUNE_CHIPS.some((other) => other.instruction === trimmed)) return instruction;
        return `${trimmed} ${instruction}`;
      });
    },
    [colour, fabric]
  );

  // ── Selected-sample actions ──────────────────────────────────────────────
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const handleToggleFavourite = useCallback(async () => {
    if (!activeConcept || actionBusy) return;
    setActionBusy('favourite');
    try {
      await patchConcept(activeConcept, { favourite: !isFavourite(activeConcept) });
    } catch {
      Alert.alert('Could not save', 'The favourite change could not be saved on this phone.');
    } finally {
      setActionBusy(null);
    }
  }, [activeConcept, actionBusy, patchConcept]);

  const handleSetStatus = useCallback(
    async (status: ConceptStatus) => {
      if (!activeConcept || actionBusy) return;
      setActionBusy(`status:${status}`);
      try {
        await patchConcept(activeConcept, { status });
      } catch {
        Alert.alert('Could not save', 'The status change could not be saved on this phone.');
      } finally {
        setActionBusy(null);
      }
    },
    [activeConcept, actionBusy, patchConcept]
  );

  const handleApprove = useCallback(async () => {
    if (!activeConcept || !selectedImage || actionBusy) return;
    setActionBusy('approve');
    try {
      await patchConcept(activeConcept, { status: 'approved', selectedImageId: selectedImage.id });
      if (!jobId) {
        Alert.alert(
          'Approved',
          'Marked approved. Open Tailor Studio from a job to also save the sample into that job gallery.'
        );
        return;
      }
      const existing = await db.getJobImages(jobId);
      const alreadySaved = existing.some(
        (img) => img.category === 'approved_design' && img.uri === selectedImage.uri
      );
      if (alreadySaved) {
        Alert.alert('Approved', 'This sample is already in the job gallery as the approved design.');
        return;
      }
      await db.addJobImage({
        id: generateId(),
        jobId,
        category: 'approved_design',
        uri: selectedImage.uri,
        caption: 'Approved AI design sample',
        sourceConceptId: activeConcept.id,
        createdAt: new Date().toISOString(),
      });
      Alert.alert('Approved', 'Saved to the job gallery as the approved design.');
    } catch {
      Alert.alert('Could not approve', 'Something went wrong saving the approval. Please try again.');
    } finally {
      setActionBusy(null);
    }
  }, [activeConcept, selectedImage, actionBusy, patchConcept, jobId]);

  const handleDownload = useCallback(async () => {
    if (!selectedImage || actionBusy) return;
    setActionBusy('download');
    try {
      await saveToGallery(selectedImage.uri);
      Alert.alert('Saved', 'The sample was saved to your phone gallery.');
    } catch (error) {
      Alert.alert(
        'Could not save to gallery',
        error instanceof Error ? error.message : 'Allow photo-library access and try again.'
      );
    } finally {
      setActionBusy(null);
    }
  }, [selectedImage, actionBusy]);

  const handleShare = useCallback(async () => {
    if (!activeConcept || !selectedImage || actionBusy) return;
    setActionBusy('share');
    try {
      const caption = whatsappCaption({
        customerName: customer?.name ?? job?.customerName ?? '',
        outfitType: activeConcept.outfitType ?? outfitType,
        shopName: settings?.shopName || undefined,
      });
      const result = await shareImage(selectedImage.uri, caption);
      if (result.shared) {
        // The share sheet cannot attach text to an image, so show the
        // caption for the tailor to paste into the chat, and offer to
        // track the concept as Sent.
        const message = [result.captionNote, caption].filter(Boolean).join('\n\n');
        if (conceptStatus(activeConcept) !== 'approved') {
          Alert.alert('Sample shared', `${message}\n\nMark this concept as Sent?`, [
            { text: 'Not yet', style: 'cancel' },
            {
              text: 'Mark sent',
              onPress: () => {
                patchConcept(activeConcept, { status: 'sent' }).catch(() => {});
              },
            },
          ]);
        } else {
          Alert.alert('Sample shared', message);
        }
      }
    } catch (error) {
      Alert.alert(
        'Could not share',
        error instanceof Error ? error.message : 'Sharing is not available right now.'
      );
    } finally {
      setActionBusy(null);
    }
  }, [activeConcept, selectedImage, actionBusy, customer?.name, job?.customerName, outfitType, settings?.shopName, patchConcept]);

  const toggleCompare = useCallback((conceptId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(conceptId)) return prev.filter((id) => id !== conceptId);
      // Keep at most two; the newest pick replaces the oldest.
      return [...prev.slice(-1), conceptId];
    });
  }, []);

  const compareConcepts = compareIds
    .map((id) => concepts.find((c) => c.id === id))
    .filter((c): c is ConceptView => !!c);

  // ── Header / credit chip text ────────────────────────────────────────────
  const headerSubtitle = job
    ? `${job.customerName} · ${job.outfitType}`
    : customer
      ? `${customer.name} · design samples`
      : 'Design samples for any outfit';

  const creditChip = (() => {
    if (checkingSamples && !credits) return { label: 'Opening Studio…', tone: 'muted' as const };
    if (credits) {
      const left = Math.max(0, credits.remainingToday);
      return {
        label: left === 1 ? '1 sample left today' : `${left} samples left today`,
        tone: left > 0 ? ('ok' as const) : ('warn' as const),
      };
    }
    if (creditErrorKind === 'daily_limit') return { label: '0 samples left today', tone: 'warn' as const };
    return { label: 'Studio needs internet', tone: 'warn' as const };
  })();

  const knownZeroCredits = !!credits && credits.remainingToday <= 0;
  const generateDisabled = isGenerating || previewBusy || knownZeroCredits;

  const tileWidth = Math.floor((windowWidth - Spacing.base * 2 - CardLayout.gap) / 2);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* ─── Header ─── */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            onPress={() =>
              navigation.canGoBack()
                ? navigation.goBack()
                : navigation.navigate('MainTabs')
            }
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <BackIcon size={22} color={colors.textPrimary} />
          </TouchableOpacity>
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>Tailor Studio</Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>{headerSubtitle}</Text>
          </View>
          <SparkleIcon size={22} color={colors.primary} />
        </View>
        <View
          style={[
            styles.creditChip,
            creditChip.tone === 'ok' && { backgroundColor: colors.readyLight },
            creditChip.tone === 'warn' && { backgroundColor: colors.dueSoonLight },
            creditChip.tone === 'muted' && { backgroundColor: colors.borderLight },
          ]}
          accessibilityLabel={creditChip.label}
        >
          <SvgIcon
            name={creditChip.tone === 'ok' ? 'sparkles-outline' : 'information-circle-outline'}
            size={14}
            color={
              creditChip.tone === 'ok'
                ? colors.ready
                : creditChip.tone === 'warn'
                  ? colors.dueSoon
                  : colors.textSecondary
            }
          />
          <Text
            style={[
              styles.creditChipText,
              creditChip.tone === 'ok' && { color: colors.ready },
              creditChip.tone === 'warn' && { color: colors.dueSoon },
            ]}
          >
            {creditChip.label}
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ─── Brief confirmation ─── */}
        <Card style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <SparkleIcon size={18} color={colors.primary} />
            <Text style={styles.cardTitle}>
              {job ? `Design brief for this ${job.outfitType}` : 'Design brief'}
            </Text>
          </View>
          <Text style={styles.cardHint}>
            Check the brief before generating — edit anything that is not right.
          </Text>

          <View style={styles.fieldRow}>
            <BriefField
              label="Outfit"
              value={outfitType}
              onChangeText={setOutfitType}
              placeholder="e.g. Agbada"
              styles={styles}
              colors={colors}
              isDark={isDark}
            />
            <BriefField
              label="Style"
              value={style}
              onChangeText={setStyle}
              placeholder="e.g. three-piece"
              styles={styles}
              colors={colors}
              isDark={isDark}
            />
          </View>
          {entryMode==='free' && (
            <TouchableOpacity onPress={()=>setPastJobOpen(true)} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel="Use a past job as starting point">
              <SvgIcon name="briefcase-outline" size={16} color={colors.primary} />
              <Text style={styles.secondaryBtnText}>Use a past job as starting point</Text>
            </TouchableOpacity>
          )}
          {fabricLocked ? (
            <View>
              <Text style={styles.fieldLabel}>Fabric for this job</Text>
              <View style={styles.lockedField} accessibilityLabel={`Fabric locked to this job: ${fabric||'not set'}`}>
                <SvgIcon name="lock-closed-outline" size={16} color={colors.primary} />
                <Text style={styles.lockedFieldText} numberOfLines={1}>{fabric || 'No fabric recorded on this job'}</Text>
                {hasFabricPhoto && <Text style={styles.fromPhotoChip}>From photo</Text>}
              </View>
              <Text style={styles.cardHint}>Locked to the customer's fabric for this job. You can still add a fabric photo below.</Text>
            </View>
          ) : (
            <View>
              <BriefField label="Fabric" value={fabric} onChangeText={setFabric} placeholder="e.g. lace" styles={styles} colors={colors} isDark={isDark} />
              <View style={styles.chipWrap}>
                {hasFabricPhoto && <View style={[styles.chip,styles.chipActive]}><Text style={[styles.chipText,styles.chipTextActive]}>From photo</Text></View>}
                {fabricChips.map(f=>(
                  <TouchableOpacity key={f} onPress={()=>setFabric(f)} style={[styles.chip, fabric.toLowerCase()===f.toLowerCase()&&styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Fabric ${f}`} accessibilityState={{selected:fabric.toLowerCase()===f.toLowerCase()}}>
                    <Text style={[styles.chipText, fabric.toLowerCase()===f.toLowerCase()&&styles.chipTextActive]} numberOfLines={1}>{f}</Text>
                  </TouchableOpacity>))}
              </View>
            </View>
          )}
          <Text style={styles.fieldLabel}>Colours</Text>
          <View style={styles.chipWrap}>
            {(['main','accent','extra'] as const).map(role=>(
              <TouchableOpacity key={role} onPress={()=>setColourRole(role)} style={[styles.chip, colourRole===role&&styles.chipActive]} accessibilityRole="button" accessibilityLabel={`${role} colour${colours[role]?`: ${colours[role]}`:''}`} accessibilityState={{selected:colourRole===role}}>
                <Text style={[styles.chipText, colourRole===role&&styles.chipTextActive]} numberOfLines={1}>{role==='main'?'Main':role==='accent'?'Accent':'Extra'}{colours[role]?`: ${colours[role]}`:''}</Text>
              </TouchableOpacity>))}
            {!!colours[colourRole] && (
              <TouchableOpacity onPress={()=>setColours(c=>({...c,[colourRole]:undefined}))} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Clear ${colourRole} colour`}>
                <Text style={styles.chipText}>Clear</Text>
              </TouchableOpacity>)}
          </View>
          <View style={styles.swatchWrap}>
            {COLOUR_SWATCHES.map(sw=>{
              const active=colours[colourRole]===sw.name;
              return (
                <TouchableOpacity key={sw.name} onPress={()=>setColours(c=>({...c,[colourRole]:sw.name}))} style={[styles.swatch, active&&styles.swatchActive]} accessibilityRole="button" accessibilityLabel={`${colourRole} colour ${sw.name}`} accessibilityState={{selected:active}}>
                  <View style={[styles.swatchDot,{backgroundColor:sw.hex}]} />
                  <Text style={styles.swatchText} numberOfLines={1}>{sw.name}</Text>
                </TouchableOpacity>);})}
          </View>
          <View style={styles.fieldRow}>
            <View style={{flex:1}}><BriefField label="Custom colour name" value={customColour} onChangeText={setCustomColour} placeholder="e.g. champagne gold" styles={styles} colors={colors} isDark={isDark} /></View>
            <TouchableOpacity onPress={()=>{if(customColour.trim()){setColours(c=>({...c,[colourRole]:customColour.trim()}));setCustomColour('');}}} style={styles.smallBtn} accessibilityRole="button" accessibilityLabel="Use custom colour">
              <Text style={styles.smallBtnText}>Use</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity onPress={()=>setPlacementsOpen(o=>!o)} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel="Design placement tweaks" accessibilityState={{expanded:placementsOpen}}>
            <SvgIcon name={placementsOpen?'chevron-up-outline':'chevron-down-outline'} size={16} color={colors.primary} />
            <Text style={styles.secondaryBtnText}>Where should the design sit?{placements.length?` (${placements.length})`:''}</Text>
          </TouchableOpacity>
          {placementsOpen && (
            <View>
              <Text style={styles.cardHint}>Add up to 3 design placements. The samples will follow them.</Text>
              {placements.map((pl,idx)=>(
                <View key={idx} style={styles.placementCard}>
                  <View style={styles.cardHeaderRow}>
                    <Text style={styles.cardTitle}>Placement {idx+1}</Text>
                    <TouchableOpacity onPress={()=>setPlacements(ps=>ps.filter((_,i)=>i!==idx))} hitSlop={{top:8,bottom:8,left:8,right:8}} accessibilityRole="button" accessibilityLabel={`Remove placement ${idx+1}`}>
                      <SvgIcon name="trash-outline" size={18} color={colors.textSecondary} />
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.fieldLabel}>Zone</Text>
                  <View style={styles.chipWrap}>{PLACEMENT_ZONES.map(z=>(
                    <TouchableOpacity key={z} onPress={()=>setPlacements(ps=>ps.map((x,i)=>i===idx?{...x,zone:z}:x))} style={[styles.chip,pl.zone===z&&styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Zone ${z}`} accessibilityState={{selected:pl.zone===z}}><Text style={[styles.chipText,pl.zone===z&&styles.chipTextActive]} numberOfLines={1}>{z}</Text></TouchableOpacity>))}</View>
                  <Text style={styles.fieldLabel}>Design</Text>
                  <View style={styles.chipWrap}>{PLACEMENT_MOTIFS.map(m=>(
                    <TouchableOpacity key={m} onPress={()=>setPlacements(ps=>ps.map((x,i)=>i===idx?{...x,motif:m}:x))} style={[styles.chip,pl.motif===m&&styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Design ${m}`} accessibilityState={{selected:pl.motif===m}}><Text style={[styles.chipText,pl.motif===m&&styles.chipTextActive]} numberOfLines={1}>{m}</Text></TouchableOpacity>))}</View>
                  <Text style={styles.fieldLabel}>Strength</Text>
                  <View style={styles.chipWrap}>{PLACEMENT_INTENSITIES.map(v=>(
                    <TouchableOpacity key={v} onPress={()=>setPlacements(ps=>ps.map((x,i)=>i===idx?{...x,intensity:v}:x))} style={[styles.chip,pl.intensity===v&&styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Strength ${v}`} accessibilityState={{selected:pl.intensity===v}}><Text style={[styles.chipText,pl.intensity===v&&styles.chipTextActive]} numberOfLines={1}>{v[0].toUpperCase()+v.slice(1)}</Text></TouchableOpacity>))}</View>
                </View>))}
              {placements.length<3 && (
                <TouchableOpacity onPress={()=>setPlacements(ps=>[...ps,{zone:'Front chest',motif:'Embroidery',intensity:'balanced'}])} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel="Add a design placement">
                  <SvgIcon name="add-outline" size={16} color={colors.primary} /><Text style={styles.secondaryBtnText}>Add placement</Text>
                </TouchableOpacity>)}
            </View>
          )}
          {!!liveSummary && <View style={styles.fitBox}><Text style={styles.fitLabel}>Your design so far</Text><Text style={styles.fitText}>{liveSummary}</Text></View>}
          <BriefField
            label="Occasion"
            value={occasion}
            onChangeText={setOccasion}
            placeholder="e.g. wedding guest"
            styles={styles}
            colors={colors}
            isDark={isDark}
          />

          <Text style={styles.fieldLabel}>Style mode</Text>
          <View style={styles.chipWrap}>
            {STYLE_MODES.map((mode) => {
              const isActive = styleMode === mode.key;
              return (
                <TouchableOpacity
                  key={mode.key}
                  onPress={() => setStyleMode(mode.key)}
                  style={[styles.chip, isActive && styles.chipActive]}
                  activeOpacity={Opacity.pressed}
                  accessibilityRole="button"
                  accessibilityLabel={`Style mode ${mode.label}`}
                  accessibilityState={{ selected: isActive }}
                >
                  <Text style={[styles.chipText, isActive && styles.chipTextActive]} numberOfLines={1}>
                    {mode.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {fitLanguage ? (
            <View style={styles.fitBox}>
              <Text style={styles.fitLabel}>Fit guidance from saved measurements</Text>
              <Text style={styles.fitText}>{fitLanguage}</Text>
            </View>
          ) : null}

          <Text style={styles.fieldLabel}>Notes for the design</Text>
          <TextInput
            style={[styles.input, styles.notesInput]}
            placeholder="e.g. gold embroidery on the collar, no pocket square"
            placeholderTextColor={colors.textTertiary}
            selectionColor={colors.primary}
            keyboardAppearance={isDark ? 'dark' : 'light'}
            value={notes}
            onChangeText={setNotes}
            multiline
            accessibilityLabel="Notes for the design"
          />

          <Text style={styles.privacyLine}>
            Customer name and phone number are never sent with the brief.
          </Text>

          {/* Reference photos */}
          <Text style={styles.fieldLabel}>{entryMode==='free'?'Add photos':'Reference photos (optional)'}</Text>
          <View style={styles.referenceRow}>
            {(['outfit', 'fabric'] as ReferenceRole[]).map((role) => {
              const reference = references.find((item) => item.role === role);
              const label = role === 'outfit' ? 'Outfit photo' : 'Fabric photo';
              return (
                <View key={role} style={styles.referenceSlot}>
                  {reference ? (
                    <>
                      <Image
                        source={{ uri: reference.uri }}
                        style={styles.referenceThumb}
                        resizeMode="cover"
                        accessibilityLabel={label}
                      />
                      <TouchableOpacity
                        onPress={() =>
                          setReferences((current) => current.filter((item) => item.role !== role))
                        }
                        style={styles.referenceRemove}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${label.toLowerCase()}`}
                      >
                        <SvgIcon name="close-circle" size={22} color={colors.textSecondary} />
                      </TouchableOpacity>
                      <Text style={styles.referenceLabel}>{label}</Text>
                    </>
                  ) : (
                    <TouchableOpacity
                      onPress={() => handlePickReference(role)}
                      style={styles.referenceAdd}
                      activeOpacity={Opacity.pressed}
                      accessibilityRole="button"
                      accessibilityLabel={`Add ${label.toLowerCase()}`}
                    >
                      <SvgIcon
                        name={role === 'outfit' ? 'shirt-outline' : 'color-palette-outline'}
                        size={20}
                        color={colors.primary}
                      />
                      <Text style={styles.referenceAddText}>Add {label.toLowerCase()}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })}
          </View>

          <TouchableOpacity
            onPress={handleGenerate}
            disabled={generateDisabled}
            style={[styles.generateBtn, generateDisabled && styles.btnDisabled]}
            activeOpacity={Opacity.pressed}
            accessibilityRole="button"
            accessibilityLabel="Check brief and make 4 samples"
            accessibilityState={{ disabled: generateDisabled }}
          >
            {isGenerating ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : (
              <>
                <SparkleIcon size={16} color={colors.onPrimary} />
                <Text style={styles.generateBtnText}>{previewBusy ? 'Checking your brief…' : 'Make 4 samples'}</Text>
              </>
            )}
          </TouchableOpacity>
          {isGenerating && generatingLabel ? (
            <Text style={styles.progressText}>{generatingLabel}</Text>
          ) : knownZeroCredits ? (
            <Text style={styles.progressText}>
              {formatResetTime(credits?.resetsAt)
                ? `Daily limit reached — more samples unlock at ${formatResetTime(credits?.resetsAt)}.`
                : 'Daily limit reached — more samples unlock tomorrow.'}
            </Text>
          ) : null}
        </Card>

        {/* ─── Active concept ─── */}
        {activeConcept && (
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionLabel}>
                {activeConcept.parentConceptId ? 'New version' : 'Samples'}
                {activeVersion ? ` · Version ${activeVersion}` : ''}
              </Text>
              <View style={styles.statusPill}>
                <Text style={styles.statusPillText}>
                  {STATUS_LABELS[conceptStatus(activeConcept)]}
                </Text>
              </View>
            </View>

            <View style={styles.sampleGrid}>
              {activeConcept.images.map((image, index) => {
                const isSelected = selectedImage?.id === image.id;
                return (
                  <TouchableOpacity
                    key={image.id}
                    onPress={() => handleSelectImage(activeConcept, image)}
                    style={[
                      styles.sampleTile,
                      { width: tileWidth },
                      isSelected && styles.sampleTileSelected,
                    ]}
                    activeOpacity={Opacity.pressed}
                    accessibilityRole="button"
                    accessibilityLabel={`AI design sample ${index + 1}${isSelected ? ', selected' : ''}`}
                    accessibilityState={{ selected: isSelected }}
                  >
                    <Image
                      source={{ uri: image.uri }}
                      style={styles.sampleImage}
                      resizeMode="cover"
                    />
                    <View style={styles.sampleTag}>
                      <Text style={styles.sampleTagText}>AI design sample</Text>
                    </View>
                    {isSelected && (
                      <View style={styles.sampleCheck}>
                        <SvgIcon name="checkmark" size={14} color={colors.onPrimary} />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={styles.disclaimer}>{SAMPLE_DISCLAIMER}</Text>

            {/* Selected-sample actions */}
            <View style={styles.actionGrid}>
              <ActionButton
                icon={isFavourite(activeConcept) ? 'star' : 'star-outline'}
                label={isFavourite(activeConcept) ? 'Favourited' : 'Favourite'}
                onPress={handleToggleFavourite}
                busy={actionBusy === 'favourite'}
                disabled={!!actionBusy}
                styles={styles}
                colors={colors}
              />
              <ActionButton
                icon="checkmark-circle-outline"
                label="Approve"
                onPress={handleApprove}
                busy={actionBusy === 'approve'}
                disabled={!!actionBusy || !selectedImage}
                styles={styles}
                colors={colors}
              />
              <ActionButton
                icon="download-outline"
                label="Download"
                onPress={handleDownload}
                busy={actionBusy === 'download'}
                disabled={!!actionBusy || !selectedImage}
                styles={styles}
                colors={colors}
              />
              <ActionButton
                icon="logo-whatsapp"
                label="Share"
                onPress={handleShare}
                busy={actionBusy === 'share'}
                disabled={!!actionBusy || !selectedImage}
                styles={styles}
                colors={colors}
              />
              {!jobId && (
                <ActionButton icon="briefcase-outline" label="Save to a job" onPress={()=>setSaveJobOpen(true)} busy={false} disabled={!selectedImage} styles={styles} colors={colors} />
              )}
              <ActionButton
                icon="thumbs-up-outline"
                label={feedbackGiven[activeConcept.id] === 'approved' ? 'Liked' : 'This works'}
                onPress={() => {
                  setFeedbackGiven((prev) => ({ ...prev, [activeConcept.id]: 'approved' }));
                  sendStudioFeedback('approved');
                }}
                busy={false}
                disabled={!!feedbackGiven[activeConcept.id]}
                styles={styles}
                colors={colors}
              />
              <ActionButton
                icon="thumbs-down-outline"
                label={feedbackGiven[activeConcept.id] === 'rejected' ? 'Noted' : 'Not right'}
                onPress={() => {
                  setFeedbackGiven((prev) => ({ ...prev, [activeConcept.id]: 'rejected' }));
                  sendStudioFeedback('rejected');
                }}
                busy={false}
                disabled={!!feedbackGiven[activeConcept.id]}
                styles={styles}
                colors={colors}
              />
            </View>

            {/* Status tracking */}
            <Text style={styles.fieldLabel}>Customer response</Text>
            <View style={styles.chipWrap}>
              {(['sent', 'approved', 'changes_requested'] as ConceptStatus[]).map((status) => {
                const isActive = conceptStatus(activeConcept) === status;
                // Respect the concept status state machine (e.g. a draft
                // cannot jump straight to Changes requested).
                const reachable =
                  isActive || nextConceptStatuses(conceptStatus(activeConcept)).includes(status);
                const chipDisabled = !!actionBusy || !reachable;
                return (
                  <TouchableOpacity
                    key={status}
                    onPress={() => (status === 'approved' ? handleApprove() : handleSetStatus(status))}
                    disabled={chipDisabled}
                    style={[styles.chip, isActive && styles.chipActive, !reachable && styles.btnDisabled]}
                    activeOpacity={Opacity.pressed}
                    accessibilityRole="button"
                    accessibilityLabel={`Mark ${STATUS_LABELS[status]}`}
                    accessibilityState={{ selected: isActive, disabled: chipDisabled }}
                  >
                    <Text style={[styles.chipText, isActive && styles.chipTextActive]} numberOfLines={1}>
                      {STATUS_LABELS[status]}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Fine-tune */}
            <Card style={styles.card}>
              <Text style={styles.cardTitle}>Fine-tune this sample</Text>
              <Text style={styles.cardHint}>
                Tap a chip to add that change, or type your own below. The selected sample
                is sent as the starting point for the new version.
              </Text>
              <View style={styles.chipWrap}>
                {FINE_TUNE_CHIPS.map((chip) => {
                  const isActive = editText.includes(chip.instruction.split('{value}')[0].trim());
                  return (
                    <TouchableOpacity
                      key={chip.id}
                      onPress={() => handleChipPress(chip)}
                      style={[styles.chip, isActive && styles.chipActive]}
                      activeOpacity={Opacity.pressed}
                      accessibilityRole="button"
                      accessibilityLabel={`Fine-tune ${chip.label}`}
                      accessibilityState={{ selected: isActive }}
                    >
                      <Text style={[styles.chipText, isActive && styles.chipTextActive]} numberOfLines={1}>
                        {chip.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <TextInput
                style={[styles.input, styles.notesInput]}
                placeholder="e.g. make the sleeves longer and the embroidery smaller"
                placeholderTextColor={colors.textTertiary}
                selectionColor={colors.primary}
                keyboardAppearance={isDark ? 'dark' : 'light'}
                value={editText}
                onChangeText={setEditText}
                multiline
                accessibilityLabel="Describe the change for the new version"
              />
              <TouchableOpacity
                onPress={handleFineTune}
                disabled={generateDisabled || !selectedImage}
                style={[
                  styles.secondaryBtn,
                  (generateDisabled || !selectedImage) && styles.btnDisabled,
                ]}
                activeOpacity={Opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Generate new version"
                accessibilityState={{ disabled: generateDisabled || !selectedImage }}
              >
                {isGenerating ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <>
                    <SvgIcon name="refresh-outline" size={16} color={colors.primary} />
                    <Text style={styles.secondaryBtnText}>Generate new version</Text>
                  </>
                )}
              </TouchableOpacity>
            </Card>
          </View>
        )}

        {/* ─── Version history ─── */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionLabel}>Version history</Text>
            {compareConcepts.length === 2 && (
              <TouchableOpacity
                onPress={() => setCompareOpen(true)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Compare the two selected versions"
              >
                <Text style={styles.compareLink}>Compare selected</Text>
              </TouchableOpacity>
            )}
          </View>
          {concepts.length === 0 ? (
            <Text style={styles.emptyText}>
              No samples yet. Generate your first set above and every version will be kept here.
            </Text>
          ) : (
            concepts.map((concept, index) => {
              const thumb = selectedImageOf(concept);
              const isActive = concept.id === activeConceptId;
              const inCompare = compareIds.includes(concept.id);
              const version = concepts.length - index;
              return (
                <View
                  key={concept.id}
                  style={[styles.historyRow, isActive && styles.historyRowActive]}
                >
                  <TouchableOpacity
                    onPress={() => openConcept(concept)}
                    style={styles.historyMain}
                    activeOpacity={Opacity.pressed}
                    accessibilityRole="button"
                    accessibilityLabel={`Open version ${version}, ${STATUS_LABELS[conceptStatus(concept)]}`}
                    accessibilityState={{ selected: isActive }}
                  >
                    {thumb ? (
                      <Image source={{ uri: thumb.uri }} style={styles.historyThumb} resizeMode="cover" />
                    ) : (
                      <View style={[styles.historyThumb, styles.historyThumbEmpty]}>
                        <SvgIcon name="image-outline" size={18} color={colors.textTertiary} />
                      </View>
                    )}
                    <View style={styles.historyText}>
                      <Text style={styles.historyTitle} numberOfLines={1}>
                        Version {version} · {concept.outfitType || 'Design sample'}
                      </Text>
                      <Text style={styles.historySubtitle} numberOfLines={1}>
                        {concept.parentConceptId ? 'New version of an earlier sample' : 'Original samples'}
                        {' · '}
                        {STATUS_LABELS[conceptStatus(concept)]}
                        {' · '}
                        {new Date(concept.createdAt).toLocaleDateString([], {
                          day: 'numeric', month: 'short',
                        })}
                      </Text>
                    </View>
                    {isFavourite(concept) && (
                      <SvgIcon name="star" size={16} color={colors.accent} />
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => toggleCompare(concept.id)}
                    style={[styles.compareToggle, inCompare && styles.compareToggleActive]}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel={`${inCompare ? 'Remove version' : 'Select version'} ${version} for comparison`}
                    accessibilityState={{ selected: inCompare }}
                  >
                    <Text style={[styles.compareToggleText, inCompare && styles.compareToggleTextActive]}>
                      Compare
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })
          )}
          {concepts.length > 1 && compareConcepts.length < 2 && (
            <Text style={styles.emptyText}>
              Tap Compare on two versions to view them side by side.
            </Text>
          )}
        </View>

        {!job && (
          <Text style={styles.footnote}>
            You are tinkering freely — add photos, try ideas, then save a liked design to a job or share it.
          </Text>
        )}
      </ScrollView>

            {/* ─── Brief confirmation sheet ─── */}
      <Modal
        visible={briefPreview !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setBriefPreview(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Is this the design you mean?</Text>
              <TouchableOpacity
                onPress={() => setBriefPreview(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close brief check"
              >
                <SvgIcon name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.briefPreviewText}>{briefPreview}</Text>
            <Text style={styles.cardHint}>
              Making samples uses 4 of today’s free samples. Edit the brief first if
              anything here is not right.
            </Text>
            <TouchableOpacity
              onPress={() => {
                setBriefPreview(null);
                runGeneration({});
              }}
              style={styles.generateBtn}
              activeOpacity={Opacity.pressed}
              accessibilityRole="button"
              accessibilityLabel="Yes, make 4 samples"
            >
              <SparkleIcon size={16} color={colors.onPrimary} />
              <Text style={styles.generateBtnText}>Yes, make 4 samples</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setBriefPreview(null)}
              style={styles.previewEditBtn}
              activeOpacity={Opacity.pressed}
              accessibilityRole="button"
              accessibilityLabel="Edit the brief"
            >
              <Text style={styles.previewEditBtnText}>Edit the brief</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={pastJobOpen||saveJobOpen} transparent animationType="slide" onRequestClose={()=>{setPastJobOpen(false);setSaveJobOpen(false);}}>
        <View style={styles.modalOverlay}><View style={styles.modalSheet}>
          <View style={styles.modalHeaderRow}>
            <Text style={styles.modalTitle}>{saveJobOpen?'Save design to a job':'Use a past job as starting point'}</Text>
            <TouchableOpacity onPress={()=>{setPastJobOpen(false);setSaveJobOpen(false);}} hitSlop={{top:8,bottom:8,left:8,right:8}} accessibilityRole="button" accessibilityLabel="Close job picker"><SvgIcon name="close" size={22} color={colors.textPrimary} /></TouchableOpacity>
          </View>
          <ScrollView style={{maxHeight:420}}>
            {jobs.length===0 ? <Text style={styles.emptyText}>No jobs yet. Create a job first, then come back.</Text> :
              jobs.slice(0,30).map(j=>(
                <TouchableOpacity key={j.id} onPress={()=>saveJobOpen?saveConceptToJob(j):applyPastJob(j)} style={styles.historyRow} accessibilityRole="button" accessibilityLabel={`${saveJobOpen?'Save to':'Start from'} ${j.customerName} ${j.outfitType}`}>
                  <View style={styles.historyText}>
                    <Text style={styles.historyTitle} numberOfLines={1}>{j.customerName} · {j.outfitType}</Text>
                    <Text style={styles.historySubtitle} numberOfLines={1}>{[j.fabric,j.style].filter(Boolean).join(' · ')||'No fabric recorded'}</Text>
                  </View>
                  <SvgIcon name="chevron-forward-outline" size={18} color={colors.textSecondary} />
                </TouchableOpacity>))}
          </ScrollView>
        </View></View>
      </Modal>

      {/* ─── Compare modal ─── */}
      <Modal
        visible={compareOpen && compareConcepts.length === 2}
        transparent
        animationType="slide"
        onRequestClose={() => setCompareOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Compare versions</Text>
              <TouchableOpacity
                onPress={() => setCompareOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close comparison"
              >
                <SvgIcon name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <View style={styles.compareRow}>
              {compareConcepts.map((concept) => {
                const image = selectedImageOf(concept);
                const version = concepts.length - concepts.findIndex((c) => c.id === concept.id);
                return (
                  <View key={concept.id} style={styles.compareColumn}>
                    {image ? (
                      <Image source={{ uri: image.uri }} style={styles.compareImage} resizeMode="cover" />
                    ) : (
                      <View style={[styles.compareImage, styles.historyThumbEmpty]}>
                        <SvgIcon name="image-outline" size={22} color={colors.textTertiary} />
                      </View>
                    )}
                    <Text style={styles.compareLabel} numberOfLines={2}>
                      Version {version} · {STATUS_LABELS[conceptStatus(concept)]}
                    </Text>
                    <Text style={styles.compareSubLabel} numberOfLines={1}>
                      {concept.parentConceptId ? 'New version' : 'Original'} ·{' '}
                      {new Date(concept.createdAt).toLocaleDateString([], {
                        day: 'numeric', month: 'short',
                      })}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        openConcept(concept);
                        setCompareOpen(false);
                      }}
                      style={styles.compareOpenBtn}
                      activeOpacity={Opacity.pressed}
                      accessibilityRole="button"
                      accessibilityLabel={`Open version ${version}`}
                    >
                      <Text style={styles.compareOpenBtnText} numberOfLines={1}>Open this version</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
            <Text style={styles.disclaimer}>{SAMPLE_DISCLAIMER}</Text>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

// ─── Sub-components ───────────────────────────────────────────────────────────

const BriefField: React.FC<{
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  styles: ReturnType<typeof createStyles>;
  colors: ColorPalette;
  isDark: boolean;
}> = ({ label, value, onChangeText, placeholder, styles, colors, isDark }) => (
  <View style={styles.briefField}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <TextInput
      style={styles.input}
      placeholder={placeholder}
      placeholderTextColor={colors.textTertiary}
      selectionColor={colors.primary}
      keyboardAppearance={isDark ? 'dark' : 'light'}
      value={value}
      onChangeText={onChangeText}
      autoCapitalize="words"
      accessibilityLabel={label}
    />
  </View>
);

const ActionButton: React.FC<{
  icon: string;
  label: string;
  onPress: () => void;
  busy: boolean;
  disabled: boolean;
  styles: ReturnType<typeof createStyles>;
  colors: ColorPalette;
}> = ({ icon, label, onPress, busy, disabled, styles, colors }) => (
  <TouchableOpacity
    onPress={onPress}
    disabled={disabled}
    style={[styles.actionBtn, disabled && styles.btnDisabled]}
    activeOpacity={Opacity.pressed}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled }}
  >
    {busy ? (
      <ActivityIndicator size="small" color={colors.primary} />
    ) : (
      <SvgIcon name={icon} size={18} color={colors.primary} />
    )}
    <Text style={styles.actionBtnText} numberOfLines={1}>{label}</Text>
  </TouchableOpacity>
);

// ─── Styles (theme tokens only — no hardcoded colours) ────────────────────────

const createStyles = (colors: ColorPalette, shadow: ShadowTokens) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: { paddingHorizontal: Spacing.base, paddingTop: Spacing.md, paddingBottom: Spacing.sm },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
    headerText: { flex: 1 },
    headerTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: colors.textPrimary },
    headerSubtitle: { fontSize: Typography.xs, color: colors.textSecondary, marginTop: 1 },
    creditChip: {
      flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: Spacing.xs,
      borderRadius: Radius.full, paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs,
      marginTop: Spacing.sm,
    },
    creditChipText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: colors.textSecondary },
    content: { padding: Spacing.base, paddingBottom: Spacing.xxxl },

    briefPreviewText: { fontSize: Typography.md, lineHeight: 24, color: colors.textPrimary, marginBottom: Spacing.md },
    previewEditBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.sm },
    previewEditBtnText: { color: colors.primary, fontSize: Typography.base, fontWeight: Typography.semibold },
    setupTitle: { fontSize: Typography.base, fontWeight: Typography.bold, color: colors.textPrimary, marginBottom: Spacing.xs },
    setupText: { fontSize: Typography.sm, color: colors.textSecondary, lineHeight: 20, marginBottom: Spacing.md },
    setupBtn: {
      backgroundColor: colors.primary, borderRadius: Radius.md,
      paddingVertical: Spacing.md, alignItems: 'center', ...shadow.sm,
    },
    setupBtnText: { color: colors.onPrimary, fontSize: Typography.sm, fontWeight: Typography.bold },

    card: { marginBottom: Spacing.lg },
    cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.xs },
    cardTitle: { fontSize: Typography.base, fontWeight: Typography.semibold, color: colors.textPrimary, flex: 1 },
    cardHint: { fontSize: Typography.xs, color: colors.textTertiary, lineHeight: 17, marginBottom: Spacing.md },

    fieldRow: { flexDirection: 'row', gap: Spacing.md },
    briefField: { flex: 1 },
    fieldLabel: {
      fontSize: Typography.sm, fontWeight: Typography.semibold,
      color: colors.textSecondary, marginBottom: Spacing.sm, marginTop: Spacing.sm,
    },
    input: {
      borderWidth: 1, borderColor: colors.border, borderRadius: Radius.md,
      backgroundColor: colors.inputBackground,
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm + 2,
      fontSize: Typography.base, color: colors.textPrimary,
    },
    notesInput: { minHeight: 64, textAlignVertical: 'top' },
    privacyLine: {
      fontSize: Typography.xs, color: colors.textTertiary,
      marginTop: Spacing.md, lineHeight: 17,
    },

    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginBottom: Spacing.xs },
    chip: {
      minHeight: TouchTarget.minimum, justifyContent: 'center',
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm,
      borderRadius: Radius.full, borderWidth: 1.5,
      borderColor: colors.border, backgroundColor: colors.surface,
    },
    chipActive: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
    chipText: { fontSize: Typography.sm, fontWeight: Typography.medium, color: colors.textSecondary },
    chipTextActive: { color: colors.primary, fontWeight: Typography.semibold },

    fitBox: {
      backgroundColor: colors.primaryFaint, borderRadius: Radius.md,
      padding: Spacing.md, marginTop: Spacing.sm,
    },
    fitLabel: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: colors.primary, marginBottom: 2 },
    fitText: { fontSize: Typography.sm, color: colors.textPrimary, lineHeight: 19 },

    referenceRow: { flexDirection: 'row', gap: Spacing.md, marginBottom: Spacing.md },
    referenceSlot: { flex: 1 },
    referenceThumb: { width: '100%', aspectRatio: CardLayout.mediaAspectRatio, borderRadius: Radius.md, backgroundColor: colors.borderLight },
    referenceRemove: { position: 'absolute', top: 4, right: 4 },
    referenceLabel: { fontSize: Typography.xs, lineHeight: CardLayout.subtitleLineHeight, minHeight: CardLayout.subtitleLineHeight, color: colors.textSecondary, marginTop: Spacing.xs, textAlign: 'center' },
    referenceAdd: {
      width: '100%', aspectRatio: CardLayout.mediaAspectRatio, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border,
      borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', gap: Spacing.xs,
      paddingHorizontal: Spacing.sm,
    },
    referenceAddText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: colors.primary, textAlign: 'center' },

    generateBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm,
      backgroundColor: colors.primary, paddingVertical: Spacing.md,
      borderRadius: Radius.md, marginTop: Spacing.sm, ...shadow.sm,
    },
    generateBtnText: { color: colors.onPrimary, fontSize: Typography.base, fontWeight: Typography.bold },
    secondaryBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm,
      borderWidth: 1.5, borderColor: colors.primary, paddingVertical: Spacing.md,
      borderRadius: Radius.md, marginTop: Spacing.md,
    },
    secondaryBtnText: { color: colors.primary, fontSize: Typography.base, fontWeight: Typography.semibold },
    btnDisabled: { opacity: Opacity.disabled },
    progressText: {
      fontSize: Typography.xs, color: colors.textSecondary,
      textAlign: 'center', marginTop: Spacing.sm, lineHeight: 17,
    },

    section: { marginBottom: Spacing.xl },
    sectionHeaderRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      marginBottom: Spacing.md,
    },
    sectionLabel: {
      fontSize: Typography.sm, fontWeight: Typography.semibold, color: colors.textSecondary,
      textTransform: 'uppercase', letterSpacing: 0.5,
    },
    statusPill: {
      backgroundColor: colors.primaryFaint, borderRadius: Radius.full,
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs,
    },
    statusPillText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: colors.primary },
    emptyText: { fontSize: Typography.sm, color: colors.textTertiary, lineHeight: 19, marginTop: Spacing.xs },

    sampleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: CardLayout.gap, alignItems: 'stretch' },
    sampleTile: {
      aspectRatio: CardLayout.mediaAspectRatio, borderRadius: CardLayout.radius,
      overflow: 'hidden', borderWidth: 2, borderColor: colors.border,
      backgroundColor: colors.borderLight,
    },
    sampleTileSelected: { borderColor: colors.primary },
    sampleImage: { width: '100%', height: '100%', backgroundColor: colors.borderLight },
    sampleTag: {
      position: 'absolute', left: Spacing.sm, bottom: Spacing.sm,
      backgroundColor: colors.overlay, borderRadius: Radius.full,
      paddingHorizontal: Spacing.sm, paddingVertical: 2,
    },
    sampleTagText: { fontSize: 10, fontWeight: Typography.semibold, color: colors.onPrimary },
    sampleCheck: {
      position: 'absolute', top: Spacing.sm, right: Spacing.sm,
      width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary,
      alignItems: 'center', justifyContent: 'center',
    },
    disclaimer: {
      fontSize: Typography.xs, color: colors.textTertiary,
      lineHeight: 17, marginTop: Spacing.sm, marginBottom: Spacing.md,
    },

    actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: CardLayout.gap, marginBottom: Spacing.sm, alignItems: 'stretch' },
    actionBtn: {
      flexGrow: 1, flexBasis: '45%', minHeight: 52, flexDirection: 'row', alignItems: 'center',
      justifyContent: 'center', gap: Spacing.sm, backgroundColor: colors.surface,
      borderWidth: 1, borderColor: colors.border, borderRadius: Radius.md,
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.md,
    },
    actionBtnText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: colors.textPrimary },

    historyRow: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 76,
      backgroundColor: colors.surface, borderRadius: CardLayout.radius,
      padding: CardLayout.compactPadding, marginBottom: CardLayout.gap,
      borderWidth: 1, borderColor: colors.border,
    },
    historyRowActive: { borderColor: colors.primary, borderWidth: 1.5 },
    historyMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
    historyThumb: { width: 48, height: 60, borderRadius: Radius.sm, backgroundColor: colors.borderLight },
    historyThumbEmpty: { alignItems: 'center', justifyContent: 'center' },
    historyText: { flex: 1 },
    historyTitle: { fontSize: Typography.sm, lineHeight: CardLayout.titleLineHeight, fontWeight: Typography.semibold, color: colors.textPrimary },
    historySubtitle: { fontSize: Typography.xs, lineHeight: CardLayout.subtitleLineHeight, color: colors.textSecondary, marginTop: 2 },
    compareToggle: {
      minWidth: 76, minHeight: 36, alignItems: 'center', justifyContent: 'center',
      borderWidth: 1, borderColor: colors.border, borderRadius: Radius.full,
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs,
    },
    compareToggleActive: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
    compareToggleText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: colors.textSecondary },
    compareToggleTextActive: { color: colors.primary },
    compareLink: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: colors.primary },

    lockedField:{flexDirection:'row',alignItems:'center',gap:Spacing.sm,minHeight:TouchTarget.minimum,borderWidth:1,borderColor:colors.border,borderRadius:Radius.md,backgroundColor:colors.primaryFaint,paddingHorizontal:Spacing.md,paddingVertical:Spacing.sm},
    lockedFieldText:{flex:1,fontSize:Typography.base,fontWeight:Typography.semibold,color:colors.textPrimary},
    fromPhotoChip:{fontSize:Typography.xs,fontWeight:Typography.semibold,color:colors.primary},
    swatchWrap:{flexDirection:'row',flexWrap:'wrap',gap:Spacing.sm,marginBottom:Spacing.xs},
    swatch:{flexBasis:'30%',flexGrow:1,minHeight:52,flexDirection:'row',alignItems:'center',gap:Spacing.sm,borderWidth:1,borderColor:colors.border,borderRadius:Radius.md,backgroundColor:colors.surface,paddingHorizontal:Spacing.sm,paddingVertical:Spacing.sm},
    swatchActive:{borderColor:colors.primary,borderWidth:2,backgroundColor:colors.primaryFaint},
    swatchDot:{width:24,height:24,borderRadius:12,borderWidth:1,borderColor:colors.border},
    swatchText:{flex:1,fontSize:Typography.xs,fontWeight:Typography.semibold,color:colors.textPrimary},
    smallBtn:{alignSelf:'flex-end',minHeight:TouchTarget.minimum,justifyContent:'center',borderWidth:1.5,borderColor:colors.primary,borderRadius:Radius.md,paddingHorizontal:Spacing.lg,marginBottom:Spacing.xs},
    smallBtnText:{color:colors.primary,fontWeight:Typography.semibold},
    placementCard:{borderWidth:1,borderColor:colors.border,borderRadius:CardLayout.radius,padding:CardLayout.padding,marginBottom:CardLayout.gap,backgroundColor:colors.surface},
    footnote: {
      fontSize: Typography.xs, color: colors.textTertiary, textAlign: 'center',
      paddingHorizontal: Spacing.lg, lineHeight: 17,
    },

    modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    modalSheet: {
      backgroundColor: colors.background, borderTopLeftRadius: Radius.xl,
      borderTopRightRadius: Radius.xl, padding: Spacing.base, paddingBottom: Spacing.xxl,
    },
    modalHeaderRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      marginBottom: Spacing.md,
    },
    modalTitle: { fontSize: Typography.lg, fontWeight: Typography.bold, color: colors.textPrimary },
    // Harmonized compare cards: equal width (flex 1), equal height (row
    // stretch + fixed-aspect media + reserved text slots), identical
    // padding/radius, action button pinned to a shared baseline.
    compareRow: { flexDirection: 'row', gap: CardLayout.gap, alignItems: 'stretch' },
    compareColumn: {
      flex: 1, alignSelf: 'stretch', flexDirection: 'column',
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderLight,
      borderRadius: CardLayout.radius, padding: CardLayout.compactPadding,
    },
    compareImage: {
      width: '100%', aspectRatio: CardLayout.mediaAspectRatio, borderRadius: Radius.md,
      backgroundColor: colors.borderLight,
    },
    compareLabel: {
      fontSize: Typography.sm, lineHeight: CardLayout.titleLineHeight,
      minHeight: CardLayout.titleLineHeight * 2, fontWeight: Typography.semibold,
      color: colors.textPrimary, marginTop: Spacing.sm,
    },
    compareSubLabel: {
      fontSize: Typography.xs, lineHeight: CardLayout.subtitleLineHeight,
      minHeight: CardLayout.subtitleLineHeight, color: colors.textSecondary, marginTop: 2, marginBottom: Spacing.sm,
    },
    compareOpenBtn: {
      minHeight: CardLayout.actionMinHeight, justifyContent: 'center',
      borderWidth: 1.5, borderColor: colors.primary, borderRadius: Radius.md,
      paddingHorizontal: Spacing.sm, paddingVertical: Spacing.sm, alignItems: 'center',
      marginTop: 'auto',
    },
    compareOpenBtnText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: colors.primary },
  });

export default TailorStudioScreen;
