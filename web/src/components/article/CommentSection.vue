<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { Heart, Reply } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { commentApi } from '@/api';
import { getFormTokenInfo, refreshFormToken } from '@/utils/formToken';
import { formatShortDate, isCanceledError } from '@/utils/format';

const props = defineProps<{ articleId: number; allowComment: boolean }>();

const list = ref<Array<Record<string, unknown>>>([]);
const loading = ref(false);
const submitting = ref(false);
const replyTarget = ref<Record<string, unknown> | null>(null);
let reqId = 0;

const nickname = ref('');
const email = ref('');
const website = ref('');
const content = ref('');
const hpField = ref('hp_contact_note');
const hpValue = ref('');

async function load() {
  const currentReq = ++reqId;
  loading.value = true;
  try {
    const data = await commentApi.list(props.articleId);
    if (currentReq !== reqId) return;
    list.value = Array.isArray(data) ? data : [];
  } catch (e) {
    if (currentReq !== reqId || isCanceledError(e)) return;
    list.value = [];
  } finally {
    if (currentReq === reqId) loading.value = false;
  }
}

async function onSubmit() {
  if (submitting.value) return; // 防 Ctrl+Enter 连击重复提交
  if (!nickname.value.trim() || !content.value.trim()) {
    toast.warning('请填写昵称与评论内容');
    return;
  }
  submitting.value = true;
  try {
    const info = await getFormTokenInfo('/comments');
    hpField.value = info.hpField;
    await commentApi.create(
      {
        article_id: props.articleId,
        parent_id: replyTarget.value?.id || null,
        nickname: nickname.value.trim(),
        email: email.value.trim(),
        website: website.value.trim(),
        content: content.value.trim(),
        _form_token: info.token,
        [info.hpField]: hpValue.value,
      },
      { headers: { 'X-Hp-Field': info.hpField } },
    );
    toast.success('评论已发布');
    content.value = '';
    replyTarget.value = null;
    refreshFormToken('/comments');
    await load();
  } catch {
    refreshFormToken('/comments');
  } finally {
    submitting.value = false;
  }
}

async function onLike(c: Record<string, unknown>) {
  try {
    const res = await commentApi.like(Number(c.id));
    c.likes = res.likes;
  } catch { /* handled */ }
}

onMounted(() => {
  void load();
  if (props.allowComment) {
    getFormTokenInfo('/comments', { silent: true }).then((i) => { hpField.value = i.hpField; }).catch(() => {});
  }
});
watch(() => props.articleId, () => {
  replyTarget.value = null;
  void load();
});
</script>

<template>
  <section class="pt-10" aria-label="评论区">
    <h2 class="font-display text-2xl font-normal mb-6">评论（{{ list.length }}）</h2>

    <form v-if="allowComment" class="mb-10 p-5 sm:p-6 rounded-[var(--r-md)] bg-[var(--paper-raised)] border border-[var(--rule)] space-y-4" @submit.prevent="onSubmit">
      <div v-if="replyTarget" class="flex items-center justify-between text-xs text-[var(--ink-soft)] bg-[var(--paper-wash)] px-3 py-2 rounded">
        <span>回复 @{{ replyTarget.nickname }}</span>
        <button type="button" class="underline bg-transparent border-0 cursor-pointer" @click="replyTarget = null">取消</button>
      </div>

      <div class="grid sm:grid-cols-3 gap-3">
        <input v-model="nickname" type="text" required maxlength="40" class="field-input" placeholder="昵称 *" aria-label="昵称" />
        <input v-model="email" type="email" maxlength="80" class="field-input" placeholder="邮箱（可选，不公开）" aria-label="邮箱" />
        <input v-model="website" type="url" maxlength="160" class="field-input" placeholder="个人站点（可选）" aria-label="个人站点" />
      </div>

      <!-- 动态蜜罐字段 -->
      <input v-model="hpValue" :name="hpField" type="text" tabindex="-1" autocomplete="off" class="hidden" aria-hidden="true" />

      <textarea
        v-model="content"
        rows="4"
        required
        maxlength="1800"
        class="field-textarea"
        placeholder="写下你的想法…（Ctrl+Enter 直接提交）"
        aria-label="评论内容"
        @keydown.ctrl.enter.prevent="onSubmit"
        @keydown.meta.enter.prevent="onSubmit"
      />

      <div class="flex items-center justify-end">
        <button type="submit" class="btn-ink" :disabled="submitting">
          {{ submitting ? '发送中…' : '发布评论' }}
        </button>
      </div>
    </form>
    <p v-else class="text-sm text-[var(--ink-muted)] mb-8">本文已关闭评论。</p>

    <p v-if="loading" class="text-sm text-[var(--ink-muted)]">评论加载中…</p>
    <p v-else-if="!list.length" class="text-sm text-[var(--ink-muted)]">还没有评论，来说第一句吧。</p>
    <ul v-else class="divide-y divide-[var(--rule)] p-0 m-0 list-none">
      <li v-for="c in list" :key="String(c.id)" class="py-5">
        <div class="flex items-baseline justify-between gap-4">
          <div class="font-medium text-sm text-[var(--ink)]">{{ c.nickname }}</div>
          <time class="font-data text-xs text-[var(--ink-muted)]">{{ formatShortDate(c.created_at as string) }}</time>
        </div>
        <p class="mt-2 text-sm text-[var(--ink-soft)] leading-relaxed whitespace-pre-wrap m-0">{{ c.content }}</p>
        <div class="mt-2 flex items-center gap-3 text-xs text-[var(--ink-muted)]">
          <button type="button" class="inline-flex items-center gap-1 py-1.5 px-1.5 -ml-1.5 rounded hover:text-[var(--ink)] hover:bg-[var(--paper-wash)] bg-transparent border-0 cursor-pointer transition-colors" aria-label="点赞评论" @click="onLike(c)">
            <Heart class="w-3.5 h-3.5" /> {{ c.likes || 0 }}
          </button>
          <button v-if="allowComment" type="button" class="inline-flex items-center gap-1 py-1.5 px-1.5 rounded hover:text-[var(--ink)] hover:bg-[var(--paper-wash)] bg-transparent border-0 cursor-pointer transition-colors" @click="replyTarget = c">
            <Reply class="w-3.5 h-3.5" /> 回复
          </button>
        </div>

        <ul v-if="Array.isArray(c.children) && c.children.length" class="mt-4 pl-5 border-l border-[var(--rule)] space-y-4 list-none">
          <li v-for="child in c.children as Array<Record<string, unknown>>" :key="String(child.id)">
            <div class="flex items-baseline justify-between gap-4">
              <div class="font-medium text-sm text-[var(--ink)]">{{ child.nickname }}</div>
              <time class="font-data text-xs text-[var(--ink-muted)]">{{ formatShortDate(child.created_at as string) }}</time>
            </div>
            <p class="mt-1.5 text-sm text-[var(--ink-soft)] whitespace-pre-wrap m-0">{{ child.content }}</p>
          </li>
        </ul>
      </li>
    </ul>
  </section>
</template>
