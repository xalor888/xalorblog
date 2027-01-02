<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { toast } from 'vue-sonner';
import { messageApi } from '@/api';
import { getFormTokenInfo, refreshFormToken } from '@/utils/formToken';
import { formatShortDate, isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const items = ref<Array<Record<string, unknown>>>([]);
const loading = ref(true);
const error = ref('');
const submitting = ref(false);

const nickname = ref('');
const email = ref('');
const content = ref('');
const hpField = ref('hp_contact_note');
const hpValue = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await messageApi.list({ page: 1, pageSize: 30 });
    items.value = Array.isArray(res?.items) ? res.items : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '留言加载失败';
  } finally {
    loading.value = false;
  }
}

async function submit() {
  if (submitting.value) return;
  if (!nickname.value.trim() || !content.value.trim()) {
    toast.warning('请填写昵称和留言内容');
    return;
  }
  submitting.value = true;
  try {
    const info = await getFormTokenInfo('/messages');
    hpField.value = info.hpField;
    await messageApi.create(
      {
        nickname: nickname.value.trim(),
        email: email.value.trim(),
        content: content.value.trim(),
        _form_token: info.token,
        [info.hpField]: hpValue.value,
      },
      { headers: { 'X-Hp-Field': info.hpField } },
    );
    toast.success('留言已发出');
    content.value = '';
    refreshFormToken('/messages');
    await load();
  } catch {
    refreshFormToken('/messages');
  } finally {
    submitting.value = false;
  }
}

onMounted(() => {
  void load();
  getFormTokenInfo('/messages', { silent: true }).then((i) => { hpField.value = i.hpField; }).catch(() => {});
});
</script>

<template>
  <section class="editorial-container py-14 sm:py-20 max-w-3xl">
    <div class="pb-6 border-b border-[var(--rule-strong)]">
      <h1 class="section-heading">留言板</h1>
      <p class="mt-2 text-sm text-[var(--ink-muted)] m-0">打个招呼、提个问题，或者留下任意一句话。</p>
    </div>

    <form class="mt-8 p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4" @submit.prevent="submit">
      <div class="grid sm:grid-cols-2 gap-3">
        <input v-model="nickname" type="text" required maxlength="40" class="field-input" placeholder="昵称 *" aria-label="昵称" />
        <input v-model="email" type="email" maxlength="80" class="field-input" placeholder="邮箱（可选，不公开）" aria-label="邮箱" />
      </div>
      <input v-model="hpValue" :name="hpField" type="text" tabindex="-1" autocomplete="off" class="hidden" aria-hidden="true" />
      <textarea
        v-model="content"
        rows="4"
        required
        maxlength="1800"
        class="field-textarea"
        placeholder="写点什么…（Ctrl+Enter 提交）"
        aria-label="留言内容"
        @keydown.ctrl.enter.prevent="submit"
        @keydown.meta.enter.prevent="submit"
      />
      <div class="flex justify-end">
        <button type="submit" class="btn-ink" :disabled="submitting">{{ submitting ? '发送中…' : '发布留言' }}</button>
      </div>
    </form>

    <div class="mt-10">
      <XSkeleton v-if="loading" :rows="4" height="72px" />
      <XErrorState v-else-if="error" :message="error" @retry="load" />
      <XEmptyState v-else-if="!items.length" title="还没有留言" description="留下第一句话吧。" />
      <ul v-else class="divide-y divide-[var(--rule)] p-0 m-0 list-none">
        <li v-for="m in items" :key="String(m.id)" class="py-5">
          <div class="flex items-baseline justify-between gap-4">
            <span class="font-medium text-sm text-[var(--ink)]">{{ m.nickname }}</span>
            <time class="font-data text-xs text-[var(--ink-muted)]">{{ formatShortDate(m.created_at as string) }}</time>
          </div>
          <p class="mt-2 text-sm text-[var(--ink-soft)] whitespace-pre-wrap m-0">{{ m.content }}</p>
          <div v-if="m.reply" class="mt-3 p-3.5 rounded-[var(--r-sm)] bg-[var(--paper-wash)] text-xs text-[var(--ink-soft)] leading-relaxed flex flex-col gap-1">
            <span class="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--seal)]">
              <span class="w-1.5 h-1.5 rounded-full bg-[var(--seal)]" />
              站长回复
            </span>
            <span>{{ m.reply }}</span>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>
