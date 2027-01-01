<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Save, Upload } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { settingsApi, uploadApi } from '@/api';

const form = ref<Record<string, string>>({
  author_name: '',
  author_avatar: '',
  home_tagline: '',
  home_hero_image: '',
  home_card_role: '',
  home_card_location: '',
  home_email: '',
  social_github: '',
  social_x: '',
  blog_site_url: '',
  home_site_url: '',
  announcement: '',
  footer: '',
  icp: '',
});
const rejectedKeys = ref<string[]>([]);
const saving = ref(false);

async function onUpload(key: 'home_hero_image' | 'author_avatar', e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const res = await uploadApi.upload(file);
    form.value[key] = res.url;
    toast.success('已上传');
  } catch { /* handled */ }
}

async function save() {
  saving.value = true;
  rejectedKeys.value = [];
  try {
    const res = await settingsApi.save(form.value);
    if (Array.isArray(res?.rejected) && res.rejected.length) {
      rejectedKeys.value = res.rejected;
      toast.warning(`部分字段被拒收：${res.rejected.join(', ')}`);
    } else {
      toast.success('主页与名片设置已保存');
    }
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  const s = await settingsApi.get();
  for (const k of Object.keys(form.value)) {
    form.value[k] = String(s[k] ?? '');
  }
});
</script>

<template>
  <form class="space-y-6 max-w-3xl" @submit.prevent="save">
    <div class="flex items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">主页与名片</h1>
      <button type="submit" class="btn-ink" :disabled="saving"><Save class="w-4 h-4" /> {{ saving ? '保存中…' : '保存' }}</button>
    </div>

    <div v-if="rejectedKeys.length" role="alert" class="p-3 rounded-[var(--r-sm)] bg-[var(--warn-soft)] text-[var(--warn)] text-sm">
      以下字段未写入后端白名单：{{ rejectedKeys.join(', ') }}
    </div>

    <div class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-4">
      <div class="grid sm:grid-cols-2 gap-4">
        <div><label class="field-label">作者名</label><input v-model="form.author_name" class="field-input" /></div>
        <div><label class="field-label">名片职位 / 身份</label><input v-model="form.home_card_role" class="field-input" /></div>
        <div><label class="field-label">所在城市</label><input v-model="form.home_card_location" class="field-input" /></div>
        <div><label class="field-label">联系邮箱</label><input v-model="form.home_email" type="email" class="field-input" /></div>
      </div>
      <div><label class="field-label">主页副标题</label><input v-model="form.home_tagline" class="field-input" /></div>
      <div>
        <label class="field-label">主视觉图片（留空使用默认 hero.webp）</label>
        <div class="flex gap-2">
          <input v-model="form.home_hero_image" class="field-input flex-1" />
          <label class="btn-ghost cursor-pointer shrink-0"><Upload class="w-4 h-4" /><input type="file" accept="image/*" class="hidden" @change="onUpload('home_hero_image', $event)" /></label>
        </div>
      </div>
      <div>
        <label class="field-label">头像图片</label>
        <div class="flex gap-2">
          <input v-model="form.author_avatar" class="field-input flex-1" />
          <label class="btn-ghost cursor-pointer shrink-0"><Upload class="w-4 h-4" /><input type="file" accept="image/*" class="hidden" @change="onUpload('author_avatar', $event)" /></label>
        </div>
      </div>
      <div class="grid sm:grid-cols-2 gap-4">
        <div><label class="field-label">个人主页 URL</label><input v-model="form.home_site_url" class="field-input" /></div>
        <div><label class="field-label">博客 URL</label><input v-model="form.blog_site_url" class="field-input" /></div>
        <div><label class="field-label">GitHub URL</label><input v-model="form.social_github" class="field-input" /></div>
        <div><label class="field-label">备案号 ICP</label><input v-model="form.icp" class="field-input" /></div>
      </div>
      <div><label class="field-label">全站公告条（留空不显示）</label><input v-model="form.announcement" class="field-input" /></div>
      <div><label class="field-label">页脚文案</label><input v-model="form.footer" class="field-input" /></div>
    </div>
  </form>
</template>
