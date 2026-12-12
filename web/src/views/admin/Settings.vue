<template>
  <div class="settings-page">
    <!-- 基本设置 -->
    <div class="setting-card card">
      <h3 class="card-title">基本设置</h3>
      <el-form :model="form" :label-position="isMobile ? 'top' : 'right'" :label-width="isMobile ? undefined : 110" class="setting-form">
        <el-form-item label="站点名称">
          <el-input v-model="form.site_name" maxlength="50" />
        </el-form-item>
        <el-form-item label="站点描述">
          <el-input v-model="form.site_desc" maxlength="200" />
        </el-form-item>
        <el-form-item label="站点公告">
          <el-input v-model="form.announcement" maxlength="200" placeholder="显示在顶部公告栏" />
        </el-form-item>
        <el-form-item label="页脚文案">
          <el-input v-model="form.footer" maxlength="200" placeholder="例如 © 2026 Xalor的小站（年份自动更新）" />
        </el-form-item>
        <el-form-item label="站点 URL">
          <el-input v-model="form.site_url" placeholder="https://blog.example.com（RSS/Sitemap/分享链接使用，留空自动推导）" />
        </el-form-item>
        <el-form-item label="分享卡片图">
          <el-input v-model="form.og_image" placeholder="/og-image.png（1200×630 宽幅；留空则用头像）" />
          <p class="field-hint">
            社交平台分享时显示的配图。**必须是绝对 URL 或站内绝对路径**（相对路径会被平台忽略），
            尺寸建议 1200×630。文章有封面时优先用封面。
          </p>
        </el-form-item>
        <el-form-item label="头像">
          <div class="avatar-field">
            <el-input v-model="form.avatar" placeholder="头像图片 URL" />
            <el-upload :show-file-list="false" :http-request="doUpload" accept="image/*">
              <el-button :loading="uploading">
                <template #icon><XIcon name="Upload" :size="15" /></template>
                上传
              </el-button>
            </el-upload>
            <img
              v-if="form.avatar"
              :src="form.avatar"
              alt="头像预览"
              class="avatar-preview"
              width="56"
              height="56"
              loading="lazy"
              decoding="async"
              @error="$event.target.style.display = 'none'"
              @load="$event.target.style.display = ''"
            />
          </div>
        </el-form-item>
      </el-form>
    </div>

    <!-- 社交链接 -->
    <div class="setting-card card">
      <h3 class="card-title">社交链接</h3>
      <el-form :model="form" :label-position="isMobile ? 'top' : 'right'" :label-width="isMobile ? undefined : 110" class="setting-form">
        <el-form-item label="GitHub">
          <el-input v-model="form.social_github" placeholder="https://github.com/你的账号" />
        </el-form-item>
        <el-form-item label="微博">
          <el-input v-model="form.social_weibo" placeholder="https://weibo.com/你的账号" />
        </el-form-item>
        <el-form-item label="邮箱">
          <el-input v-model="form.social_email" placeholder="you@example.com" />
        </el-form-item>
      </el-form>
    </div>

    <!-- 内容审核 -->
    <div class="setting-card card">
      <h3 class="card-title">评论与留言</h3>
      <el-form :label-position="isMobile ? 'top' : 'right'" :label-width="isMobile ? undefined : 150" class="setting-form">
        <el-form-item label="评论先审后发">
          <el-switch v-model="form.comment_moderation" />
        </el-form-item>
        <el-form-item label="留言先审后发">
          <el-switch v-model="form.message_moderation" />
        </el-form-item>
        <el-form-item label="AI 自动过滤垃圾内容">
          <el-switch v-model="form.ai_moderation" />
        </el-form-item>
        <el-form-item label="不确定时交由 AI 复核">
          <el-switch v-model="form.ai_llm_moderation" :disabled="!form.ai_moderation" />
          <span class="ai-status" :class="{ on: form.ai_llm_ready }">
            {{ form.ai_llm_ready ? '已配置模型' : '未配置模型' }}
          </span>
        </el-form-item>
        <el-form-item label="AI 模型配置">
          <div class="ai-config">
            <!-- 快捷预设：选择服务商自动填充接口与模型，仅需补填 API Key -->
            <div class="ai-config-row">
              <el-select
                :model-value="presetPick"
                placeholder="快捷预设：选择服务商快速填充"
                clearable
                class="ai-preset"
                @update:model-value="applyPreset"
              >
                <el-option v-for="p in AI_PRESETS" :key="p.name" :label="p.name" :value="p.name" />
              </el-select>
              <el-input v-model="form.ai_api_key" type="password" show-password placeholder="API Key" />
            </div>
            <el-input v-model="form.ai_base_url" placeholder="接口地址，如 https://api.openai.com/v1" />
            <el-input v-model="form.ai_model" placeholder="模型名，默认 gpt-5-mini（也支持 deepseek-reasoner / qwen-plus 等）" />
            <p v-if="isLegacyAiModel" class="ai-legacy-hint">
              检测到旧版模型「{{ form.ai_model }}」：现有配置仍可继续正常使用，建议在上方快捷预设中升级到主流推理模型。
            </p>
            <div class="ai-config-row three">
              <el-select v-model="form.ai_reasoning_effort" placeholder="推理强度（默认不传）" clearable class="ai-temp">
                <el-option label="轻度 · low（更快更省）" value="low" />
                <el-option label="均衡 · medium（推荐）" value="medium" />
                <el-option label="深度 · high（复杂任务）" value="high" />
              </el-select>
              <el-select v-model="form.ai_temperature" placeholder="创意程度" clearable class="ai-temp">
                <el-option label="保守 · 稳定可预测" value="0.3" />
                <el-option label="平衡 · 推荐" value="0.7" />
                <el-option label="发散 · 更有创意" value="1.2" />
              </el-select>
              <el-input v-model="form.ai_max_tokens" placeholder="输出上限 256-32768，默认 4096" />
            </div>
            <div class="ai-config-row">
              <el-input v-model="form.ai_ctx_chars" placeholder="正文字数上限 1000-100000，默认 20000" />
              <el-input v-model="form.ai_ctx_turns" placeholder="保留对话轮数 6-200，默认 48" />
            </div>
            <!-- 成本估算（A5）：按「每百万 token」填单价；不内置厂商价格，留空则用量页不显示金额 -->
            <div class="ai-config-row three">
              <el-input v-model="form.ai_price_input_per_m" placeholder="输入单价 / 百万 token（可留空）" />
              <el-input v-model="form.ai_price_output_per_m" placeholder="输出单价 / 百万 token（可留空）" />
              <el-input v-model="form.ai_price_currency" placeholder="币种，如 USD" />
            </div>
            <el-input
              v-model="form.ai_system_prompt"
              type="textarea"
              :rows="3"
              maxlength="3000"
              placeholder="自定义 AI 角色设定与文风（留空使用内置写作助手）"
            />
            <div class="ai-config-row">
              <el-button size="small" plain :loading="aiTesting" @click="testAiConfig">
                {{ aiTesting ? '测试中…' : '测试配置' }}
              </el-button>
              <span class="field-hint">用当前已保存的配置发一次最小请求，验证地址 / 密钥 / 模型名</span>
            </div>
          </div>
        </el-form-item>
        <el-form-item label="对话过长时自动总结">
          <el-switch v-model="form.ai_ctx_compress" />
        </el-form-item>
        <el-form-item label="网页搜索">
          <div class="ai-config">
            <div class="ai-config-row">
              <el-switch v-model="form.websearch_enabled" />
              <span class="ai-status" :class="{ on: websearchReady }">
                {{ websearchReady ? '已配置搜索服务' : '未配置搜索服务' }}
              </span>
            </div>
            <el-select v-model="form.websearch_provider" placeholder="选择搜索后端" class="ai-preset">
              <el-option
                v-for="p in WEBSEARCH_PROVIDERS"
                :key="p.value"
                :label="p.label"
                :value="p.value"
              />
            </el-select>
            <el-input
              v-if="form.websearch_provider === 'searxng'"
              v-model="form.websearch_base_url"
              placeholder="自建 SearXNG 地址，如 https://search.example.com（需开启 format=json，仅支持 https）"
            />
            <el-input
              v-model="form.websearch_api_key"
              type="password"
              show-password
              :placeholder="websearchKeyPlaceholder"
            />
            <p class="field-hint">{{ websearchHint }}</p>
          </div>
        </el-form-item>
        <el-form-item label="搜图图库">
          <div class="ai-config">
            <div class="ai-config-row">
              <el-select v-model="form.imagesearch_provider" placeholder="选择搜图来源" class="ai-preset">
                <el-option
                  v-for="p in IMAGESEARCH_PROVIDERS"
                  :key="p.value"
                  :label="p.label"
                  :value="p.value"
                />
              </el-select>
              <span class="ai-status" :class="{ on: imagesearchReady }">
                {{ imagesearchStatusText }}
              </span>
            </div>
            <el-input
              v-if="imagesearchNeedsKey"
              v-model="form.imagesearch_api_key"
              type="password"
              show-password
              :placeholder="imagesearchKeyPlaceholder"
            />
            <p class="field-hint">
              支持中文与英文搜图，结果强制附带许可协议、作者与来源页；若 Pexels / Unsplash 未填 Key 将自动降级至免 Key 图库（Openverse → Wikimedia）
            </p>
          </div>
        </el-form-item>
        <el-form-item label="友链审核">
          <el-switch :model-value="true" disabled />
        </el-form-item>
        <el-form-item label="RSS 全文输出">
          <el-switch v-model="form.rss_full_content" />
        </el-form-item>
        <el-form-item label="版权声明">
          <el-input
            v-model="form.copyright_text"
            type="textarea"
            :rows="2"
            maxlength="300"
            show-word-limit
            placeholder="留空使用默认 CC BY-NC 4.0 声明"
          />
        </el-form-item>
        <el-form-item label="ICP 备案号">
          <el-input v-model="form.icp" maxlength="50" placeholder="如 京ICP备00000000号（留空不显示）" />
        </el-form-item>
      </el-form>
    </div>

    <!-- 阅读与复制 -->
    <div class="setting-card card">
      <h3 class="card-title">阅读与复制</h3>
      <el-form :label-position="isMobile ? 'top' : 'right'" :label-width="isMobile ? undefined : 130" class="setting-form">
        <el-form-item label="允许复制">
          <el-switch v-model="form.allow_copy" />
        </el-form-item>
      </el-form>
    </div>

    <!-- 关于页 -->
    <div class="setting-card card">
      <h3 class="card-title">关于页内容（Markdown）</h3>
      <el-input
        v-model="form.about_content"
        type="textarea"
        :rows="12"
        maxlength="50000"
        show-word-limit
        class="about-editor"
        placeholder="支持 Markdown 语法…"
      />
      <div class="preview-block">
        <span class="preview-label">预览：</span>
        <div class="markdown-body about-preview" v-html="aboutHtml"></div>
      </div>
    </div>

    <!-- 修改密码 -->
    <div class="setting-card card">
      <h3 class="card-title">修改密码</h3>
      <el-form :model="pwdForm" :label-position="isMobile ? 'top' : 'right'" :label-width="isMobile ? undefined : 110" class="setting-form">
        <el-form-item label="旧密码">
          <el-input v-model="pwdForm.oldPassword" type="password" show-password />
        </el-form-item>
        <el-form-item label="新密码">
          <el-input v-model="pwdForm.newPassword" type="password" show-password placeholder="至少 8 位，且不能纯数字或纯字母" />
        </el-form-item>
        <el-form-item>
          <el-button type="warning" :loading="pwdLoading" @click="changePassword">修改密码</el-button>
        </el-form-item>
      </el-form>
    </div>

    <!-- 后台访问信息 -->
    <div class="setting-card card">
      <h3 class="card-title">后台访问信息</h3>
      <div class="admin-path-body">
        <p class="twofa-desc">
          本站后台使用秘钥路径（非固定 <code>/admin</code>），由服务端 <code>JWT_SECRET</code> 派生。
          记下并妥善保管此路径，配合用户名密码（建议开启两步验证）登录。
        </p>
        <div class="admin-path-row">
          <code class="admin-path-value">{{ fullAdminUrl }}</code>
          <el-button size="small" type="primary" plain @click="copyAdminUrl">复制地址</el-button>
        </div>
      </div>
    </div>

    <!-- 两步验证（TOTP） -->
    <div class="setting-card card">
      <h3 class="card-title">两步验证（TOTP）</h3>
      <div class="twofa-body">
        <div v-if="twoFaEnabled" class="twofa-enabled">
          <span class="twofa-badge"><XIcon name="ShieldCheck" :size="15" /> 已启用</span>
          <p class="twofa-desc">
            登录时需额外输入身份验证器中的 6 位动态码，即使密码泄露也无法登录。
          </p>
          <div class="twofa-action">
            <el-input
              v-model="disableCode"
              placeholder="输入当前动态码以关闭"
              maxlength="6"
              class="twofa-code-input"
            />
            <el-button type="danger" plain :loading="twoFaLoading" @click="disableTwoFa">关闭两步验证</el-button>
          </div>
        </div>

        <div v-else-if="twoFaSetupUri" class="twofa-setup">
          <div class="setup-grid">
            <div class="qr-wrap">
              <!-- 无法生成二维码图片，用文本形式展示密钥，用户可手动输入 -->
              <div class="qr-fallback">
                <XIcon name="QrCode" :size="30" />
                <span>密钥</span>
              </div>
              <code class="twofa-secret">{{ twoFaSecret }}</code>
              <el-button size="small" text type="primary" @click="copyTwoFaSecret">复制密钥</el-button>
            </div>
            <div class="setup-tips">
              <p class="tips-title">如何启用：</p>
              <ol class="tips-list">
                <li>打开身份验证器应用（如 Google Authenticator / 微软 Authenticator）</li>
                <li>选择「扫描二维码」或「手动输入密钥」</li>
                <li>将上方密钥手动输入，或直接使用下方链接</li>
                <li>输入应用生成的 6 位动态码完成启用</li>
              </ol>
              <a :href="twoFaSetupUri" target="_blank" rel="noopener noreferrer" class="otpauth-link">
                <XIcon name="ExternalLink" :size="13" /> 点击添加到验证器
              </a>
            </div>
          </div>
          <div class="twofa-action">
            <el-input
              v-model="setupCode"
              placeholder="输入 6 位动态码完成启用"
              maxlength="6"
              class="twofa-code-input"
            />
            <el-button type="primary" :loading="twoFaLoading" @click="verifyTwoFa">启用两步验证</el-button>
          </div>
        </div>

        <div v-else class="twofa-off">
          <p class="twofa-desc">
            两步验证可为后台登录提供第二道防线：密码 + 动态验证码双重校验。
            建议启用，防止密码泄露导致后台失守。
          </p>
          <el-button type="primary" plain :loading="twoFaLoading" @click="setupTwoFa">
            <template #icon><XIcon name="KeyRound" :size="15" /></template>
            立即开启
          </el-button>
        </div>
      </div>
    </div>

    <!-- 活跃会话 -->
    <div class="setting-card card">
      <h3 class="card-title">
        活跃会话
        <span class="card-hint">共 {{ sessions.length }} 个</span>
      </h3>
      <div class="session-body">
        <div v-if="!sessions.length" class="panel-empty">
          <p>暂无会话记录</p>
        </div>
        <div v-else class="session-list">
          <div v-for="s in sessions" :key="s.jti" class="session-item" :class="{ expired: s.expired || s.revoked }">
            <div class="session-info">
              <div class="session-device">
                <XIcon name="MonitorSmartphone" :size="15" />
                <span>{{ uaSummary(s.ua) }}</span>
                <el-tag v-if="s.current" size="small" type="success" effect="light">当前设备</el-tag>
                <el-tag v-else-if="s.revoked" size="small" type="danger" effect="light">已撤销</el-tag>
                <el-tag v-else-if="s.expired" size="small" type="info" effect="light">已过期</el-tag>
              </div>
              <div class="session-meta">
                <span>IP {{ s.ip || '未知' }}</span>
                <span>登录于 {{ formatTime(s.created_at) }}</span>
                <span>到期 {{ formatTime(s.expires_at) }}</span>
              </div>
            </div>
            <el-button
              v-if="!s.current && !s.revoked && !s.expired"
              size="small"
              type="danger"
              plain
              :loading="revokingJti === s.jti"
              @click="revokeOne(s.jti)"
            >
              强制下线
            </el-button>
          </div>
        </div>
        <div v-if="sessions.length > 1" class="session-actions">
          <el-button size="small" type="danger" plain :loading="loggingOutAll" @click="logoutAll">
            注销其他全部设备
          </el-button>
        </div>
      </div>
    </div>

    <!-- 保存与备份 -->
    <div class="save-bar">
      <el-button type="primary" size="large" :loading="saving" @click="save">保存全部设置</el-button>
      <!-- 33 个字段，改坏了没法一键回到上次保存的状态 ——
           原先只能自己回忆原值、或者想到「刷新页面」这个隐晦办法。
           这里给一个显式的出口：重新拉一次服务端配置覆盖表单。 -->
      <el-button size="large" plain :loading="reverting" @click="revertChanges">放弃修改</el-button>
      <el-button size="large" plain :loading="backupLoading" @click="exportBackup">
        <template #icon><XIcon name="Download" :size="15" /></template>
        导出备份
      </el-button>
      <el-button size="large" plain :loading="backupLoading" @click="$refs.importInput?.click()">
        <template #icon><XIcon name="Upload" :size="15" /></template>
        导入备份
      </el-button>
      <input ref="importInput" type="file" accept="application/json,.json" class="hidden-file" @change="importBackup" />
      <el-button size="large" plain :loading="mailTesting" :title="'校验 SMTP 配置（SMTP_HOST/USER/PASS）并发送测试信'"
        @click="testMail">
        <template #icon><XIcon name="Mail" :size="15" /></template>
        测试通知邮件
      </el-button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { useRouter, onBeforeRouteLeave } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import XIcon from '@/components/ui/XIcon.vue';
