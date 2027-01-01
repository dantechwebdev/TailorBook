// Pure logic for the unsaved-changes guard — unit-tested.
//
// "Save first" contract: the screen's save handler validates and persists
// WITHOUT navigating itself, and reports whether it truly saved. Only then
// does the guard replay the original leave action — exactly once. A failed
// validation (or a save error) keeps the tailor on the form with their
// typing intact.

export async function runSaveFirst(
  save: () => Promise<boolean>,
  dispatchLeave: () => void,
): Promise<boolean> {
  let ok = false;
  try {
    ok = await save();
  } catch {
    ok = false;
  }
  if (ok) dispatchLeave();
  return ok;
}
