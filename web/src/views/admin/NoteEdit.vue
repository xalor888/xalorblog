<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft, Save, Upload } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { noteApi, uploadApi } from '@/api';
import { adminHref } from '@/utils/adminPath';
import CodeMirrorEditor from '@/components/admin/CodeMirrorEditor.vue';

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

watch([content, mood, location], () => {
  try {
    sessionStorage.setItem(draftKey.value, JSON.stringify({ content: content.value, mood: mood.value, location: location.value }));
  } catch { /* ignore */ }
});

async function onUpload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const res = await uploadApi.upload(file);
    images.value.push(res.url);
    toast.success('配图已上传');
  } catch { /* handled */ }
}

async function save() {
  if (!content.value.trim()) {
    toast.warning('手记内容不能为空');
    return;
  }
  saving.value = true;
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
      toast.success('已更新');
    } else {
      const res = await noteApi.create(payload);
      toast.success('已发布');
      router.replace(adminHref(`notes/${res.id}`));
    }
    sessionStorage.removeItem(draftKey.value);
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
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
});
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex items-center gap-3">
        <router-link :to="adminHref('notes')" class="btn-ghost !py-1.5 !px-3"><ArrowLeft class="w-4 h-4" /> 返回</router-link>
        <h1 class="font-display text-2xl font-normal">{{ isEdit ? '编辑手记' : '新建手记' }}</h1>
      </div>
      <button type="button" class="btn-ink" :disabled="saving" @click="save">
        <Save class="w-4 h-4" /> {{ saving ? '保存中…' : '保存' }}
      </button>
    </div>

    <div class="grid lg:grid-cols-12 gap-6">
      <div class="lg:col-span-8">
        <CodeMirrorEditor v-model="content" placeholder="记下此刻的想法…" min-height="320px" />
      </div>
      <div class="lg:col-span-4 space-y-4 p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] h-fit">
        <div>
          <label class="field-label">状态</label>
          <select v-model="status" class="field-select">
            <option value="published">已发布</option>
            <option value="draft">草稿</option>
          </select>
        </div>
        <div>
          <label class="field-label">心情</label>
          <input v-model="mood" type="text" class="field-input" placeholder="如：平静 / 晴朗" />
        </div>
        <div>
          <label class="field-label">地点</label>
          <input v-model="location" type="text" class="field-input" placeholder="如：上海" />
        </div>
        <label class="inline-flex items-center gap-2 text-sm cursor-pointer"><input v-model="isPinned" type="checkbox" /> 置顶手记</label>
        <div>
          <label class="field-label">配图（{{ images.length }}/9）</label>
          <label class="btn-ghost w-full cursor-pointer">
            <Upload class="w-4 h-4" /> 上传配图
            <input type="file" accept="image/*" class="hidden" @change="onUpload" />
          </label>
          <div v-if="images.length" class="grid grid-cols-3 gap-2 mt-3">
            <div v-for="(img, idx) in images" :key="idx" class="relative group aspect-square rounded overflow-hidden bg-[var(--paper-wash)]">
              <img :src="img" class="w-full h-full object-cover" />
              <button
                type="button"
                class="absolute top-1 right-1 bg-black/70 text-white text-xs rounded-full w-5 h-5 border-0 cursor-pointer"
                @click="images.splice(idx, 1)"
              >×</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