import { settingsApi, uploadApi, authApi } from '@/api';
import { renderMarkdown } from '@/utils/markdown';
import { ensureMarkdownStyles } from '@/styles/markdown';

// 正文样式按需注入（D6）：这些页面渲染 Markdown，入口不再静态加载 markdown.css
ensureMarkdownStyles();
import { formatDateTime } from '@/utils/format';
import { getCachedAdminPath, getAdminPath } from '@/utils/adminPath';
import { ensurePass } from '@/utils/pass';
import { signedFetch } from '@/utils/signedFetch';
import { useAuthStore } from '@/stores/auth';
import { useSiteStore } from '@/stores/site';
import { useIsMobile } from '@/composables/useMedia';
import { downloadBlob } from '@/utils/download';

const router = useRouter();
const auth = useAuthStore();
const form = ref({});

/**
 * 未保存修改保护。
 *
 * 为什么必须有：这个页面有 20+ 个可见输入控件（整页 37 个）。实测在改动其中一个
 * 字段后点侧栏「仪表盘」，**页面直接走了，没有任何提示，改动静默消失**。
 * 后台的「站点设置」是最容易踩到的丢数据场景 —— 改了半天标题、SEO、备案号，
 * 手滑点错一个导航就全没了，而且没有任何信号。
 *
 * 做法与 SecurityManage 的 cfgDirty 一致：
 * - 每次从服务端加载后存一份 JSON 基线；任何加载路径都必须调用 setBaseline()，
 *   否则「刚打开就提示未保存」会变成新的骚扰；
 * - 用 JSON 比较而不是逐字段 watch：字段太多，逐个 watch 又长又容易漏；
 * - 路由离开与 beforeunload 两处都要拦，前者管站内跳转，后者管刷新/关标签页。
 */
