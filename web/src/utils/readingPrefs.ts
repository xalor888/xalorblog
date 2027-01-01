import { ref, watch } from 'vue';

export type ReadingFontSize = 'sm' | 'md' | 'lg';
export type ReadingWidth = 'narrow' | 'normal' | 'wide';

const PREF_KEY = 'xalor_reading_prefs_v2';

function load(): { fontSize: ReadingFontSize; width: ReadingWidth } {
  try {
    const raw = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') as Partial<{ fontSize: ReadingFontSize; width: ReadingWidth }>;
    return {
      fontSize: raw.fontSize === 'sm' || raw.fontSize === 'lg' ? raw.fontSize : 'md',
      width: raw.width === 'narrow' || raw.width === 'wide' ? raw.width : 'normal',
    };
  } catch {
    return { fontSize: 'md', width: 'normal' };
  }
}

const initial = load();
export const readingFontSize = ref<ReadingFontSize>(initial.fontSize);
export const readingWidth = ref<ReadingWidth>(initial.width);

watch([readingFontSize, readingWidth], ([fontSize, width]) => {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify({ fontSize, width }));
  } catch { /* ignore */ }
});
