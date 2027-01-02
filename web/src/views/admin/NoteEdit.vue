<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft, Save, Upload } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { noteApi, uploadApi } from '@/api';
import { adminHref } from '@/utils/adminPath';
import { isCanceledError } from '@/utils/format';
import CodeMirrorEditor from '@/components/admin/CodeMirrorEditor.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const route = useRoute();
const router = useRouter();
const isEdit = computed(() => Boolean(route.params.id));
const noteId = computed(() => Number(route.params.id || 0));
const draftKey = computed(() => `xalor_note_draft_${noteId.value || 'new'}`);

const content = ref('');
const mood = ref('');
const location = ref('');
const status = ref<'draft' | 'published'>('published');
const isPinned = ref(false);
const images = ref<string[]>([]);
const saving = ref(false);
const loading = ref(true);
const error = ref('');
const ready = ref(false);

watch([content, mood, location], () => {
  if (!ready.value) return;
  try {
    sessionStorage.setItem(draftKey.value, JSON.stringify({ content: content.value, mood: mood.value, location: location.value }));
  } catch { /* ignore */ }
});

async function onUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  if (images.value.length >= 9) {
    toast.warning('最多上传 9 张配图');
    input.value = '';
    return;
  }
  try {
    const res = await uploadApi.upload(file);
    images.value.push(res.url);
    toast.success('配图已上传');
  } catch { /* handled */ } finally {
    input.value = '';
  }
}

async function save() {
  if (saving.value) return;
  if (!content.value.trim()) {
    toast.warning('手记内容不能为空');
    return;
  }
  saving.value = true;
  const keyToClear = draftKey.value;
  const payload = {
    content: content.value,
    mood: mood.value.trim(),
    location: location.value.trim(),
    status: status.value,
    is_pinned: isPinned.value,
    images: images.value,
  };
  try {
    if (isEdit.value) {
      await noteApi.update(noteId.value, payload);
      sessionStorage.removeItem(keyToClear);
      toast.success('已更新');
    } else {
      const res = await noteApi.create(payload);
      sessionStorage.removeItem(keyToClear);
      toast.success('已发布');
      router.replace(adminHref(`notes/${res.id}`));
    }
  } catch { /* handled */ } finally {
    saving.value = false;
  }
}

async function load() {
  loading.value = true;
  error.value = '';
  ready.value = false;
  try {
    if (isEdit.value) {
      const d = await noteApi.adminDetail(noteId.value);
      content.value = String(d.content || '');
      mood.value = String(d.mood || '');
      location.value = String(d.location || '');
      status.value = d.status === 'published' ? 'published' : 'draft';
      isPinned.value = Boolean(d.is_pinned);
      images.value = Array.isArray(d.images) ? d.images.map(String) : [];
    } else {
      try {
        const raw = JSON.parse(sessionStorage.getItem(draftKey.value) || 'null') as { content?: string; mood?: string; location?: string } | null;
        if (raw?.content) {
          content.value = raw.content;
          mood.value = raw.mood || '';
          location.value = raw.location || '';
        }
      } catch { /* ignore */ }
    }
    ready.value = true;
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '手记加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-center gap-3">
        <router-link :to="adminHref('notes')" class="btn-ghost !py-1.5 !px-3"><ArrowLeft class="w-4 h-4" /> 返回</router-link>
        <h1 class="font-display text-2xl font-normal">{{ isEdit ? '编辑手记' : '新建手记' }}</h1>
      </div>
      <button v-if="!loading && !error" type="button" class="btn-ink" :disabled="saving" @click="save">
        <Save class="w-4 h-4" /> {{ saving ? '保存中…' : '保存' }}
      </button>
    </div>

    <XSkeleton v-if="loading" :rows="4" height="60px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <div v-else class="grid lg:grid-cols-12 gap-6">
      <div class="lg:col-span-8">
        <CodeMirrorEditor v-model="content" placeholder="记下此刻的想法…" min-height="320px" />
      </div>
      <div class="lg:col-span-4 space-y-4 p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] h-fit">
        <div>
          <label class="field-label" for="note-status">状态</label>
          <select id="note-status" v-model="status" class="field-select">
            <option value="published">已发布</option>
            <option value="draft">草稿</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="note-mood">心情</label>
          <input id="note-mood" v-model="mood" type="text" class="field-input" placeholder="如：平静 / 晴朗" />
        </div>
        <div>
          <label class="field-label" for="note-loc">地点</label>
          <input id="note-loc" v-model="location" type="text" class="field-input" placeholder="如：上海" />
        </div>
        <label class="inline-flex items-center gap-2 text-sm cursor-pointer"><input v-model="isPinned" type="checkbox" /> 置顶手记</label>
        <div>
          <label class="field-label">配图（{{ images.length }}/9）</label>
          <label
            class="btn-ghost w-full cursor-pointer"
            :class="{ 'opacity-50 pointer-events-none': images.length >= 9 }"
          >
            <Upload class="w-4 h-4" /> 上传配图
            <input type="file" accept="image/*" class="hidden" :disabled="images.length >= 9" @change="onUpload" />
          </label>
          <div v-if="images.length" class="grid grid-cols-3 gap-2 mt-3">
            <div v-for="(img, idx) in images" :key="idx" class="relative group aspect-square rounded overflow-hidden bg-[var(--paper-wash)]">
              <img :src="img" :alt="`配图 ${idx + 1}`" class="w-full h-full object-cover" />
              <button
                type="button"
                class="absolute top-1 right-1 bg-black/70 text-white text-xs rounded-full w-5 h-5 border-0 cursor-pointer"
                :aria-label="`移除第 ${idx + 1} 张配图`"
                @click="images.splice(idx, 1)"
              >×</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