let baseline = '';
const dirty = ref(false);

/** 记录基线（所有 form.value = ... 之后都要调用） */
function setBaseline(data) {
  baseline = JSON.stringify(data || {});
  dirty.value = false;
}

watch(
  form,
  () => {
    if (!baseline) return; // 还没加载完，不算修改
    dirty.value = JSON.stringify(form.value) !== baseline;
  },
  { deep: true }
);

/** 站内跳转拦截：与文章编辑页保持同一套确认文案 */
onBeforeRouteLeave(async () => {
  if (!dirty.value) return true;
  try {
    await ElMessageBox.confirm(
      '站点设置还有尚未保存的修改，离开将丢失本次更改，是否确定离开？',
      '未保存提示',
      { confirmButtonText: '确定离开', cancelButtonText: '继续编辑', type: 'warning' }
    );
    return true;
  } catch (e) {
    return false;
  }
});

/** 刷新 / 关标签页拦截：浏览器只允许自定义提示文案，不能省略 */
function onBeforeUnload(e) {
  if (!dirty.value) return;
  e.preventDefault();
  e.returnValue = '';
}
onMounted(() => window.addEventListener('beforeunload', onBeforeUnload));
onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload));
const isMobile = useIsMobile();

/** 网页搜索后端选项 */
const WEBSEARCH_PROVIDERS = [
  { value: 'tavily', label: 'Tavily（AI 搜索 API）', keyPlaceholder: 'Tavily API Key（tavily.com 申请，留空表示不修改）', hint: '开启后前台「问这篇」与写作助手可联网查证；未配置 Key 时模型不会看到搜索工具' },
  { value: 'brave', label: 'Brave Search API', keyPlaceholder: 'Brave Search API Key（X-Subscription-Token，留空表示不修改）', hint: '使用 Brave Search 官方 Web Search API；未配置 Key 时模型不会看到搜索工具' },
  { value: 'exa', label: 'Exa Search API', keyPlaceholder: 'Exa API Key（exa.ai 申请，留空表示不修改）', hint: '使用 Exa 语义检索 API；未配置 Key 时模型不会看到搜索工具' },
  { value: 'searxng', label: '自建 SearXNG（免第三方账号）', keyPlaceholder: '可选：Bearer 鉴权 Token（无鉴权可留空）', hint: '指向自建 SearXNG 实例（需 https 且非内网 IP，并开启 format=json）；无需注册第三方搜索账号' },
];

