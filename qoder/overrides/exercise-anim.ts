import sculptureList from '@/data/sculpture-exercises.json';

const SAFE_ID = /^[A-Za-z0-9_-]+$/;
const PUBLIC_SET = new Set((Array.isArray(sculptureList) ? sculptureList : []).map(String));

type SculptureMedia = { hasSculpture: boolean; mp4Url?: string; kfSheetUrl?: string };
const mediaCache = new Map<string, SculptureMedia>();

export function isValidExerciseId(id: string): boolean {
  return SAFE_ID.test(id);
}

export function inPublicSculptureSet(id: string): boolean {
  return isValidExerciseId(id) && PUBLIC_SET.has(id);
}

export function hasLocalDevSculptureAnim(_id: string): boolean {
  return false;
}

export function hasSculptureAnim(id: string): boolean {
  return sculptureMediaUrls(id).hasSculpture;
}

export function sculptureMediaUrls(id: string): SculptureMedia {
  if (!isValidExerciseId(id)) return { hasSculpture: false };
  const hit = mediaCache.get(id);
  if (hit) return hit;
  const result: SculptureMedia = inPublicSculptureSet(id)
    ? {
        hasSculpture: true,
        mp4Url: `/sculpture-exercises/mp4/${id}.mp4`,
        kfSheetUrl: `/sculpture-exercises/kf/${id}.jpg`,
      }
    : { hasSculpture: false };
  mediaCache.set(id, result);
  return result;
}
