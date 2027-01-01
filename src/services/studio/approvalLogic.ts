// Approved-design locking — pure logic (no RN imports, unit-tested).
//
// One design per job is the chosen one: approving locks that picture
// as the job's approved design and unlocks whatever was approved
// before. The lock lives on the job_images row (isApproved +
// approvedAt), so it persists, backs up and syncs with the picture.
// Rows saved before the lock existed carry only the approved_design
// category; the newest of those still reads as the approved design
// until the tailor approves or removes approval, which normalizes it.

import type { JobImage } from '../../types';

export function isDesignImage(image: Pick<JobImage, 'category'>): boolean {
  return image.category === 'approved_design' || image.category === 'ai_concept';
}

export function isApprovedDesign(image: JobImage): boolean {
  return !!image.isApproved && !image.deletedAt;
}

function byNewest(a: JobImage, b: JobImage): number {
  const aTime = a.approvedAt ?? a.createdAt;
  const bTime = b.approvedAt ?? b.createdAt;
  return bTime.localeCompare(aTime);
}

/**
 * The job's one approved design, if any. A locked row wins; otherwise
 * the newest legacy approved_design row is the approved design.
 */
export function resolveApprovedDesign(images: JobImage[]): JobImage | undefined {
  const live = images.filter((img) => !img.deletedAt);
  const locked = live.filter(isApprovedDesign).sort(byNewest);
  if (locked.length > 0) return locked[0];
  return live
    .filter((img) => img.category === 'approved_design')
    .sort(byNewest)[0];
}

export interface ApprovalPlan {
  target?: JobImage;
  previous?: JobImage;
  /** True when a different design is approved now and would be replaced. */
  replaces: boolean;
  alreadyApproved: boolean;
}

/** What approving `targetId` would do — drives the replace confirm. */
export function planApproval(images: JobImage[], targetId: string): ApprovalPlan {
  const target = images.find((img) => img.id === targetId && !img.deletedAt);
  const previous = resolveApprovedDesign(images);
  return {
    target,
    previous,
    replaces: !!target && !!previous && previous.id !== target.id,
    alreadyApproved: !!target && !!previous && previous.id === target.id,
  };
}

/**
 * Return the image list with `targetId` locked as the one approved
 * design. The previous approved design steps back to a plain AI
 * concept; nothing is deleted. Throws when the target is not a
 * design picture on this job.
 */
export function applyApproval(
  images: JobImage[],
  targetId: string,
  now: string
): JobImage[] {
  const plan = planApproval(images, targetId);
  if (!plan.target || !isDesignImage(plan.target)) {
    throw new Error('Only a design picture can be approved for this job.');
  }
  return images.map((img) => {
    if (img.id === targetId) {
      return {
        ...img,
        category: 'approved_design' as const,
        isApproved: true,
        approvedAt: now,
        updatedAt: now,
      };
    }
    if (img.isApproved || img.category === 'approved_design') {
      return {
        ...img,
        category: 'ai_concept' as const,
        isApproved: false,
        approvedAt: null,
        updatedAt: now,
      };
    }
    return img;
  });
}

/**
 * Return the image list with approval removed. The picture stays on
 * the job as a plain AI concept; the job simply has no chosen design.
 */
export function applyUnapprove(
  images: JobImage[],
  targetId: string,
  now: string
): JobImage[] {
  return images.map((img) => {
    if (img.id !== targetId) return img;
    return {
      ...img,
      category: img.category === 'approved_design' ? ('ai_concept' as const) : img.category,
      isApproved: false,
      approvedAt: null,
      updatedAt: now,
    };
  });
}

/** Approved design first, then newest first — gallery order. */
export function sortJobImages(images: JobImage[]): JobImage[] {
  const approved = resolveApprovedDesign(images);
  return [...images].sort((a, b) => {
    if (approved && a.id === approved.id) return -1;
    if (approved && b.id === approved.id) return 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

/** Rows whose stored fields changed between two lists (for outbox). */
export function changedJobImages(before: JobImage[], after: JobImage[]): JobImage[] {
  const beforeById = new Map(before.map((img) => [img.id, img]));
  return after.filter((img) => {
    const prev = beforeById.get(img.id);
    return (
      !prev ||
      prev.category !== img.category ||
      !!prev.isApproved !== !!img.isApproved ||
      (prev.approvedAt ?? null) !== (img.approvedAt ?? null)
    );
  });
}
