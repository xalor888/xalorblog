<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { EditorView, keymap, lineNumbers, placeholder as cmPlaceholder } from '@codemirror/view';
import { EditorState, Compartment } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { useThemeStore } from '@/stores/theme';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    placeholder?: string;
    minHeight?: string;
  }>(),
  { placeholder: '开始书写 Markdown…', minHeight: '420px' },
);
const emit = defineEmits<{ (e: 'update:modelValue', value: string): void }>();

const theme = useThemeStore();
const hostRef = ref<HTMLElement | null>(null);
const themeComp = new Compartment();
let view: EditorView | null = null;
let updatingFromProp = false;

function buildTheme() {
  return theme.isDark
    ? [oneDark, EditorView.theme({ '&': { backgroundColor: '#1a1815', fontSize: '14px' } })]
    : EditorView.theme({
        '&': { backgroundColor: '#faf9f6', color: '#171614', fontSize: '14px' },
        '.cm-gutters': { backgroundColor: '#f3f1ec', color: '#6c665d', borderRight: '1px solid rgba(23,22,20,0.1)' },
        '.cm-activeLine': { backgroundColor: 'rgba(184,59,42,0.04)' },
      });
}

onMounted(() => {
  if (!hostRef.value) return;
  view = new EditorView({
    state: EditorState.create({
      doc: props.modelValue || '',
      extensions: [
        lineNumbers(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown(),
        EditorView.lineWrapping,
        cmPlaceholder(props.placeholder),
        themeComp.of(buildTheme()),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !updatingFromProp) {
            emit('update:modelValue', u.state.doc.toString());
          }
        }),
      ],
    }),
    parent: hostRef.value,
  });
});

watch(
  () => props.modelValue,
  (val) => {
    if (!view) return;
    const cur = view.state.doc.toString();
    if (val !== cur) {
      updatingFromProp = true;
      view.dispatch({ changes: { from: 0, to: cur.length, insert: val || '' } });
      updatingFromProp = false;
    }
  },
);

watch(
  () => theme.isDark,
  () => {
    view?.dispatch({ effects: themeComp.reconfigure(buildTheme()) });
  },
);

onBeforeUnmount(() => {
  view?.destroy();
  view = null;
});
</script>

<template>
  <div
    ref="hostRef"
    class="rounded-[var(--r-md)] border border-[var(--rule-strong)] overflow-hidden font-mono"
    :style="{ minHeight }"
  />
</template>

<style scoped>
:deep(.cm-editor) {
  min-height: inherit;
}
:deep(.cm-scroller) {
  font-family: var(--font-mono);
  line-height: 1.7;
  padding: 8px 0;
}
</style>