/** 搜图图库选项 */
const IMAGESEARCH_PROVIDERS = [
  { value: 'auto', label: '自动 · Openverse 优先，Wikimedia 兜底（免 Key 推荐）' },
  { value: 'openverse', label: 'Openverse（免 Key，CC 许可图库）' },
  { value: 'pexels', label: 'Pexels（免费 Key，缺 Key 自动降级免 Key）' },
  { value: 'unsplash', label: 'Unsplash（免费 Key，缺 Key 自动降级免 Key）' },
  { value: 'wikimedia', label: 'Wikimedia Commons（免 Key，CC 许可）' },
];

const LEGACY_MODEL_NAMES = ['gpt-4o-mini', 'gpt-3.5-turbo', 'gpt-4-turbo', 'gpt-4', 'moonshot-v1-8k', 'moonshot-v1-32k'];
const isLegacyAiModel = computed(() => {
  const m = String(form.value.ai_model || '').trim().toLowerCase();
  if (!m) return false;
  return LEGACY_MODEL_NAMES.some((old) => m === old || m.startsWith(`${old}-`));
});

const currentWebsearchMeta = computed(() => (
  WEBSEARCH_PROVIDERS.find((p) => p.value === (form.value.websearch_provider || 'tavily')) || WEBSEARCH_PROVIDERS[0]
));
const websearchKeyPlaceholder = computed(() => currentWebsearchMeta.value.keyPlaceholder);
const websearchHint = computed(() => currentWebsearchMeta.value.hint);

