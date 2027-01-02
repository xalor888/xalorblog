<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Save, Upload } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { settingsApi, uploadApi } from '@/api';
import { formatRejectedSettings, isCanceledError } from '@/utils/format';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const form = ref<Record<string, string>>({
  site_name: '',
  avatar: '',
  home_hero_role: '',
  home_hero_quote: '',
  home_hero_image: '',
  card_tagline: '',
  card_location: '',
  card_motto: '',
  social_email: '',
  social_github: '',
  social_weibo: '',
  site_url: '',
  home_site_url: '',
  announcement: '',
  footer: '',
  icp: '',
});
const rejectedSummary = ref('');
const saving = ref(false);
const loading = ref(true);
const error = ref('');

async function onUpload(key: 'home_hero_image' | 'avatar', e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const res = await uploadApi.upload(file);
    form.value[key] = res.url;
    toast.success('已上传');
  } catch { /* handled */ } finally {
    input.value = '';
  }
}

async function save() {
  if (saving.value) return;
  saving.value = true;
  rejectedSummary.value = '';
  try {
    const res = await settingsApi.save(form.value);
    const rejected = formatRejectedSettings(res?.rejected);
    if (rejected) {
      rejectedSummary.value = rejected;
      toast.warning(`部分字段未写入：${rejected}`);
    } else {
      toast.success('主页与名片设置已保存');
    }
  } catch { /* handled */ } finally {
    saving.value = false;
  }
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const s = await settingsApi.get();
    for (const k of Object.keys(form.value)) {
      form.value[k] = String(s[k] ?? '');
    }
  } catch (e) {
    if (isCanceledError(e)) return;
    error.value = (e as Error).message || '设置加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <form class="space-y-6 max-w-3xl" @submit.prevent="save">
    <div class="flex items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">主页与名片</h1>
      <button v-if="!loading && !error" type="submit" class="btn-ink" :disabled="saving"><Save class="w-4 h-4" /> {{ saving ? '保存中…' : '保存' }}</button>
    </div>

    <XSkeleton v-if="loading" :rows="5" height="52px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <template v-else>
      <div v-if="rejectedSummary" role="alert" class="p-3 rounded-[var(--r-sm)] bg-[var(--warn-soft)] text-[var(--warn)] text-sm">
        以下字段未写入后端白名单：{{ rejectedSummary }}
      </div>

      <div class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4">
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="field-label" for="hs-name">站点 / 作者名</label><input id="hs-name" v-model="form.site_name" class="field-input" /></div>
          <div><label class="field-label" for="hs-tagline">名片职位 / 身份</label><input id="hs-tagline" v-model="form.card_tagline" class="field-input" /></div>
          <div><label class="field-label" for="hs-loc">所在城市 / 时区</label><input id="hs-loc" v-model="form.card_location" class="field-input" /></div>
          <div><label class="field-label" for="hs-email">联系邮箱</label><input id="hs-email" v-model="form.social_email" type="email" class="field-input" /></div>
        </div>
        <div><label class="field-label" for="hs-role">主页副标题</label><input id="hs-role" v-model="form.home_hero_role" class="field-input" /></div>
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="field-label" for="hs-quote">主页引言</label><input id="hs-quote" v-model="form.home_hero_quote" class="field-input" /></div>
          <div><label class="field-label" for="hs-motto">名片座右铭</label><input id="hs-motto" v-model="form.card_motto" class="field-input" /></div>
        </div>
        <div>
          <label class="field-label" for="hs-hero">主视觉图片（留空使用默认 hero.webp）</label>
          <div class="flex gap-2">
            <input id="hs-hero" v-model="form.home_hero_image" class="field-input flex-1" />
            <label class="btn-ghost cursor-pointer shrink-0" title="上传主视觉"><Upload class="w-4 h-4" /><input type="file" accept="image/*" class="hidden" @change="onUpload('home_hero_image', $event)" /></label>
          </div>
        </div>
        <div>
          <label class="field-label" for="hs-avatar">头像图片</label>
          <div class="flex gap-2">
            <input id="hs-avatar" v-model="form.avatar" class="field-input flex-1" />
            <label class="btn-ghost cursor-pointer shrink-0" title="上传头像"><Upload class="w-4 h-4" /><input type="file" accept="image/*" class="hidden" @change="onUpload('avatar', $event)" /></label>
          </div>
        </div>
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="field-label" for="hs-home-url">个人主页 URL</label><input id="hs-home-url" v-model="form.home_site_url" class="field-input" /></div>
          <div><label class="field-label" for="hs-site-url">博客 URL</label><input id="hs-site-url" v-model="form.site_url" class="field-input" /></div>
          <div><label class="field-label" for="hs-gh">GitHub URL</label><input id="hs-gh" v-model="form.social_github" class="field-input" /></div>
          <div><label class="field-label" for="hs-weibo">微博 URL</label><input id="hs-weibo" v-model="form.social_weibo" class="field-input" /></div>
          <div class="sm:col-span-2"><label class="field-label" for="hs-icp">备案号 ICP</label><input id="hs-icp" v-model="form.icp" class="field-input" /></div>
        </div>
        <div><label class="field-label" for="hs-ann">全站公告条（留空不显示）</label><input id="hs-ann" v-model="form.announcement" class="field-input" /></div>
        <div><label class="field-label" for="hs-footer">页脚文案</label><input id="hs-footer" v-model="form.footer" class="field-input" /></div>
      </div>
    </template>
  </form>
</template>
