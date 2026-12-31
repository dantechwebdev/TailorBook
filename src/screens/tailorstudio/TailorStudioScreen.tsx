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
import { useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import {
  Typography, Spacing, Radius, Opacity, ColorPalette, ShadowTokens, CardLayout, TouchTarget, ScreenLayout, OUTFIT_TYPES,
} from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useStore } from '../../context/store';
import { SparkleIcon, SvgIcon } from '../../components/common/Icons';
import { ScreenHeader, OptionsMenu, OptionsSheet, CollapsibleSection, OptionAction, PrimaryBar } from '../../components/common/OptionsMenu';
import { BottomSheet } from '../../components/common/BottomSheet';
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
  PLACEMENT_INTENSITIES, briefSummaryLine, uniqueFabrics, placementText,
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
  // Brief is a calm list of option rows; one decision opens at a time.
  const [briefSheet, setBriefSheet] = useState<
    null | 'outfit' | 'style' | 'fabric' | 'colours' | 'placement' | 'occasion' | 'photos' | 'notes' | 'fit'
  >(null);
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
  const [sampleMenuOpen, setSampleMenuOpen] = useState(false);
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

  // Every secondary sample action lives in one menu (section ⋯, header ⋯,
  // or long-press a sample). Approve is the only standing action.
  const sampleActions: OptionAction[] = activeConcept ? [
    { label: isFavourite(activeConcept) ? 'Remove favourite' : 'Favourite', icon: isFavourite(activeConcept) ? 'star' : 'star-outline', disabled: !!actionBusy, onPress: handleToggleFavourite },
    { label: 'Share on WhatsApp', hint: 'Send the selected sample to the customer', icon: 'logo-whatsapp', disabled: !!actionBusy || !selectedImage, onPress: handleShare },
    { label: 'Download sample', icon: 'download-outline', disabled: !!actionBusy || !selectedImage, onPress: handleDownload },
    ...(!jobId ? [{ label: 'Save to a job', icon: 'briefcase-outline', disabled: !selectedImage, onPress: () => setSaveJobOpen(true) }] : []),
    { label: feedbackGiven[activeConcept.id] === 'approved' ? 'Liked — thanks' : 'This works', hint: 'Tell Studio this direction is right', icon: 'thumbs-up-outline', disabled: !!feedbackGiven[activeConcept.id], onPress: () => { setFeedbackGiven((prev) => ({ ...prev, [activeConcept.id]: 'approved' })); sendStudioFeedback('approved'); } },
    { label: feedbackGiven[activeConcept.id] === 'rejected' ? 'Noted — thanks' : 'Not right', hint: 'Tell Studio this direction missed', icon: 'thumbs-down-outline', disabled: !!feedbackGiven[activeConcept.id], onPress: () => { setFeedbackGiven((prev) => ({ ...prev, [activeConcept.id]: 'rejected' })); sendStudioFeedback('rejected'); } },
  ] : [];

  const tileWidth = Math.floor((windowWidth - ScreenLayout.gutter * 2 - CardLayout.gap) / 2);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Design Studio"
        subtitle={headerSubtitle}
        onBack={() => navigation.canGoBack() ? navigation.goBack() : navigation.navigate('MainTabs')}
        backLabel="Back"
        menuTitle="Design Studio"
        menuActions={[
          ...(entryMode === 'free' ? [{ label: 'Use a past job as starting point', icon: 'briefcase-outline', onPress: () => setPastJobOpen(true) }] : []),
          ...sampleActions,
          ...(compareConcepts.length === 2 ? [{ label: 'Compare selected versions', icon: 'layers-outline', onPress: () => setCompareOpen(true) }] : []),
          { label: 'Go home', icon: 'list-outline', onPress: () => navigation.navigate('MainTabs') },
        ]}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ─── Brief: calm summary + one option row per decision ─── */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>
            {job ? `Brief for this ${job.outfitType}` : 'Brief'}
          </Text>
          <Text style={styles.briefSummary} accessibilityLabel={`Your design so far: ${liveSummary || 'not started yet'}`}>
            {liveSummary || 'Tap an option below to shape your design.'}
          </Text>
          <View style={styles.samplesChip} accessibilityLabel={creditChip.label}>
            <SvgIcon name="sparkles-outline" size={14} color={colors.primary} />
            <Text style={styles.samplesChipText}>{creditChip.label}</Text>
          </View>

          <View style={styles.optionList}>
            <BriefOptionRow
              icon="shirt-outline"
              label="Outfit"
              value={outfitType || 'Choose outfit'}
              muted={!outfitType}
              onPress={() => setBriefSheet('outfit')}
              styles={styles}
              colors={colors}
            />
            <BriefOptionRow
              icon="sparkles-outline"
              label="Style"
              value={[style, STYLE_MODES.find((m) => m.key === styleMode)?.label].filter(Boolean).join(' · ')}
              onPress={() => setBriefSheet('style')}
              styles={styles}
              colors={colors}
            />
            {fabricLocked ? (
              <BriefOptionRow
                icon="lock-closed-outline"
                label="Fabric for this job"
                value={[fabric || 'No fabric recorded on this job', hasFabricPhoto ? 'From photo' : null, 'Locked to the customer’s fabric'].filter(Boolean).join(' · ')}
                locked
                styles={styles}
                colors={colors}
              />
            ) : (
              <BriefOptionRow
                icon="layers-outline"
                label="Fabric"
                value={[fabric || 'Choose fabric', hasFabricPhoto ? 'From photo' : null].filter(Boolean).join(' · ')}
                muted={!fabric && !hasFabricPhoto}
                onPress={() => setBriefSheet('fabric')}
                styles={styles}
                colors={colors}
              />
            )}
            <BriefOptionRow
              icon="color-palette-outline"
              label="Colours"
              value={
                [colours.main, colours.accent, colours.extra].filter(Boolean).join(' + ') ||
                colour ||
                'Choose colours'
              }
              muted={!colours.main && !colours.accent && !colours.extra && !colour}
              colourDots={[colours.main, colours.accent, colours.extra]
                .filter(Boolean)
                .map((name) => COLOUR_SWATCHES.find((sw) => sw.name === name)?.hex)
                .filter(Boolean) as string[]}
              onPress={() => setBriefSheet('colours')}
              styles={styles}
              colors={colors}
            />
            <BriefOptionRow
              icon="pin-outline"
              label="Design placement"
              value={placements.length ? placements.map(placementText).join(' · ') : 'None yet'}
              muted={!placements.length}
              onPress={() => setBriefSheet('placement')}
              styles={styles}
              colors={colors}
            />
            <BriefOptionRow
              icon="calendar-outline"
              label="Occasion"
              value={occasion || 'Add occasion'}
              muted={!occasion}
              onPress={() => setBriefSheet('occasion')}
              styles={styles}
              colors={colors}
            />
            <BriefOptionRow
              icon="image-outline"
              label="Photos"
              value={
                references.length
                  ? references.map((r) => (r.role === 'fabric' ? 'Fabric photo' : 'Outfit photo')).join(' · ')
                  : 'Add photos'
              }
              muted={!references.length}
              photoUris={references.map((r) => r.uri)}
              onPress={() => setBriefSheet('photos')}
              styles={styles}
              colors={colors}
            />
            <BriefOptionRow
              icon="create-outline"
              label="Notes"
              value={notes.trim() || 'Add a note'}
              muted={!notes.trim()}
              onPress={() => setBriefSheet('notes')}
              styles={styles}
              colors={colors}
            />
            <BriefOptionRow
              icon="ruler-outline"
              label="Fit guidance"
              value={fitLanguage || 'No saved measurements yet'}
              muted={!fitLanguage}
              onPress={() => setBriefSheet('fit')}
              styles={styles}
              colors={colors}
              last
            />
          </View>

          <Text style={styles.privacyLine}>
            Customer name and phone number are never sent with the brief.
          </Text>
        </View>

        {/* ─── Active concept ─── */}
        {activeConcept && (
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionLabel}>
                {activeConcept.parentConceptId ? 'New version' : 'Samples'}
                {activeVersion ? ` · Version ${activeVersion}` : ''}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.sm }}>
                <View style={styles.statusPill}>
                  <Text style={styles.statusPillText}>
                    {STATUS_LABELS[conceptStatus(activeConcept)]}
                  </Text>
                </View>
                <OptionsMenu
                  title="Sample options"
                  accessibilityLabel="More options for this sample"
                  actions={sampleActions}
                  style={{ marginRight: -Spacing.sm }}
                />
              </View>
            </View>

            <View style={styles.sampleGrid}>
              {activeConcept.images.map((image, index) => {
                const isSelected = selectedImage?.id === image.id;
                return (
                  <TouchableOpacity
                    key={image.id}
                    onPress={() => handleSelectImage(activeConcept, image)}
                    onLongPress={() => { handleSelectImage(activeConcept, image); setSampleMenuOpen(true); }}
                    accessibilityHint="Long press for sample options"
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

            {/* One standing action; the rest live behind ⋯ / long-press */}
            {conceptStatus(activeConcept) === 'approved' ? (
              <TouchableOpacity
                onPress={handleShare}
                disabled={!!actionBusy || !selectedImage}
                style={[styles.generateBtn, (!!actionBusy || !selectedImage) && styles.btnDisabled]}
                activeOpacity={Opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Share approved sample on WhatsApp"
                accessibilityState={{ disabled: !!actionBusy || !selectedImage }}
              >
                {actionBusy === 'share' ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <>
                    <SvgIcon name="logo-whatsapp" size={18} color={colors.onPrimary} />
                    <Text style={styles.generateBtnText}>Share approved sample</Text>
                  </>
                )}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={handleApprove}
                disabled={!!actionBusy || !selectedImage}
                style={[styles.generateBtn, (!!actionBusy || !selectedImage) && styles.btnDisabled]}
                activeOpacity={Opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Approve selected sample"
                accessibilityState={{ disabled: !!actionBusy || !selectedImage }}
              >
                {actionBusy === 'approve' ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <>
                    <SvgIcon name="checkmark-circle-outline" size={18} color={colors.onPrimary} />
                    <Text style={styles.generateBtnText}>Approve this sample</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
            <Text style={styles.progressText}>
              Favourite, share, download and feedback are in the sample options (⋯).
            </Text>

            <CollapsibleSection
              title="Customer response"
              subtitle={STATUS_LABELS[conceptStatus(activeConcept)]}
              icon="chat-outline"
              style={{ marginTop: Spacing.lg }}
            >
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
            </CollapsibleSection>

            {/* Fine-tune */}
            <CollapsibleSection
              title="Fine-tune this sample"
              subtitle="Change one thing, make a new version"
              icon="create-outline"
              style={{ marginTop: Spacing.lg }}
            >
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
                  styles.generateBtn,
                  (generateDisabled || !selectedImage) && styles.btnDisabled,
                ]}
                activeOpacity={Opacity.pressed}
                accessibilityRole="button"
                accessibilityLabel="Generate new version"
                accessibilityState={{ disabled: generateDisabled || !selectedImage }}
              >
                {isGenerating ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <>
                    <SvgIcon name="refresh-outline" size={18} color={colors.onPrimary} />
                    <Text style={styles.generateBtnText}>Make new version</Text>
                  </>
                )}
              </TouchableOpacity>
            </CollapsibleSection>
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
                style={{ minHeight: 44, justifyContent: 'center' }}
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
                  {inCompare ? (
                    <SvgIcon name="checkmark-circle" size={20} color={colors.primary} />
                  ) : null}
                  <OptionsMenu
                    title={`Version ${version}`}
                    accessibilityLabel={`Options for version ${version}`}
                    actions={[
                      { label: 'Open this version', icon: 'image-outline', onPress: () => openConcept(concept) },
                      { label: inCompare ? 'Remove from comparison' : 'Select for comparison', hint: 'Pick two versions to see side by side', icon: 'layers-outline', selected: inCompare, onPress: () => toggleCompare(concept.id) },
                      ...(compareConcepts.length === 2 ? [{ label: 'Compare selected versions', icon: 'eye-outline', onPress: () => setCompareOpen(true) }] : []),
                    ]}
                  />
                </View>
              );
            })
          )}
          {concepts.length > 1 && compareConcepts.length < 2 && (
            <Text style={styles.emptyText}>
              Use a version's options (⋯) to pick two versions to view side by side.
            </Text>
          )}
        </View>

        {!job && (
          <Text style={styles.footnote}>
            You are tinkering freely — add photos, try ideas, then save a liked design to a job or share it.
          </Text>
        )}
      </ScrollView>

      <PrimaryBar
        label={previewBusy ? 'Checking your brief…' : 'Make 4 samples'}
        onPress={handleGenerate}
        disabled={generateDisabled}
        loading={isGenerating}
        icon="sparkles-outline"
        caption={
          isGenerating && generatingLabel
            ? generatingLabel
            : knownZeroCredits
              ? (formatResetTime(credits?.resetsAt)
                  ? `Daily limit reached — more samples unlock at ${formatResetTime(credits?.resetsAt)}.`
                  : 'Daily limit reached — more samples unlock tomorrow.')
              : undefined
        }
      />

      {/* ─── Brief option sheets: one decision at a time ─── */}
      <BottomSheet visible={briefSheet !== null} onClose={() => setBriefSheet(null)} maxHeightRatio={0.88}>
        {briefSheet === 'outfit' && (
          <View>
            <Text style={styles.sheetTitle}>Outfit</Text>
            <Text style={styles.cardHint}>Pick the outfit, or type your own below.</Text>
            <View style={styles.chipWrap}>
              {OUTFIT_TYPES.map((type) => {
                const active = outfitType.toLowerCase() === type.toLowerCase();
                return (
                  <TouchableOpacity key={type} onPress={() => setOutfitType(type)} style={[styles.chip, active && styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Outfit ${type}`} accessibilityState={{ selected: active }}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{type}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <BriefField label="Or type the outfit" value={outfitType} onChangeText={setOutfitType} placeholder="e.g. Agbada" styles={styles} colors={colors} isDark={isDark} />
          </View>
        )}

        {briefSheet === 'style' && (
          <View>
            <Text style={styles.sheetTitle}>Style</Text>
            <BriefField label="Style detail" value={style} onChangeText={setStyle} placeholder="e.g. three-piece" styles={styles} colors={colors} isDark={isDark} />
            <Text style={styles.fieldLabel}>Style mood</Text>
            <View style={styles.chipWrap}>
              {STYLE_MODES.map((mode) => {
                const active = styleMode === mode.key;
                return (
                  <TouchableOpacity key={mode.key} onPress={() => setStyleMode(mode.key)} style={[styles.chip, active && styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Style mode ${mode.label}`} accessibilityState={{ selected: active }}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{mode.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {briefSheet === 'fabric' && !fabricLocked && (
          <View>
            <Text style={styles.sheetTitle}>Fabric</Text>
            {hasFabricPhoto ? <Text style={styles.cardHint}>A fabric photo is attached, so the photo guides the pattern.</Text> : null}
            <BriefField label="Fabric" value={fabric} onChangeText={setFabric} placeholder="e.g. lace" styles={styles} colors={colors} isDark={isDark} />
            <Text style={styles.fieldLabel}>Fabrics you have used</Text>
            <View style={styles.chipWrap}>
              {fabricChips.map((f) => {
                const active = fabric.toLowerCase() === f.toLowerCase();
                return (
                  <TouchableOpacity key={f} onPress={() => setFabric(f)} style={[styles.chip, active && styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Fabric ${f}`} accessibilityState={{ selected: active }}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{f}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {briefSheet === 'colours' && (
          <View>
            <Text style={styles.sheetTitle}>Colours</Text>
            <Text style={styles.cardHint}>Choose a main colour, then an accent for embroidery and trims. Extra is optional.</Text>
            <View style={styles.chipWrap}>
              {(['main', 'accent', 'extra'] as const).map((role) => (
                <TouchableOpacity key={role} onPress={() => setColourRole(role)} style={[styles.chip, colourRole === role && styles.chipActive]} accessibilityRole="button" accessibilityLabel={`${role} colour${colours[role] ? `: ${colours[role]}` : ''}`} accessibilityState={{ selected: colourRole === role }}>
                  <Text style={[styles.chipText, colourRole === role && styles.chipTextActive]}>
                    {role === 'main' ? 'Main' : role === 'accent' ? 'Accent' : 'Extra'}{colours[role] ? `: ${colours[role]}` : ''}
                  </Text>
                </TouchableOpacity>
              ))}
              {!!colours[colourRole] && (
                <TouchableOpacity onPress={() => setColours((c) => ({ ...c, [colourRole]: undefined }))} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Clear ${colourRole} colour`}>
                  <Text style={styles.chipText}>Clear</Text>
                </TouchableOpacity>
              )}
            </View>
            <View style={styles.swatchWrap}>
              {COLOUR_SWATCHES.map((sw) => {
                const active = colours[colourRole] === sw.name;
                return (
                  <TouchableOpacity key={sw.name} onPress={() => setColours((c) => ({ ...c, [colourRole]: sw.name }))} style={[styles.swatch, active && styles.swatchActive]} accessibilityRole="button" accessibilityLabel={`${colourRole} colour ${sw.name}`} accessibilityState={{ selected: active }}>
                    <View style={[styles.swatchDot, { backgroundColor: sw.hex }]} />
                    <Text style={styles.swatchText}>{sw.name}</Text>
                    {active ? <SvgIcon name="checkmark" size={16} color={colors.primary} /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.fieldRow}>
              <View style={{ flex: 1 }}>
                <BriefField label="Custom colour name" value={customColour} onChangeText={setCustomColour} placeholder="e.g. champagne gold" styles={styles} colors={colors} isDark={isDark} />
              </View>
              <TouchableOpacity onPress={() => { if (customColour.trim()) { setColours((c) => ({ ...c, [colourRole]: customColour.trim() })); setCustomColour(''); } }} style={styles.smallBtn} accessibilityRole="button" accessibilityLabel="Use custom colour">
                <Text style={styles.smallBtnText}>Use</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {briefSheet === 'placement' && (
          <View>
            <Text style={styles.sheetTitle}>Where should the design sit?</Text>
            <Text style={styles.cardHint}>Add up to 3 design placements. The samples will follow them.</Text>
            {placements.length === 0 ? (
              <Text style={styles.emptyText}>No placement yet — the design will spread naturally.</Text>
            ) : null}
            {placements.map((pl, idx) => (
              <View key={idx} style={styles.placementCard}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.cardTitle}>Placement {idx + 1}</Text>
                  <TouchableOpacity onPress={() => setPlacements((ps) => ps.filter((_, i) => i !== idx))} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={`Remove placement ${idx + 1}`}>
                    <SvgIcon name="trash-outline" size={18} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
                <Text style={styles.fieldLabel}>Zone</Text>
                <View style={styles.chipWrap}>{PLACEMENT_ZONES.map((z) => (
                  <TouchableOpacity key={z} onPress={() => setPlacements((ps) => ps.map((x, i) => (i === idx ? { ...x, zone: z } : x)))} style={[styles.chip, pl.zone === z && styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Zone ${z}`} accessibilityState={{ selected: pl.zone === z }}><Text style={[styles.chipText, pl.zone === z && styles.chipTextActive]}>{z}</Text></TouchableOpacity>))}</View>
                <Text style={styles.fieldLabel}>Design</Text>
                <View style={styles.chipWrap}>{PLACEMENT_MOTIFS.map((m) => (
                  <TouchableOpacity key={m} onPress={() => setPlacements((ps) => ps.map((x, i) => (i === idx ? { ...x, motif: m } : x)))} style={[styles.chip, pl.motif === m && styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Design ${m}`} accessibilityState={{ selected: pl.motif === m }}><Text style={[styles.chipText, pl.motif === m && styles.chipTextActive]}>{m}</Text></TouchableOpacity>))}</View>
                <Text style={styles.fieldLabel}>Strength</Text>
                <View style={styles.chipWrap}>{PLACEMENT_INTENSITIES.map((v) => (
                  <TouchableOpacity key={v} onPress={() => setPlacements((ps) => ps.map((x, i) => (i === idx ? { ...x, intensity: v } : x)))} style={[styles.chip, pl.intensity === v && styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Strength ${v}`} accessibilityState={{ selected: pl.intensity === v }}><Text style={[styles.chipText, pl.intensity === v && styles.chipTextActive]}>{v[0].toUpperCase() + v.slice(1)}</Text></TouchableOpacity>))}</View>
              </View>
            ))}
            {placements.length < 3 && (
              <TouchableOpacity onPress={() => setPlacements((ps) => [...ps, { zone: 'Front chest', motif: 'Embroidery', intensity: 'balanced' }])} style={styles.secondaryBtn} accessibilityRole="button" accessibilityLabel="Add a design placement">
                <SvgIcon name="add-outline" size={16} color={colors.primary} /><Text style={styles.secondaryBtnText}>Add placement</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {briefSheet === 'occasion' && (
          <View>
            <Text style={styles.sheetTitle}>Occasion</Text>
            <View style={styles.chipWrap}>
              {['Wedding', 'Owambe party', 'Church', 'Office', 'Naming ceremony', 'Casual', 'Photoshoot'].map((occ) => {
                const active = occasion.toLowerCase() === occ.toLowerCase();
                return (
                  <TouchableOpacity key={occ} onPress={() => setOccasion(active ? '' : occ)} style={[styles.chip, active && styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Occasion ${occ}`} accessibilityState={{ selected: active }}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{occ}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <BriefField label="Or type the occasion" value={occasion} onChangeText={setOccasion} placeholder="e.g. wedding guest" styles={styles} colors={colors} isDark={isDark} />
          </View>
        )}

        {briefSheet === 'photos' && (
          <View>
            <Text style={styles.sheetTitle}>{entryMode === 'free' ? 'Add photos' : 'Reference photos'}</Text>
            <Text style={styles.cardHint}>A fabric photo keeps the real pattern. An outfit photo shows the style to follow.</Text>
            <View style={styles.referenceRow}>
              {(['outfit', 'fabric'] as ReferenceRole[]).map((role) => {
                const reference = references.find((item) => item.role === role);
                const label = role === 'outfit' ? 'Outfit photo' : 'Fabric photo';
                return (
                  <View key={role} style={styles.referenceSlot}>
                    {reference ? (
                      <>
                        <Image source={{ uri: reference.uri }} style={styles.referenceThumb} resizeMode="cover" accessibilityLabel={label} />
                        <TouchableOpacity onPress={() => setReferences((current) => current.filter((item) => item.role !== role))} style={styles.referenceRemove} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={`Remove ${label.toLowerCase()}`}>
                          <SvgIcon name="close-circle" size={22} color={colors.textSecondary} />
                        </TouchableOpacity>
                        <Text style={styles.referenceLabel}>{label}</Text>
                      </>
                    ) : (
                      <TouchableOpacity onPress={() => handlePickReference(role)} style={styles.referenceAdd} activeOpacity={Opacity.pressed} accessibilityRole="button" accessibilityLabel={`Add ${label.toLowerCase()}`}>
                        <SvgIcon name={role === 'outfit' ? 'shirt-outline' : 'color-palette-outline'} size={20} color={colors.primary} />
                        <Text style={styles.referenceAddText}>Add {label.toLowerCase()}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {briefSheet === 'notes' && (
          <View>
            <Text style={styles.sheetTitle}>Notes for the design</Text>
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
            <Text style={styles.privacyLine}>Customer name and phone number are never sent with the brief.</Text>
          </View>
        )}

        {briefSheet === 'fit' && (
          <View>
            <Text style={styles.sheetTitle}>Fit guidance</Text>
            {fitLanguage ? (
              <>
                <Text style={styles.cardHint}>This shape guidance comes from saved measurements. Raw numbers are never sent.</Text>
                <View style={styles.fitBox}>
                  <Text style={styles.fitLabel}>Sent with the brief</Text>
                  <Text style={styles.fitText}>{fitLanguage}</Text>
                </View>
              </>
            ) : (
              <Text style={styles.emptyText}>No saved measurements for this customer yet, so no fit guidance is sent. Add measurements on the customer record and it will appear here.</Text>
            )}
          </View>
        )}

        <TouchableOpacity
          onPress={() => setBriefSheet(null)}
          style={styles.sheetDoneBtn}
          activeOpacity={Opacity.pressed}
          accessibilityRole="button"
          accessibilityLabel="Done with this option"
        >
          <Text style={styles.generateBtnText}>Done</Text>
        </TouchableOpacity>
      </BottomSheet>

      <OptionsSheet
        visible={sampleMenuOpen}
        onClose={() => setSampleMenuOpen(false)}
        title="Sample options"
        actions={sampleActions}
      />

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

/**
 * One brief decision as a calm option row: icon, label, current value,
 * chevron. Tapping opens that decision's bottom sheet — the brief screen
 * itself holds no chip walls, swatch grids or text fields.
 */
const BriefOptionRow: React.FC<{
  icon: string;
  label: string;
  value: string;
  muted?: boolean;
  locked?: boolean;
  last?: boolean;
  colourDots?: string[];
  photoUris?: string[];
  onPress?: () => void;
  styles: ReturnType<typeof createStyles>;
  colors: ColorPalette;
}> = ({ icon, label, value, muted, locked, last, colourDots, photoUris, onPress, styles, colors }) => {
  const content = (
    <>
      <View style={styles.optionIcon}>
        <SvgIcon name={icon} size={20} color={colors.primary} />
      </View>
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{label}</Text>
        <View style={styles.optionValueRow}>
          {colourDots && colourDots.length > 0 ? (
            <View style={styles.optionDots}>
              {colourDots.map((hex, i) => (
                <View key={`${hex}-${i}`} style={[styles.optionDot, { backgroundColor: hex }]} />
              ))}
            </View>
          ) : null}
          {photoUris && photoUris.length > 0 ? (
            <View style={styles.optionDots}>
              {photoUris.map((uri) => (
                <Image key={uri} source={{ uri }} style={styles.optionThumb} resizeMode="cover" />
              ))}
            </View>
          ) : null}
          <Text
            style={[styles.optionValue, muted && styles.optionValueMuted]}
            numberOfLines={2}
          >
            {value}
          </Text>
        </View>
      </View>
      {locked ? (
        <SvgIcon name="lock-closed-outline" size={18} color={colors.textTertiary} />
      ) : (
        <SvgIcon name="chevron-forward-outline" size={18} color={colors.textTertiary} />
      )}
    </>
  );
  if (locked || !onPress) {
    return (
      <View
        style={[styles.optionRow, last && styles.optionRowLast]}
        accessibilityLabel={`${label}: ${value}`}
      >
        {content}
      </View>
    );
  }
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.optionRow, last && styles.optionRowLast]}
      activeOpacity={Opacity.pressed}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}. Tap to change.`}
    >
      {content}
    </TouchableOpacity>
  );
};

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

// ─── Styles (theme tokens only — no hardcoded colours) ────────────────────────

const createStyles = (colors: ColorPalette, shadow: ShadowTokens) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: { paddingHorizontal: Spacing.base, paddingTop: Spacing.md, paddingBottom: Spacing.sm },
    headerSubtitle: { fontSize: Typography.xs, color: colors.textSecondary, marginTop: 1 },
    creditChip: {
      flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: Spacing.xs,
      borderRadius: Radius.full, paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs,
      marginTop: Spacing.sm,
    },
    content: { paddingHorizontal: ScreenLayout.gutter, paddingBottom: Spacing.xxxl },

    // Brief option rows — one decision per row, sheets hold the controls.
    briefSummary: {
      fontSize: Typography.lg, lineHeight: 26, fontWeight: Typography.semibold,
      color: colors.textPrimary, marginTop: Spacing.sm,
    },
    samplesChip: {
      flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: Spacing.xs,
      backgroundColor: colors.primaryFaint, borderRadius: Radius.full,
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs, marginTop: Spacing.md,
    },
    samplesChipText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: colors.primary },
    optionList: { marginTop: Spacing.lg },
    optionRow: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.md,
      minHeight: 64, paddingVertical: Spacing.md,
      borderBottomWidth: 1, borderBottomColor: colors.borderLight,
    },
    optionRowLast: { borderBottomWidth: 0 },
    optionIcon: {
      width: 40, height: 40, borderRadius: Radius.full,
      alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryFaint,
    },
    optionText: { flex: 1 },
    optionLabel: { fontSize: Typography.base, fontWeight: Typography.semibold, color: colors.textPrimary, lineHeight: 20 },
    optionValueRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: 2 },
    optionValue: { flex: 1, fontSize: Typography.sm, color: colors.textSecondary, lineHeight: 18 },
    optionValueMuted: { color: colors.textTertiary },
    optionDots: { flexDirection: 'row', gap: 4 },
    optionDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
    optionThumb: { width: 24, height: 24, borderRadius: Radius.sm, backgroundColor: colors.borderLight },
    sheetTitle: {
      fontSize: Typography.lg, fontWeight: Typography.bold,
      color: colors.textPrimary, marginBottom: Spacing.sm,
    },
    sheetDoneBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.primary, minHeight: ScreenLayout.primaryMinHeight,
      borderRadius: Radius.lg, marginTop: Spacing.lg, ...shadow.sm,
    },

    briefPreviewText: { fontSize: Typography.md, lineHeight: 24, color: colors.textPrimary, marginBottom: Spacing.md },
    previewEditBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.sm },
    previewEditBtnText: { color: colors.primary, fontSize: Typography.base, fontWeight: Typography.semibold },

    cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.xs },
    cardTitle: { fontSize: Typography.base, fontWeight: Typography.semibold, color: colors.textPrimary, flex: 1 },
    cardHint: { fontSize: Typography.sm, color: colors.textSecondary, lineHeight: 20, marginBottom: Spacing.md },

    fieldRow: { flexDirection: 'row', gap: Spacing.md },
    briefField: { flex: 1 },
    fieldLabel: {
      fontSize: Typography.sm, fontWeight: Typography.semibold,
      color: colors.textSecondary, marginBottom: Spacing.sm, marginTop: Spacing.sm,
    },
    input: {
      borderRadius: Radius.lg,
      backgroundColor: colors.inputBackground,
      paddingHorizontal: Spacing.base, minHeight: 52,
      paddingVertical: Spacing.md,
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
      borderRadius: Radius.full, backgroundColor: colors.surface,
    },
    chipActive: { backgroundColor: colors.primary },
    chipText: { fontSize: Typography.sm, fontWeight: Typography.medium, color: colors.textSecondary },
    chipTextActive: { color: colors.onPrimary, fontWeight: Typography.bold },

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
      backgroundColor: colors.primary, minHeight: ScreenLayout.primaryMinHeight,
      borderRadius: Radius.lg, marginTop: Spacing.lg, ...shadow.sm,
    },
    generateBtnText: { color: colors.onPrimary, fontSize: Typography.base, fontWeight: Typography.bold },
    secondaryBtn: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
      minHeight: 48, paddingVertical: Spacing.sm, marginTop: Spacing.sm,
    },
    secondaryBtnText: { color: colors.primary, fontSize: Typography.base, fontWeight: Typography.semibold },
    btnDisabled: { opacity: Opacity.disabled },
    progressText: {
      fontSize: Typography.xs, color: colors.textSecondary,
      textAlign: 'center', marginTop: Spacing.sm, lineHeight: 17,
    },

    section: { marginBottom: ScreenLayout.sectionGap },
    sectionHeaderRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      marginBottom: Spacing.md,
    },
    sectionLabel: {
      fontSize: Typography.sm, fontWeight: Typography.bold, color: colors.textTertiary,
      textTransform: 'uppercase', letterSpacing: 0.8,
    },
    statusPill: {
      backgroundColor: colors.primaryFaint, borderRadius: Radius.full,
      paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs,
    },
    statusPillText: { fontSize: Typography.xs, fontWeight: Typography.semibold, color: colors.primary },
    emptyText: { fontSize: Typography.base, color: colors.textSecondary, lineHeight: 22, marginTop: Spacing.xs },

    sampleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: CardLayout.gap, alignItems: 'stretch' },
    sampleTile: {
      aspectRatio: CardLayout.mediaAspectRatio, borderRadius: CardLayout.radius,
      overflow: 'hidden', borderWidth: 3, borderColor: 'transparent',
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
      fontSize: Typography.sm, color: colors.textTertiary,
      lineHeight: 19, marginTop: Spacing.md, marginBottom: Spacing.md,
    },


    historyRow: {
      flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 76,
      paddingVertical: Spacing.md,
      borderBottomWidth: 1, borderBottomColor: colors.borderLight,
    },
    historyRowActive: {},
    historyMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
    historyThumb: { width: 48, height: 60, borderRadius: Radius.sm, backgroundColor: colors.borderLight },
    historyThumbEmpty: { alignItems: 'center', justifyContent: 'center' },
    historyText: { flex: 1 },
    historyTitle: { fontSize: Typography.sm, lineHeight: CardLayout.titleLineHeight, fontWeight: Typography.semibold, color: colors.textPrimary },
    historySubtitle: { fontSize: Typography.xs, lineHeight: CardLayout.subtitleLineHeight, color: colors.textSecondary, marginTop: 2 },
    compareLink: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: colors.primary },

    swatchWrap:{flexDirection:'row',flexWrap:'wrap',gap:Spacing.sm,marginBottom:Spacing.xs},
    swatch:{flexBasis:'47%',flexGrow:1,minHeight:56,flexDirection:'row',alignItems:'center',gap:Spacing.sm,borderRadius:Radius.lg,backgroundColor:colors.surface,paddingHorizontal:Spacing.md,paddingVertical:Spacing.sm},
    swatchActive:{backgroundColor:colors.primaryFaint},
    swatchDot:{width:24,height:24,borderRadius:12,borderWidth:1,borderColor:colors.border},
    swatchText:{flex:1,fontSize:Typography.sm,lineHeight:18,fontWeight:Typography.semibold,color:colors.textPrimary},
    smallBtn:{alignSelf:'flex-end',minHeight:TouchTarget.minimum,justifyContent:'center',paddingHorizontal:Spacing.md,marginBottom:Spacing.xs},
    smallBtnText:{color:colors.primary,fontWeight:Typography.semibold},
    placementCard:{paddingVertical:Spacing.md,marginBottom:Spacing.md,borderBottomWidth:1,borderBottomColor:colors.borderLight},
    footnote: {
      fontSize: Typography.xs, color: colors.textTertiary, textAlign: 'center',
      paddingHorizontal: Spacing.lg, lineHeight: 17,
    },

    modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    modalSheet: {
      backgroundColor: colors.background, borderTopLeftRadius: Radius.xxl,
      borderTopRightRadius: Radius.xxl, paddingHorizontal: ScreenLayout.gutter, paddingTop: Spacing.lg, paddingBottom: Spacing.xxl,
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
      borderRadius: CardLayout.radius,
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
      paddingHorizontal: Spacing.sm, paddingVertical: Spacing.sm, alignItems: 'center',
      marginTop: 'auto',
    },
    compareOpenBtnText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: colors.primary },
  });

export default TailorStudioScreen;