/** 网页搜索是否可用：SearXNG 看 https 地址；API 类看服务端下发 websearch_ready 或本次新填的 Key */
const websearchReady = computed(() => {
  if (form.value.websearch_provider === 'searxng') {
    return /^https:\/\/[^\s]+$/i.test(String(form.value.websearch_base_url || '').trim());
  }
  return !!(form.value.websearch_ready || form.value.websearch_api_key);
});

const imagesearchNeedsKey = computed(() => ['pexels', 'unsplash'].includes(form.value.imagesearch_provider));
const imagesearchHasKey = computed(() => !!(form.value.imagesearch_key_configured || form.value.imagesearch_api_key));
const imagesearchReady = computed(() => !imagesearchNeedsKey.value || imagesearchHasKey.value);
const imagesearchStatusText = computed(() => {
  if (!imagesearchNeedsKey.value) return '免 Key 可用';
  return imagesearchHasKey.value ? '已配置 Key' : '未配 Key（自动降级）';
});
const imagesearchKeyPlaceholder = computed(() => (
  form.value.imagesearch_provider === 'unsplash'
    ? 'Unsplash Access Key（留空表示不修改；缺 Key 将降级到免 Key 图库）'
    : 'Pexels API Key（留空表示不修改；缺 Key 将降级到免 Key 图库）'
));

/** 快捷预设：选服务商 → 自动填接口地址、主流模型名与推荐推理参数（API Key 仍需自己填） */
const AI_PRESETS = [
  { name: 'OpenAI（默认推理 · gpt-5-mini）', base: 'https://api.openai.com/v1', model: 'gpt-5-mini', reasoning: 'medium' },
  { name: 'DeepSeek 推理（deepseek-reasoner）', base: 'https://api.deepseek.com/v1', model: 'deepseek-reasoner', reasoning: '' },
  { name: 'DeepSeek 对话（deepseek-chat）', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat', reasoning: '' },
  { name: 'Google Gemini（gemini-2.5-flash）', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', reasoning: 'medium' },
  { name: '通义千问（qwen-plus）', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', reasoning: '' },
  { name: 'OpenRouter（openai/gpt-5-mini）', base: 'https://openrouter.ai/api/v1', model: 'openai/gpt-5-mini', reasoning: 'medium' },
];
const presetPick = ref('');

function applyPreset(name) {
  const p = AI_PRESETS.find((x) => x.name === name);
  if (!p) return;
  form.value.ai_base_url = p.base;
  form.value.ai_model = p.model;
  form.value.ai_reasoning_effort = p.reasoning || '';
  presetPick.value = name;
}

/**
 * 测试模型配置（A6）：只发一次最小请求，不改任何设置。
 *
 * 服务端读的是**已保存**的配置 —— 表单里刚改还没保存的值不会生效。
 * 提示里写明这一点，避免「测试失败 → 以为表单填错了」的误判。
 */
const aiTesting = ref(false);
async function testAiConfig() {
  if (aiTesting.value) return;
  aiTesting.value = true;
  try {
    await ensurePass();
    const key = getCachedAdminPath();
    const res = await signedFetch(`/api/${key}/ai/test`, { method: 'POST', body: {} });
    const json = await res.json().catch(() => null);
    if (json?.code === 0) {
      const ms = json.data?.ms;
      const model = json.data?.model;
      ElMessage.success(`模型可用${model ? `（${model}）` : ''}${Number.isFinite(ms) ? `，${ms} ms` : ''}`);
    } else {
      ElMessage.error(json?.message || '模型不可用，请检查地址、密钥与模型名');
    }
  } catch (e) {
    ElMessage.error('测试请求失败，请检查网络与后台路径');
  } finally {
    aiTesting.value = false;
  }
}
const saving = ref(false);
const uploading = ref(false);

const pwdForm = ref({ oldPassword: '', newPassword: '' });
const pwdLoading = ref(false);

// 两步验证状态
const twoFaEnabled = ref(false);
const twoFaSetupUri = ref('');
const twoFaSecret = ref('');
const setupCode = ref('');
const disableCode = ref('');
const twoFaLoading = ref(false);

/**
 * 改密或变更两步验证后，服务端会立即撤销当前令牌。
 * 此处只清理本地状态并回到实例对应的动态登录路径，不重复发送 logout。
 */
async function requireFreshLogin(message) {
  const key = getCachedAdminPath() || await getAdminPath();
  auth.clearSession();
  ElMessage.success(`${message}，请重新登录`);
  await router.replace(key ? `/${key}/login` : '/');
}

const aboutHtml = computed(() => renderMarkdown(form.value.about_content || ''));

// 活跃会话管理
const sessions = ref([]);
const revokingJti = ref('');
const loggingOutAll = ref(false);

/** UA 摘要：提取系统 + 浏览器（保持轻量，不引解析库） */
function uaSummary(ua) {
  const s = String(ua || '');
  const os = (s.match(/\(([^)]*)\)/) || [])[1]?.split(';')[0]?.trim() || '';
  const browser = (s.match(/(Chrome|Firefox|Safari|Edg\/|Edge|Opera|OPR)\/?\s*[\d.]+/) || [])[1]?.replace('Edg', 'Edge') || '';
  return [os, browser].filter(Boolean).join(' · ') || '未知设备';
}

function formatTime(t) {
  return formatDateTime(t);
}

async function loadSessions() {
  try {
    const list = await authApi.sessions();
    const now = Date.now();
    sessions.value = list.map((s) => ({
      ...s,
      expired: !s.revoked && new Date(s.expires_at).getTime() < now,
    }));
  } catch (e) {
    /* 拦截器已提示 */
  }
}

async function revokeOne(jti) {
  revokingJti.value = jti;
  try {
    await authApi.revokeSession(jti);
    ElMessage.success('已强制该设备下线');
    await loadSessions();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    revokingJti.value = '';
  }
}

async function logoutAll() {
  try {
    await ElMessageBox.confirm('将退出当前账号在其他所有设备上的登录，确定继续？', '退出其他设备', {
      type: 'warning',
      confirmButtonText: '退出',
      cancelButtonText: '取消',
    });
  } catch (e) {
    return; /* 用户取消 */
  }
  loggingOutAll.value = true;
  try {
    await authApi.logoutAll();
    ElMessage.success('已注销其他全部设备');
    await loadSessions();
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    loggingOutAll.value = false;
  }
}

// 后台访问信息
const adminPathVal = ref(getCachedAdminPath());
const fullAdminUrl = computed(() => {
  if (!adminPathVal.value) return '';
  return `${window.location.origin}${window.location.pathname}#/${adminPathVal.value}`;
});

async function copyAdminUrl() {
  if (!adminPathVal.value) {
    adminPathVal.value = await getAdminPath();
  }
  const url = fullAdminUrl.value;
  if (!url) return ElMessage.warning('后台路径尚未加载，请稍后重试');
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
    } else {
      fallbackCopy(url);
    }
    ElMessage.success('后台地址已复制');
  } catch (e) {
    try {
      fallbackCopy(url);
      ElMessage.success('后台地址已复制');
    } catch (err) {
      ElMessage.warning('复制失败，请手动选中复制');
    }
  }
}

