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
    ? [oneDark, EditorView.theme({ '&': { backgroundColor: '#0d121a', fontSize: '14px' } })]
    : EditorView.theme({
        '&': { backgroundColor: '#ffffff', color: '#111318', fontSize: '14px' },
        '.cm-gutters': { backgroundColor: '#f5f6f8', color: '#5f6775', borderRight: '1px solid rgba(17,19,24,0.09)' },
        '.cm-activeLine': { backgroundColor: 'rgba(184,68,38,0.05)' },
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

function wrapSelection(prefix: string, suffix = '', placeholder = '') {
  if (!view) return;
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to) || placeholder;
  const insert = `${prefix}${selected}${suffix}`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + prefix.length, head: from + prefix.length + selected.length },
  });
  view.focus();
}

function insertBlock(text: string) {
  if (!view) return;
  const { from, to } = view.state.selection.main;
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + text.length },
  });
  view.focus();
}

defineExpose({ wrapSelection, insertBlock });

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
