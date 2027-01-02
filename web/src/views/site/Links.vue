<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ArrowUpRight } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { linkApi } from '@/api';
import { getFormTokenInfo, refreshFormToken } from '@/utils/formToken';
import { isCanceledError, safeCover, safeHttpUrl } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';
import XEmptyState from '@/components/ui/XEmptyState.vue';

const links = ref<Array<Record<string, unknown>>>([]);
const brokenAvatars = ref<Record<string, boolean>>({});
const loading = ref(true);
const error = ref('');
const submitting = ref(false);

function markBroken(id: unknown) {
  brokenAvatars.value = { ...brokenAvatars.value, [String(id)]: true };
}

const name = ref('');
const url = ref('');
const avatar = ref('');
const description = ref('');
const email = ref('');
const hpField = ref('hp_contact_note');
const hpValue = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const res = await linkApi.list();
    links.value = Array.isArray(res) ? res : [];
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '友链加载失败';
  } finally {
    loading.value = false;
  }
}

async function apply() {
  if (submitting.value) return;
  submitting.value = true;
  try {
    const info = await getFormTokenInfo('/links');
    hpField.value = info.hpField;
    await linkApi.apply(
      {
        name: name.value.trim(),
        url: url.value.trim(),
        avatar: avatar.value.trim(),
        description: description.value.trim(),
        email: email.value.trim(),
        _form_token: info.token,
        [info.hpField]: hpValue.value,
      },
      { headers: { 'X-Hp-Field': info.hpField } },
    );
    toast.success('申请已提交，等待审核');
    name.value = ''; url.value = ''; avatar.value = ''; description.value = ''; email.value = '';
    refreshFormToken('/links');
  } catch {
    refreshFormToken('/links');
  } finally {
    submitting.value = false;
  }
}

onMounted(() => {
  void load();
  getFormTokenInfo('/links', { silent: true }).then((i) => { hpField.value = i.hpField; }).catch(() => {});
});
</script>

<template>
  <section class="editorial-container py-14 sm:py-20 max-w-4xl">
    <div class="pb-6 border-b border-[var(--rule-strong)]">
      <h1 class="section-heading">友链</h1>
      <p class="mt-2 text-sm text-[var(--ink-muted)] m-0">常去逛的站点。</p>
    </div>

    <XSkeleton v-if="loading" :rows="3" height="72px" class="mt-6" />
    <XErrorState v-else-if="error" :message="error" class="mt-6" @retry="load" />
    <XEmptyState v-else-if="!links.length" title="还没有友链" description="欢迎在下方提交申请。" class="mt-6" />
    <ul v-else class="mt-6 grid sm:grid-cols-2 gap-4 p-0 m-0 list-none">
      <li v-for="l in links" :key="String(l.id)">
        <a
          :href="safeHttpUrl(l.url) || '#'"
          target="_blank"
          rel="noopener noreferrer"
          referrerpolicy="no-referrer"
          class="flex items-center justify-between gap-4 p-4 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] hover:border-[var(--rule-strong)] no-underline group transition-colors"
        >
          <div class="flex items-center gap-3 min-w-0">
            <img
              v-if="safeCover(l.avatar) && !brokenAvatars[String(l.id)]"
              :src="safeCover(l.avatar)"
              :alt="String(l.name)"
              referrerpolicy="no-referrer"
              class="w-10 h-10 rounded-full object-cover bg-[var(--paper-wash)] ring-1 ring-[var(--rule)] shrink-0"
              loading="lazy"
              @error="markBroken(l.id)"
            />
            <span
              v-else
              aria-hidden="true"
              class="w-10 h-10 rounded-full bg-[var(--paper-wash)] ring-1 ring-[var(--rule)] shrink-0 inline-flex items-center justify-center font-display italic text-base text-[var(--ink-soft)]"
            >
              {{ String(l.name || '?').slice(0, 1).toUpperCase() }}
            </span>
            <div class="min-w-0">
              <div class="font-display text-base text-[var(--ink)] group-hover:text-[var(--seal)] truncate">{{ l.name }}</div>
              <div class="text-xs text-[var(--ink-muted)] truncate">{{ l.description || l.url }}</div>
            </div>
          </div>
          <ArrowUpRight class="w-4 h-4 text-[var(--ink-muted)] shrink-0" />
        </a>
      </li>
    </ul>

    <form class="mt-14 p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4" @submit.prevent="apply">
      <h2 class="font-display text-xl font-normal">申请交换友链</h2>
      <div class="grid sm:grid-cols-2 gap-3">
        <input v-model="name" type="text" required maxlength="60" class="field-input" placeholder="站点名称 *" aria-label="站点名称" />
        <input v-model="url" type="url" required maxlength="200" class="field-input" placeholder="站点链接 https:// *" aria-label="站点链接" />
        <input v-model="avatar" type="url" maxlength="300" class="field-input" placeholder="头像 URL（可选）" aria-label="头像链接" />
        <input v-model="email" type="email" maxlength="80" class="field-input" placeholder="联系邮箱（可选）" aria-label="联系邮箱" />
      </div>
      <input v-model="description" type="text" maxlength="160" class="field-input" placeholder="一句话介绍（可选）" aria-label="站点介绍" />
      <input v-model="hpValue" :name="hpField" type="text" tabindex="-1" autocomplete="off" class="hidden" aria-hidden="true" />
      <button type="submit" class="btn-ink" :disabled="submitting">{{ submitting ? '提交中…' : '提交申请' }}</button>
    </form>
  </section>
</template>