/** 复制两步验证密钥到剪贴板 */
async function copyTwoFaSecret() {
  if (!twoFaSecret.value) return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(twoFaSecret.value);
    } else {
      fallbackCopy(twoFaSecret.value);
    }
    ElMessage.success('密钥已复制');
  } catch (e) {
    try {
      fallbackCopy(twoFaSecret.value);
      ElMessage.success('密钥已复制');
    } catch (err) {
      ElMessage.warning('复制失败，请手动选中复制');
    }
  }
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
}

/** 生成两步验证密钥 */
async function setupTwoFa() {
  let password = '';
  try {
    const prompt = await ElMessageBox.prompt('请输入当前登录密码，用于确认开启两步验证', '安全确认', {
      inputType: 'password',
      inputPlaceholder: '当前登录密码',
      confirmButtonText: '确认',
      cancelButtonText: '取消',
    });
    password = String(prompt.value || '');
  } catch (e) {
    return; // 用户取消
  }
  if (!password) return ElMessage.warning('请输入当前登录密码');

  twoFaLoading.value = true;
  try {
    const res = await authApi.twoFaSetup(password);
    twoFaSecret.value = res.secret;
    twoFaSetupUri.value = res.uri;
    ElMessage.success('密钥已生成，请在验证器应用中添加');
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    twoFaLoading.value = false;
  }
}

/** 输入动态码完成启用 */
async function verifyTwoFa() {
  if (!/^\d{6}$/.test(setupCode.value)) return ElMessage.warning('请输入 6 位动态码');
  twoFaLoading.value = true;
  try {
    await authApi.twoFaVerify(setupCode.value);
    twoFaEnabled.value = true;
    twoFaSetupUri.value = '';
    twoFaSecret.value = '';
    setupCode.value = '';
    await requireFreshLogin('两步验证已启用');
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    twoFaLoading.value = false;
  }
}

/** 输入动态码关闭两步验证 */
async function disableTwoFa() {
  if (!/^\d{6}$/.test(disableCode.value)) return ElMessage.warning('请输入 6 位动态码');
  twoFaLoading.value = true;
  try {
    await authApi.twoFaDisable(disableCode.value);
    twoFaEnabled.value = false;
    disableCode.value = '';
    await requireFreshLogin('两步验证已关闭');
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    twoFaLoading.value = false;
  }
}

async function doUpload({ file }) {
  uploading.value = true;
  try {
    const res = await uploadApi.upload(file);
    form.value.avatar = res.url;
    ElMessage.success('头像上传成功');
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    uploading.value = false;
  }
}

const reverting = ref(false);

/**
 * 放弃未保存的修改：重新拉一次服务端配置覆盖表单。
 *
 * 为什么需要：这一页有 33 个字段。改坏其中一个之后，
 * 原先没有任何显式出口 —— 只能自己回忆原值，或者想到「刷新页面」这个隐晦办法
 * （刷新确实会丢弃改动，但那是浏览器的行为，不是页面告诉你的）。
 * 这里复用它本来就有的一套东西：`dirty` 判断有没有改动、`setBaseline` 重置基线，
 * 所以不会在这个已经很绕的状态机上再加一套独立逻辑。
 */
