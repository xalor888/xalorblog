<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Globe, ImageIcon, Megaphone, Save, Upload, User } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { settingsApi, uploadApi } from '@/api';
import { formatRejectedSettings, isCanceledError, safeCover } from '@/utils/format';
import UiButton from '@/components/admin/ui/UiButton.vue';
import UiTabs from '@/components/admin/ui/UiTabs.vue';
import XSkeleton from '@/components/ui/XSkeleton.vue';
import XErrorState from '@/components/ui/XErrorState.vue';

const activeTab = ref('identity');
const tabs = [
  { value: 'identity', label: '身份与文案' },
  { value: 'visual', label: '视觉素材' },
  { value: 'links', label: '社交与链接' },
  { value: 'footer', label: '公告与页脚' },
];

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
  <form class="space-y-6 max-w-4xl" @submit.prevent="save">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <h1 class="font-display text-2xl sm:text-3xl font-normal">主页与名片</h1>
      <UiButton v-if="!loading && !error" type="submit" :disabled="saving">
        <Save class="w-4 h-4" /> {{ saving ? '保存中…' : '保存更改' }}
      </UiButton>
    </div>

    <XSkeleton v-if="loading" :rows="5" height="52px" />
    <XErrorState v-else-if="error" :message="error" @retry="load" />
    <template v-else>
      <div v-if="rejectedSummary" role="alert" class="p-3.5 rounded-[var(--r-md)] border border-[var(--warn)]/30 bg-[var(--warn-soft)] text-[var(--warn)] text-sm">
        以下字段未写入后端白名单：{{ rejectedSummary }}
      </div>

      <UiTabs v-model="activeTab" :items="tabs" variant="underline" />

      <!-- 身份与文案 -->
      <section v-show="activeTab === 'identity'" class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-5">
        <div class="flex items-center gap-2 text-sm font-medium text-[var(--ink-soft)] pb-3 border-b border-[var(--rule)]">
          <User class="w-4 h-4 text-[var(--ink-muted)]" /> 身份信息与开篇文案
        </div>
        <div class="grid sm:grid-cols-2 gap-4">
          <div>
            <label class="field-label" for="hs-name">站点 / 作者名</label>
            <input id="hs-name" v-model="form.site_name" class="field-input" placeholder="Xalor" />
          </div>
          <div>
            <label class="field-label" for="hs-tagline">名片职位 / 身份</label>
            <input id="hs-tagline" v-model="form.card_tagline" class="field-input" placeholder="独立开发者 / 设计师" />
          </div>
          <div>
            <label class="field-label" for="hs-loc">所在城市 / 时区</label>
            <input id="hs-loc" v-model="form.card_location" class="field-input" placeholder="Shanghai · UTC+8" />
          </div>
          <div>
            <label class="field-label" for="hs-email">联系邮箱</label>
            <input id="hs-email" v-model="form.social_email" type="email" class="field-input" placeholder="hello@xalor.cn" />
          </div>
        </div>

        <div>
          <label class="field-label" for="hs-role">主页副标题</label>
          <input id="hs-role" v-model="form.home_hero_role" class="field-input" />
        </div>

        <div class="grid sm:grid-cols-2 gap-4">
          <div>
            <label class="field-label" for="hs-quote">主页引言</label>
            <textarea id="hs-quote" v-model="form.home_hero_quote" rows="4" class="field-textarea text-sm leading-relaxed" placeholder="支持多行排版…" />
          </div>
          <div>
            <label class="field-label" for="hs-motto">名片座右铭</label>
            <textarea id="hs-motto" v-model="form.card_motto" rows="4" class="field-textarea text-sm leading-relaxed" />
          </div>
        </div>
      </section>

      <!-- 视觉素材 -->
      <section v-show="activeTab === 'visual'" class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-6">
        <div class="flex items-center gap-2 text-sm font-medium text-[var(--ink-soft)] pb-3 border-b border-[var(--rule)]">
          <ImageIcon class="w-4 h-4 text-[var(--ink-muted)]" /> 主视觉与头像预览
        </div>

        <div class="grid md:grid-cols-2 gap-6">
          <div class="space-y-3">
            <label class="field-label" for="hs-hero">主视觉图片（留空使用默认 hero.webp）</label>
            <div class="flex gap-2">
              <input id="hs-hero" v-model="form.home_hero_image" class="field-input flex-1 text-xs font-mono min-w-0" placeholder="/uploads/..." />
              <label class="inline-flex h-9 px-3 shrink-0 items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--rule-strong)] bg-[var(--paper-raised)] hover:bg-[var(--paper-wash)] text-xs cursor-pointer transition-colors">
                <Upload class="w-3.5 h-3.5" /> 上传
                <input type="file" accept="image/*" class="hidden" @change="onUpload('home_hero_image', $event)" />
              </label>
            </div>
            <div class="aspect-[16/9] rounded-[var(--r-md)] overflow-hidden border border-[var(--rule)] bg-[var(--paper-wash)] flex items-center justify-center">
              <img
                v-if="safeCover(form.home_hero_image)"
                :src="safeCover(form.home_hero_image)"
                alt="主视觉预览"
                class="w-full h-full object-cover"
              />
              <span v-else class="text-xs text-[var(--ink-muted)]">使用默认 hero.webp</span>
            </div>
          </div>

          <div class="space-y-3">
            <label class="field-label" for="hs-avatar">头像图片</label>
            <div class="flex gap-2">
              <input id="hs-avatar" v-model="form.avatar" class="field-input flex-1 text-xs font-mono min-w-0" placeholder="/uploads/..." />
              <label class="inline-flex h-9 px-3 shrink-0 items-center gap-1.5 rounded-[var(--r-sm)] border border-[var(--rule-strong)] bg-[var(--paper-raised)] hover:bg-[var(--paper-wash)] text-xs cursor-pointer transition-colors">
                <Upload class="w-3.5 h-3.5" /> 上传
                <input type="file" accept="image/*" class="hidden" @change="onUpload('avatar', $event)" />
              </label>
            </div>
            <div class="h-[180px] rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] flex items-center justify-center gap-5 px-5">
              <div class="w-24 h-24 rounded-full overflow-hidden border border-[var(--rule-strong)] bg-[var(--paper-wash)] shrink-0 flex items-center justify-center">
                <img
                  v-if="safeCover(form.avatar)"
                  :src="safeCover(form.avatar)"
                  alt="头像预览"
                  class="w-full h-full object-cover"
                />
                <span v-else class="font-display text-2xl text-[var(--ink-muted)]">{{ (form.site_name || 'X').slice(0, 1).toUpperCase() }}</span>
              </div>
              <div class="min-w-0">
                <div class="font-display text-lg truncate">{{ form.site_name || 'Xalor' }}</div>
                <div class="text-xs text-[var(--ink-muted)] mt-1 truncate">{{ form.card_tagline || '未设置职位' }}</div>
                <div class="text-xs font-data text-[var(--ink-muted)] mt-1 truncate">{{ form.card_location }}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 社交与链接 -->
      <section v-show="activeTab === 'links'" class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-5">
        <div class="flex items-center gap-2 text-sm font-medium text-[var(--ink-soft)] pb-3 border-b border-[var(--rule)]">
          <Globe class="w-4 h-4 text-[var(--ink-muted)]" /> 域名与社交入口
        </div>
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="field-label" for="hs-home-url">个人主页 URL</label><input id="hs-home-url" v-model="form.home_site_url" class="field-input font-mono text-xs" /></div>
          <div><label class="field-label" for="hs-site-url">博客 URL</label><input id="hs-site-url" v-model="form.site_url" class="field-input font-mono text-xs" /></div>
          <div><label class="field-label" for="hs-gh">GitHub URL</label><input id="hs-gh" v-model="form.social_github" class="field-input font-mono text-xs" /></div>
          <div><label class="field-label" for="hs-weibo">微博 URL</label><input id="hs-weibo" v-model="form.social_weibo" class="field-input font-mono text-xs" /></div>
        </div>
      </section>

      <!-- 公告与页脚 -->
      <section v-show="activeTab === 'footer'" class="p-6 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper-raised)] space-y-5">
        <div class="flex items-center gap-2 text-sm font-medium text-[var(--ink-soft)] pb-3 border-b border-[var(--rule)]">
          <Megaphone class="w-4 h-4 text-[var(--ink-muted)]" /> 公告条、页脚与备案
        </div>
        <div>
          <label class="field-label" for="hs-ann">全站公告条（留空不显示）</label>
          <textarea id="hs-ann" v-model="form.announcement" rows="2" class="field-textarea text-sm" />
        </div>
        <div>
          <label class="field-label" for="hs-footer">页脚文案</label>
          <textarea id="hs-footer" v-model="form.footer" rows="3" class="field-textarea text-sm" />
        </div>
        <div>
          <label class="field-label" for="hs-icp">备案号 ICP</label>
          <input id="hs-icp" v-model="form.icp" class="field-input font-mono text-xs max-w-sm" />
        </div>
      </section>
    </template>
  </form>
</template>
