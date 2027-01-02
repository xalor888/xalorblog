<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { Save, Upload, ArrowLeft } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { articleApi, categoryApi, draftApi, tagApi, uploadApi } from '@/api';
import { adminHref } from '@/utils/adminPath';
import { isCanceledError, safeCover } from '@/utils/format';
import CodeMirrorEditor from '@/components/admin/CodeMirrorEditor.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import { renderMarkdown } from '@/utils/markdown';

const route = useRoute();
const router = useRouter();
const isEdit = computed(() => Boolean(route.params.id));
const articleId = computed(() => Number(route.params.id || 0));

const title = ref('');
const slug = ref('');
const summary = ref('');
const cover = ref('');
const content = ref('');
const status = ref<'draft' | 'published'>('draft');
const isTop = ref(false);
const allowComment = ref(true);
const categoryId = ref<number | ''>('');
const selectedTagIds = ref<number[]>([]);
const categories = ref<Array<Record<string, unknown>>>([]);
const tags = ref<Array<Record<string, unknown>>>([]);
const previewMode = ref(false);
const previewHtml = ref('');
const saving = ref(false);
const loading = ref(true);
const error = ref('');

async function togglePreview() {
  previewMode.value = !previewMode.value;
  if (previewMode.value) {
    try {
      previewHtml.value = (await renderMarkdown(content.value)).html;
    } catch {
      toast.error('预览渲染失败');
    }
  }
}

async function onUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const res = await uploadApi.upload(file);
    cover.value = res.url;
    toast.success('封面已上传');
  } catch { /* handled */ } finally {
    input.value = '';
  }
}

async function save() {
  if (saving.value) return;
  if (!title.value.trim() || !content.value.trim()) {
    toast.warning('标题与正文不能为空');
    return;
  }
  saving.value = true;
  const payload = {
    title: title.value.trim(),
    slug: slug.value.trim() || undefined,
    summary: summary.value.trim(),
    cover: cover.value.trim(),
    content: content.value,
    status: status.value,
    is_top: isTop.value,
    allow_comment: allowComment.value,
    category_id: categoryId.value === '' ? null : Number(categoryId.value),
    tags: selectedTagIds.value,
  };
  try {
    if (isEdit.value) {
      await articleApi.update(articleId.value, payload);
      await draftApi.remove(articleId.value).catch(() => {});
      toast.success('已更新');
    } else {
      const res = await articleApi.create(payload);
      toast.success('已创建');
      router.replace(adminHref(`articles/${res.id}`));
    }
  } catch { /* handled */ } finally {
    saving.value = false;
  }
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [cats, tgs] = await Promise.all([categoryApi.list().catch(() => []), tagApi.list().catch(() => [])]);
    categories.value = Array.isArray(cats) ? cats : [];
    tags.value = Array.isArray(tgs) ? tgs : [];
    if (isEdit.value) {
      const d = await articleApi.adminDetail(articleId.value);
      title.value = String(d.title || '');
      slug.value = String(d.slug || '');
      summary.value = String(d.summary || '');
      cover.value = String(d.cover || '');
      content.value = String(d.content || '');
      status.value = d.status === 'published' ? 'published' : 'draft';
      isTop.value = Boolean(d.is_top);
      allowComment.value = d.allow_comment !== false;
      categoryId.value = d.category_id ? Number(d.category_id) : '';
      selectedTagIds.value = Array.isArray(d.tags)
        ? (d.tags as Array<number | { id: number }>).map((t) => (typeof t === 'number' ? t : Number(t.id))).filter((n) => Number.isFinite(n) && n > 0)
        : [];
    }
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '文章加载失败';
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
        <router-link :to="adminHref('articles')" class="btn-ghost !py-1.5 !px-3">
          <ArrowLeft class="w-4 h-4" /> 返回
        </router-link>
        <h1 class="font-display text-2xl font-normal">{{ isEdit ? '编辑文章' : '新建文章' }}</h1>
      </div>

      <div v-if="!loading && !error" class="flex items-center gap-2">
        <button type="button" class="btn-ghost" @click="togglePreview">{{ previewMode ? '回到编辑' : '预览' }}</button>
        <button type="button" class="btn-ink" :disabled="saving" @click="save">
          <Save class="w-4 h-4" /> {{ saving ? '保存中…' : '保存' }}
        </button>
      </div>
    </div>

    <XSkeleton v-if="loading" :rows="6" height="60px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <div v-else class="grid lg:grid-cols-12 gap-6">
      <div class="lg:col-span-8 space-y-4">
        <input v-model="title" type="text" class="field-input !text-xl font-display" placeholder="文章标题" aria-label="文章标题" />
        <div v-if="previewMode" class="prose-article p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] min-h-[420px]" v-html="previewHtml" />
        <CodeMirrorEditor v-else v-model="content" min-height="460px" />
      </div>

      <div class="lg:col-span-4 space-y-4 p-5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] h-fit">
        <div>
          <label class="field-label" for="art-status">状态</label>
          <select id="art-status" v-model="status" class="field-select">
            <option value="draft">草稿</option>
            <option value="published">已发布</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="art-slug">URL Slug（可选）</label>
          <input id="art-slug" v-model="slug" type="text" class="field-input font-mono text-xs" placeholder="my-article" />
        </div>
        <div>
          <label class="field-label" for="art-cat">分类</label>
          <select id="art-cat" v-model="categoryId" class="field-select">
            <option value="">未分类</option>
            <option v-for="c in categories" :key="String(c.id)" :value="Number(c.id)">{{ c.name }}</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="art-cover">封面图 URL</label>
          <div class="flex gap-2">
            <input id="art-cover" v-model="cover" type="text" class="field-input flex-1 text-xs" placeholder="/uploads/..." />
            <label class="btn-ghost !px-3 cursor-pointer shrink-0" title="上传封面">
              <Upload class="w-4 h-4" />
              <input type="file" accept="image/*" class="hidden" @change="onUpload" />
            </label>
          </div>
          <img
            v-if="safeCover(cover)"
            :src="safeCover(cover)"
            alt="封面预览"
            class="mt-2 w-full h-28 object-cover rounded-[var(--r-sm)] bg-[var(--paper-wash)]"
          />
        </div>
        <div>
          <label class="field-label" for="art-summary">摘要</label>
          <textarea id="art-summary" v-model="summary" rows="3" class="field-textarea text-sm" />
        </div>
        <div v-if="tags.length">
          <label class="field-label">标签</label>
          <div class="flex flex-wrap gap-1.5">
            <label
              v-for="t in tags"
              :key="String(t.id)"
              class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border cursor-pointer"
              :class="selectedTagIds.includes(Number(t.id)) ? 'border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal)]' : 'border-[var(--rule)] text-[var(--ink-soft)]'"
            >
              <input v-model="selectedTagIds" type="checkbox" :value="Number(t.id)" class="hidden" />
              {{ t.name }}
            </label>
          </div>
        </div>
        <div class="flex items-center gap-5 pt-2 text-sm">
          <label class="inline-flex items-center gap-2 cursor-pointer"><input v-model="isTop" type="checkbox" /> 置顶</label>
          <label class="inline-flex items-center gap-2 cursor-pointer"><input v-model="allowComment" type="checkbox" /> 允许评论</label>
        </div>
      </div>
    </div>
  </div>
</template>