async function revertChanges() {
  if (!dirty.value) {
    ElMessage.info('当前没有未保存的修改');
    return;
  }
  try {
    await ElMessageBox.confirm(
      '将丢弃所有未保存的修改，恢复到上次保存的设置。继续？',
      '放弃修改',
      { type: 'warning', confirmButtonText: '放弃修改', cancelButtonText: '继续编辑' }
    );
  } catch (e) {
    return;
  }
  reverting.value = true;
  try {
    form.value = await settingsApi.get();
    setBaseline(form.value);
    ElMessage.success('已恢复为上次保存的设置');
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    reverting.value = false;
  }
}

async function save() {
  /**
   * site_url 格式校验：影响 RSS/Sitemap/分享页链接，非法值直接拦截。
   *
   * ⚠ 必须与 server/src/utils/settings.js 的 saveSettings 判据**完全一致**，
   * 否则会出现「提示已保存、值其实没变」的静默失败：
   * 服务端对 site_url 是 `safeUrl()` + `if (u.search || u.hash) continue;`
   * —— 带 query 或 hash 的 URL 会被**静默丢弃**（continue，不报错，整个请求仍返回成功）。
   * 而前端原来只查协议前缀，于是填 `https://blog.x.com/?ref=1` 点保存：
   * 弹「设置已保存」，刷新后值又变回旧的，用户完全不知道为什么。
   */
  if (form.value.site_url) {
    const raw = String(form.value.site_url).trim();
    if (!/^https?:\/\//i.test(raw)) {
      return ElMessage.warning('站点 URL 需以 http:// 或 https:// 开头');
    }
    // 与服务端同一判据：URL 里不能带 query / hash（它们会让 RSS/Sitemap
    // 里的每条链接都被拼上同一个参数，且 og:url 与 canonical 会互相矛盾）
    try {
      const u = new URL(raw);
      if (u.search || u.hash) {
        return ElMessage.warning('站点 URL 不能带查询参数（?）或锚点（#），请只填到域名');
      }
    } catch (e) {
      return ElMessage.warning('站点 URL 格式不合法');
    }
  }
  saving.value = true;
  try {
    const saved = await settingsApi.save(form.value);
    // 密钥不回显：保存后立刻清掉表单里的明文，避免残留在内存里被再次提交
    if (form.value.ai_api_key) form.value.ai_api_key = '';
    if (form.value.websearch_api_key) form.value.websearch_api_key = '';
    if (form.value.imagesearch_api_key) form.value.imagesearch_api_key = '';
    // 前台站点数据有 60s 缓存：保存后主动失效并刷新，前台立即生效
    const site = useSiteStore();
    site.loaded = false;
    await site.fetchSettings();
    // **保存成功后必须重置基线**，否则 dirty 仍为 true ——
    // 实测：改字段 → 保存（提示「设置已保存」）→ 点离开，仍被「尚有未保存的修改」拦住。
    // 那是明显的误报：用户刚保存过，页面却说没保存。
    // 放在清空密钥之后，因为清空密钥本身也是一次 form 变更。
    setBaseline(form.value);
    // 服务端会把「未通过校验、保持原值」的字段放在 rejected 里（saveSettings 的每个
    // 校验分支都是静默 continue）。不提示的话用户会以为配置生效了，然后去别处排查。
    if (saved && Array.isArray(saved.rejected) && saved.rejected.length) {
      ElMessage.warning({
        message: `已保存，但 ${saved.rejected.length} 个字段未通过校验、保持原值：${saved.rejected.map((r) => r.key).join('、')}`,
        duration: 6000,
        showClose: true,
      });
    } else {
      ElMessage.success('设置已保存');
    }
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    saving.value = false;
  }
}

/** 导出设置备份（JSON 下载，原生 fetch 绕过拦截器） */
const backupLoading = ref(false);
async function exportBackup() {
  if (backupLoading.value) return;
  backupLoading.value = true;
  try {
    await ensurePass();
    const key = getCachedAdminPath();
    const resp = await signedFetch(`/api/${key}/settings/export`);
    if (!resp.ok) {
      ElMessage.error('导出失败，请重试');
      return;
    }
    const blob = await resp.blob();
    downloadBlob(blob, 'settings-backup.json');
  } catch (e) {
    ElMessage.error('导出失败，请重试');
  } finally {
    backupLoading.value = false;
  }
}

/** 测试通知邮件：校验 SMTP 配置并发送测试信（仅校验与发送，不改任何设置） */
const mailTesting = ref(false);
async function testMail() {
  if (mailTesting.value) return;
  mailTesting.value = true;
  try {
    const res = await settingsApi.testMail();
    ElMessage.success(res?.message || '测试邮件已发送');
  } catch (e) {
    /* 拦截器已提示（未配置 SMTP 或发送失败均给出明确原因） */
  } finally {
    mailTesting.value = false;
  }
}

/** 导入设置备份（JSON 文件 → 白名单校验入库 → 刷新表单） */
async function importBackup(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const res = await settingsApi.importBackup(data);
    ElMessage.success(res?.message || '导入成功');
    // 重新拉取设置并刷新站点缓存
    form.value = await settingsApi.get();
    setBaseline(form.value);
    const site = useSiteStore();
    site.loaded = false;
    await site.fetchSettings();
  } catch (err) {
    ElMessage.error(err?.response?.data?.message || '导入失败，请检查备份文件');
  }
}

async function changePassword() {
  if (!pwdForm.value.oldPassword) return ElMessage.warning('请输入旧密码');
  if (!pwdForm.value.newPassword || pwdForm.value.newPassword.length < 8) {
    return ElMessage.warning('新密码至少 8 位');
  }
  pwdLoading.value = true;
  try {
    await authApi.changePassword(pwdForm.value);
    pwdForm.value = { oldPassword: '', newPassword: '' };
    await requireFreshLogin('密码修改成功');
  } catch (e) {
    /* 拦截器已提示 */
  } finally {
    pwdLoading.value = false;
  }
}

