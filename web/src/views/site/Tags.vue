<template>
  <div class="tags-page">
    <div class="container narrow">
      <div class="page-head fade-up">
        <p class="eyebrow">TAGS</p>
        <h1>标签云</h1>
        <p class="lead">共 {{ tags.length }} 个标签</p>
      </div>

      <SkeletonList v-if="loading" :count="4" :cover="false" class="tags-loading" />

      <div v-else-if="failed" class="empty-state state-error" role="alert">
        <div class="icon-wrap"><XIcon name="ShieldAlert" :size="30" /></div>
        <p>标签加载失败，可能是网络波动或服务暂时不可用</p>
        <button class="search-btn retry-btn" @click="load">重试</button>
      </div>

      <div v-else-if="!tags.length" class="empty-state">
        <div class="icon-wrap"><XIcon name="Tags" :size="30" /></div>
        <p>还没有任何标签</p>
        <p class="empty-hint">文章发布后，标签会自动出现在这里</p>
      </div>

      <div v-else class="cloud" v-reveal>
        <!-- 零文章的标签渲染成 span 而不是链接。
             实测标签云里「# 旅行 0」「# 产品 0」是可点击的 router-link，
             点进去得到一个「没有匹配的文章」空页 —— 读者点了个东西，什么也没有。
             计数为 0 本身就说明不该点，所以直接不做成链接；
             同时给 aria-disabled 和说明，读屏也知道它暂时没有内容。 -->
        <template v-for="tag in tags" :key="tag.id">
          <span
            v-if="!tag.article_count"
            class="cloud-item is-empty weight-1"
            :aria-label="`${tag.name}，暂无文章`"
          >
            # {{ tag.name }}
            <span class="cloud-count">0</span>
          </span>
          <router-link
            v-else
            :to="{ path: '/articles', query: { tag: tag.slug } }"
            class="cloud-item"
            :class="'weight-' + weightClass(tag.article_count)"
          >
            # {{ tag.name }}
            <span class="cloud-count">{{ tag.article_count }}</span>
          </router-link>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, watchEffect } from 'vue';
import { tagApi } from '@/api';
import { useSiteStore } from '@/stores/site';
import { applyPageMeta } from '@/utils/pageMeta';

const site = useSiteStore();

// 浏览器标签页标题
watchEffect(() => {
  const siteName = site.settings.site_name || 'Xalor的小站';
  const pageTitle = '标签云';
  document.title = `${pageTitle} · ${siteName}`;
  // 元信息与标题同源设置：canonical / og:url / og:image 缺一都会让分享卡片降级

  applyPageMeta({ title: pageTitle, description: '全部标签，按文章数量排序', path: '/tags', site });
});

const tags = ref([]);
const loading = ref(true);
const failed = ref(false);

// 按文章数分为 4 档字重，形成自然的云形
function weightClass(count) {
  const max = Math.max(...tags.value.map((t) => t.article_count), 1);
  const ratio = count / max;
  if (ratio >= 0.75) return 'xl';
  if (ratio >= 0.45) return 'lg';
  if (ratio >= 0.2) return 'md';
  return 'sm';
}

async function load() {
  loading.value = true;
  failed.value = false;
  try {
    tags.value = await tagApi.list();
  } catch (e) {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.tags-page {
  padding-bottom: 60px;
}

.narrow {
  max-width: 720px;
}

.page-head .eyebrow {
  font-size: 0.74rem;
  font-weight: 700;
  letter-spacing: 0.22em;
  color: var(--accent-text);
  text-transform: uppercase;
  margin-bottom: 12px;
}

/* 标签云：字号分级 + 细描边 */
.cloud {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 12px;
  justify-content: flex-start;
  padding: 24px 0 40px;
}

.cloud-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 16px;
  border-radius: 999px;
  border: 1px solid var(--ed-border);
  color: var(--text-2);
  background: transparent;
  line-height: 1.4;
  transition: color var(--dur) var(--ease), border-color var(--dur) var(--ease),
    background var(--dur) var(--ease), transform var(--dur) var(--ease);
}

/* 零文章的标签：不可点，视觉上也要说明白（否则看起来和可点的没区别） */
.cloud-item.is-empty {
  opacity: 0.5;
  cursor: default;
  /* 覆盖掉 hover 反馈 —— 它不可点，就不该有「可以点」的暗示 */
}

.cloud-item.is-empty:hover {
  color: var(--text-2);
  background: var(--card);
  transform: none;
}

.cloud-item:hover {
  color: var(--white);
  border-color: var(--accent);
  background: var(--accent-fill);
  transform: translateY(-1px);
}

.cloud-item:hover .cloud-count {
  color: rgba(255, 255, 255, 0.82);
}

.cloud-count {
  font-family: var(--font-mono);
  font-size: 0.7em;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.weight-sm {
  font-size: 0.85rem;
}

.weight-md {
  font-size: 1rem;
  font-weight: 550;
}

.weight-lg {
  font-family: var(--font-serif);
  font-size: 1.18rem;
  font-weight: 650;
}

.weight-xl {
  font-family: var(--font-serif);
  font-size: 1.42rem;
  font-weight: 700;
  color: var(--text);
}
</style>