onMounted(async () => {
  form.value = await settingsApi.get();
  setBaseline(form.value);
  // 加载两步验证状态
  try {
    const st = await authApi.twoFaStatus();
    twoFaEnabled.value = st.enabled === true;
  } catch (e) {
    /* 忽略 */
  }
  loadSessions();
});
</script>

<style scoped>
.settings-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 860px;
}

.setting-card {
  padding: 24px 28px;
}

.card-title {
  font-size: 1.05rem;
  font-weight: 700;
  margin-bottom: 20px;
  padding-left: 12px;
  border-left: 4px solid var(--accent);
  border-radius: 2px;
  display: flex;
  align-items: center;
  gap: 10px;
}

.card-hint {
  font-size: 12px;
  font-weight: 400;
  color: var(--text-3);
}

/* 活跃会话面板 */
.session-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.session-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.session-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--border, rgba(128, 128, 128, 0.2));
  border-radius: 10px;
  background: var(--bg-soft);
}

.session-item.expired {
  opacity: 0.55;
}

.session-device {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 13px;
}

.session-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-3);
}

.session-actions {
  padding-top: 2px;
}

.setting-form {
  max-width: 560px;
}

/* 头像预览（加载失败自动隐藏） */
.avatar-preview {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  object-fit: cover;
  border: 2px solid var(--border);
  flex-shrink: 0;
}

.avatar-field {
  display: flex;
  gap: 10px;
  width: 100%;
  flex-wrap: wrap;
}

.about-editor :deep(textarea) {
  font-family: 'JetBrains Mono', Consolas, monospace;
  font-size: 0.92rem;
  line-height: 1.7;
}

.preview-block {
  margin-top: 16px;
  border-top: 1px dashed var(--border);
  padding-top: 16px;
}

.preview-label {
  font-size: 0.85rem;
  color: var(--text-3);
  margin-bottom: 8px;
  display: block;
}

.about-preview {
  max-height: 320px;
  overflow-y: auto;
  padding: 16px;
  background: var(--bg);
  border-radius: 10px;
}

.save-bar {
  text-align: center;
  padding: 8px 0 24px;
}

/* ============ 两步验证 ============ */
.twofa-body {
  max-width: 640px;
}

.twofa-desc {
  color: var(--text-2);
  font-size: 0.9rem;
  line-height: 1.8;
  margin-bottom: 14px;
}

.twofa-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--teal) 12%, transparent);
  color: var(--teal);
  font-size: 0.82rem;
  font-weight: 700;
  margin-bottom: 12px;
}

.twofa-action {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
  flex-wrap: wrap;
}

.twofa-code-input {
  width: 220px;
}

.setup-grid {
  display: flex;
  gap: 22px;
  align-items: flex-start;
  flex-wrap: wrap;
}

.qr-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 16px;
  border: 1px dashed var(--border);
  border-radius: 12px;
  background: var(--bg);
}

.qr-fallback {
  width: 96px;
  height: 96px;
  border-radius: 12px;
  background: var(--card);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--text-3);
  font-size: 0.72rem;
}

.twofa-secret {
  font-family: var(--font-mono);
  font-size: 0.72rem;
  letter-spacing: 0.08em;
  background: var(--bg-soft);
  padding: 6px 10px;
  border-radius: 6px;
  word-break: break-all;
  user-select: all;
}

.setup-tips {
  flex: 1;
  min-width: 240px;
}

.tips-title {
  font-weight: 650;
  margin-bottom: 8px;
}

.tips-list {
  padding-left: 20px;
  color: var(--text-2);
  font-size: 0.88rem;
  line-height: 2;
}

.otpauth-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 10px;
  color: var(--accent-text);
  font-size: 0.88rem;
}

.otpauth-link:hover {
  text-decoration: underline;
}

/* AI 复核状态：一行极简徽标 */
.ai-status {
  margin-left: 10px;
  font-size: 0.72rem;
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--text-3);
  background: var(--bg-soft);
}

.ai-status.on {
  color: var(--accent-text);
  background: color-mix(in srgb, var(--accent) 14%, transparent);
}

/* 表单项下的弱化提示文字 */
.field-hint {
  grid-column: 1 / -1;
  font-size: 0.74rem;
  color: var(--text-3);
  line-height: 1.5;
}

/* AI 模型配置：接口/模型+密钥/温度+输出 纵排，自定义提示词垫底 */
.ai-config {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  max-width: 520px;
}

/* 一行说明这套模型给哪些功能用（避免以为助手/审核各配一套） */
.ai-scope {
  margin: 0 0 2px;
  font-size: 0.78rem;
  color: var(--text-3);
}

.ai-legacy-hint {
  margin: 0;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 0.76rem;
  line-height: 1.5;
  color: var(--accent-text);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}

.ai-config-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.ai-config-row.three {
  grid-template-columns: 1fr 1fr 0.7fr;
}

@media (max-width: 820px) {
  .ai-config-row {
    grid-template-columns: 1fr;
  }
}

.ai-preset {
  width: 100%;
}

.ai-temp {
  width: 100%;
}

/* 后台访问信息 */
.admin-path-body {
  max-width: 640px;
}

.admin-path-body code {
  font-family: var(--font-mono);
  font-size: 0.86em;
  background: var(--bg-soft);
  padding: 1px 6px;
  border-radius: 5px;
}

.admin-path-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.admin-path-value {
  font-family: var(--font-mono);
  font-size: 0.85rem;
  background: var(--bg-soft);
  border: 1px dashed var(--border);
  padding: 8px 14px;
  border-radius: 8px;
  word-break: break-all;
  user-select: all;
  color: var(--text-2);
}

/* 隐藏文件输入（导入备份） */
.hidden-file {
  display: none;
}

</style>
