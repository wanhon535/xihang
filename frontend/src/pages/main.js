import { setWorkspaceUser } from '../shell.js';
import { api, createSsoUrl, logout, redirectToLogin, requireUser } from '../api.js';
import { API_BASE_URL } from '../config.js';

const content = document.querySelector('#content');
const userName = document.querySelector('#userName');
const accountName = document.querySelector('#accountName');
const accountRole = document.querySelector('#accountRole');
const groupCount = document.querySelector('#groupCount');
const siteCount = document.querySelector('#siteCount');
const keyCount = document.querySelector('#keyCount');
const infraCount = document.querySelector('#infraCount');
const directorySummary = document.querySelector('#directorySummary');
const searchInput = document.querySelector('#searchInput');
const logoutBtn = document.querySelector('#logoutBtn');
let allGroups = [];
let selectedGroup = -1;
const groupFilters = document.querySelector('#groupFilters');
logoutBtn.addEventListener('click', logout);
searchInput.addEventListener('input', renderDirectory);
function renderDirectory() {
  const source = selectedGroup < 0 ? allGroups : [allGroups[selectedGroup]];
  const groups = filterGroups(source, searchInput.value);
  renderGroups(groups);
  updateDirectorySummary(groups, searchInput.value);
}
function renderGroupFilters() {
  groupFilters.replaceChildren();
  ['全部应用', ...allGroups.map(group => group.name)].forEach((name, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${name} · ${index === 0 ? countSites(allGroups) : countSites([allGroups[index - 1]])}`;
    button.setAttribute('aria-pressed', String(selectedGroup === index - 1));
    button.addEventListener('click', () => {
      selectedGroup = index - 1;
      groupFilters.querySelectorAll('button').forEach(node => node.setAttribute('aria-pressed', String(node === button)));
      renderDirectory();
    });
    groupFilters.append(button);
  });
}

init();

async function init() {
  try {
    const user = await requireUser();
    if (!user) {
      return;
    }

    const displayName = user.nick || user.username || '汐航用户';
    userName.textContent = displayName;
    accountName.textContent = displayName;
    accountRole.textContent = user.role === 'admin' ? '管理员' : '普通成员';
    document.querySelectorAll('.admin-only').forEach((node) => node.classList.toggle('hidden', user.role !== 'admin'));
    // Loading a user's optional theme must not block the application directory.
    setWorkspaceUser(user);
    void initHomeLayout();
    const payload = await api('/api/nav/groups');
    allGroups = payload.groups || [];
    groupCount.textContent = allGroups.length;
    siteCount.textContent = countSites(allGroups);
    infraCount.textContent = String(countSites(allGroups.filter(group => /基础|设施|运维/.test(group.name))));
    loadKeyCount();
    renderGroupFilters();
    renderDirectory();
    // 卡片点击上报：用事件委托绑一次，目录重绘后无需重新注册。
    // fire-and-forget —— 上报失败绝不能挡住用户跳转。
    content.addEventListener('click', (event) => {
      const card = event.target.closest('.system-card[data-site-id]');
      if (!card) return;
      const siteId = Number(card.dataset.siteId);
      if (!siteId) return;
      api('/api/nav/hit', { method: 'POST', body: JSON.stringify({ siteId }) }).catch(() => {});
    });
  } catch (error) {
    if (error.status === 401) {
      redirectToLogin();
      return;
    }
    content.className = 'workspace-empty';
    content.replaceChildren();
    const message = document.createElement('p');
    message.textContent = error.message || '应用暂时加载失败，请稍后重试。';
    const retry = document.createElement('button');
    retry.type = 'button'; retry.className = 'primary-btn'; retry.textContent = '重新加载';
    retry.addEventListener('click', () => window.location.reload());
    content.append(message, retry);
  }
}

async function loadKeyCount() {
  if (!keyCount) {
    return;
  }

  try {
    const payload = await api('/api/vault/credentials');
    keyCount.textContent = String((payload.credentials || []).length);
  } catch {
    keyCount.textContent = '0';
  }
}

// 分组强调色：让每个分组在长页面上有自己的视觉标识，扫视时不用逐条读标题。
const GROUP_ACCENTS = [
  [/核心|业务/, '#5fa8d3'],
  [/基础|设施|运维/, '#b38bda'],
  [/申请|表单|审批/, '#7dd0a0'],
  [/数据|录入/, '#e0b174'],
];

function groupAccent(name) {
  for (const [re, color] of GROUP_ACCENTS) if (re.test(String(name || ''))) return color;
  return 'var(--primary)';
}

function renderGroups(groups) {
  if (groups.length === 0) {
    content.className = 'workspace-empty';
    content.innerHTML = '<p>暂时没有匹配的站点。可以换个关键词试试，管理员也可以在后台补充新的入口。</p>';
    return;
  }

  content.className = 'system-sections';
  content.innerHTML = groups
    .map(
      (group) => `<section class="system-section ${/基础|设施|运维/.test(group.name) ? 'infrastructure-section' : 'business-section'}" style="--section-accent: ${groupAccent(group.name)}">
  <div class="system-section-head">
    <div>
      <h3>${escapeHtml(group.name)}</h3>
      <p>${escapeHtml(group.description || '已经整理好的内部系统入口')}</p>
    </div>
    <span>${(group.sites || []).length} 个应用</span>
  </div>
  <div class="system-grid">${renderSites(group.sites || [])}</div>
</section>`
    )
    .join('');
}

// 站内页面（相对路径或同源地址）不走 SSO：
// SSO 是给外部站点下发 ticket 用的，而后端 `new URL(target.url)` 要求绝对地址，
// 传相对路径会直接 500。像 /apply.html 这种自家页面直接跳转即可。
//
// 免登录外链（钉钉 AI 表格/文档分享表单等）也不走 SSO：这些地址本身就是公开可填的，
// 走 authorize 会多一跳、且要求当前浏览器已登录汐航，反而挡住未登录的填写人。
const NO_SSO_HOSTS = ['alidocs.dingtalk.com', 'docs.dingtalk.com'];

function siteHref(site) {
  const url = String(site?.url || '').trim();
  if (!url) return '/app';
  if (url.startsWith('/')) return url;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.origin === window.location.origin) return url;
    if (NO_SSO_HOSTS.includes(parsed.hostname)) return url;
  } catch {
    /* 非法地址回退到 SSO */
  }
  return createSsoUrl(site);
}

function renderSites(sites) {
  if (sites.length === 0) {
    return '<p class="section-empty">这个分组还没有站点，等管理员放入新的入口。</p>';
  }

  return sites
    .map((site) => {
      const tags = site.tags || [];
      // 没有标签就不渲染脚注：原来每张卡都留一条分隔线 + 一个 hover 才出现的箭头，
      // 无标签时那 20px 完全是空白，24 张卡叠起来把页面拉长了近四成。
      const foot = tags.length
        ? `<div class="system-card-foot">
    <div class="system-tags">${tags.map((tag) => `<b>${escapeHtml(tag)}</b>`).join('')}</div>
    <span class="system-open">进入</span>
  </div>`
        : '';
      return `<a class="system-card${tags.length ? '' : ' is-bare'}" href="${escapeHtml(siteHref(site))}" data-site-id="${escapeHtml(String(site.id || ''))}" target="_blank" rel="noreferrer">
  <span class="system-icon" style="color: ${getSiteIconColor(site)}; --icon-tint: ${getSiteIconColor(site)};">${getSiteIcon(site)}</span>
  <div class="system-card-body">
    <strong>${escapeHtml(site.name)}</strong>
    <p>${escapeHtml(site.description || '安全打开这个内部系统')}</p>
  </div>${foot}
</a>`;
    })
    .join('');
}

function filterGroups(groups, keyword) {
  const query = keyword.trim().toLowerCase();
  if (!query) {
    return groups;
  }

  return groups
    .map((group) => ({
      ...group,
      sites: (group.sites || []).filter((site) => {
        const text = `${site.name} ${site.description} ${(site.tags || []).join(' ')}`.toLowerCase();
        return text.includes(query);
      })
    }))
    .filter((group) => group.sites.length > 0);
}

function updateDirectorySummary(groups, keyword) {
  const total = countSites(groups);
  directorySummary.textContent = keyword.trim()
    ? `已为你筛出 ${total} 个入口`
    : `已连接 ${groups.length} 个应用分组，${total} 个站点入口`;
}

function countSites(groups) {
  return groups.reduce((total, group) => total + (group.sites || []).length, 0);
}

// 站点图标：管理员填了 iconUrl 就用远程图标；没填则按名称关键字匹配一枚语义图标，
// 保证卡片在图标加载失败或未配置时也有稳定的、可区分的视觉标识。
// 注意：本机没有彩色 emoji 字体，图标一律用内联 SVG（emoji 会渲染成豆腐块）。
//
// 2026-12 改：原来 24 个站点只命中 10 条规则，其余 14 个全落到同一个默认图标上，
// 整片目录看起来像占位符。现在按「先具体后笼统」的顺序铺满 24 条规则，让每张卡片
// 的图标都能指认出自己是什么；颜色取 24 个等距色相，保证相邻卡片不同色。
//
// 颜色只走图标本身（inline `color`）：卡片底色由主题的 `.system-icon{background:…!important}`
// 控制，内联 background 会被它压掉，所以不要在这里设底色，否则改了也不生效。
const SITE_ICONS = [
  // [匹配规则, SVG 路径, 图标色]
  // —— 数据录入组（最具体，优先匹配）——
  [/同行|竞品/, '<path d="M4 20V10M9 20V4M14 20v-7M19 20V7"/>', '#8bb8e4'],
  [/详情/, '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h4"/>', '#8be4ce'],
  [/店铺|门店|商家/, '<path d="M4 9h16l-1-5H5z"/><path d="M5 9v11h14V9"/><path d="M9 20v-6h6v6"/>', '#e4b88b'],
  [/核查|审核|检查/, '<path d="M5 4h14v16H5z"/><path d="M9 9h6M9 13h6M9 17h3"/><path d="M8 4V2M16 4V2"/>', '#b88be4'],
  [/关键词|标签/, '<path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z"/><path d="M16.5 16.5 21 21"/>', '#8be4e4'],
  // —— 申请与表单 ——
  [/申请|审批|流程/, '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M10 13l2 2 4-4"/>', '#8be4a1'],
  // —— 核心业务 ——
  [/资源库.*主站|主站/, '<path d="M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z"/><path d="M4 7v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7"/><path d="M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5"/>', '#e48b8b'],
  [/备用/, '<path d="M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z"/><path d="M4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7"/><path d="M15 15l3 3m0-3-3 3"/>', '#e4a18b'],
  [/官网|科技|公司/, '<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z"/>', '#8ba1e4'],
  [/看板|团队|协作/, '<path d="M4 5h16v14H4z"/><path d="M4 9h16M9 9v10M15 9v10"/>', '#8be4b8'],
  [/文件|上传|工坊/, '<path d="M12 16V4"/><path d="M8 8l4-4 4 4"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>', '#e4ce8b'],
  [/生图工具/, '<path d="M4 5h16v14H4z"/><path d="M8 13l2.5-3 2 2.5L15 10l3 4"/><circle cx="9" cy="8.5" r="1"/>', '#ce8be4'],
  [/生图最新/, '<path d="M12 4l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L4.8 9.3l5-.7z"/>', '#e48be4'],
  [/跨境电商|quant/i, '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>', '#e4b88b'],
  [/shopify/i, '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/><path d="M10 14l2 2 3-3"/>', '#8be4ce'],
  [/大屏|监控|数据.*屏/, '<path d="M3 5h18v11H3z"/><path d="M8 20h8M12 16v4"/><path d="M7 12l2-3 2 2 3-4"/>', '#a18be4'],
  [/汐沟|信息/, '<path d="M4 6h16v10H8l-4 4z"/><path d="M8 10h8M8 13h5"/>', '#8be48b'],
  // —— 基础设施 ——
  [/代码|git|仓库|部署/i, '<path d="M9 8 5 12l4 4"/><path d="M15 8l4 4-4 4"/>', '#8bcee4'],
  [/自动化|n8n|工作流/i, '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>', '#e4e48b'],
  [/配额|额度|用量/, '<path d="M12 3v18"/><path d="M5 8h14"/><path d="M7 8l-3 6a3 3 0 0 0 6 0zM17 8l-3 6a3 3 0 0 0 6 0z"/>', '#e4ce8b'],
  [/矩阵|fpbrowser|浏览器|mirr/i, '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>', '#8be4e4'],
  [/演示|追踪|watching/i, '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>', '#b8e48b'],
  [/CDN|代理|网络|vless/i, '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 2.5 15 0 18M12 3c-2.5 2.5-2.5 15 0 18"/>', '#e48bce'],
  [/知识|文档库|wiki/i, '<path d="M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2z"/><path d="M8 7h8M8 11h8M8 15h5"/>', '#a18be4'],
  [/生图最新/, '<path d="M12 4l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L4.8 9.3l5-.7z"/>', '#e48be4'],
];

const DEFAULT_SITE_ICON = '<path d="M4 6h16v12H4z"/><path d="M4 10h16"/>';

function matchSiteIcon(site) {
  const name = String((site && site.name) || '');
  for (const [re, path, color] of SITE_ICONS) {
    if (re.test(name)) return { path, color };
  }
  return { path: DEFAULT_SITE_ICON, color: '#75d6e8' };
}

function getSiteIcon(site) {
  const url = String((site && site.iconUrl) || '').trim();
  if (url) {
    return `<img src="${escapeHtml(url)}" alt="" loading="lazy" onerror="this.remove()">`;
  }
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${matchSiteIcon(site).path}</svg>`;
}

function getSiteIconColor(site) {
  return matchSiteIcon(site).color;
}

// Each block on the workspace home page (welcome banner, stats, app directory)
// can be dragged by its grip handle to reorder; the order is saved per account
// so it follows the person across devices, not just this browser.
async function initHomeLayout() {
  const root = document.querySelector('#homeLayout');
  if (!root) return;
  const widgets = () => [...root.querySelectorAll(':scope > .home-widget')];

  try {
    const payload = await api('/api/user/home-layout');
    const order = payload.layout || [];
    const byId = new Map(widgets().map((node) => [node.dataset.widgetId, node]));
    for (const id of order) {
      const node = byId.get(id);
      if (node) root.append(node);
    }
  } catch {
    // A stale/default order is a cosmetic issue only; the directory itself still loads.
  }

  let dragging = null;

  function clearDropMarkers() {
    widgets().forEach((node) => node.classList.remove('drag-over-before', 'drag-over-after'));
  }

  function persistOrder() {
    const order = widgets().map((node) => node.dataset.widgetId);
    api('/api/user/home-layout', { method: 'PUT', body: JSON.stringify({ layout: order }) }).catch(() => {});
  }

  widgets().forEach((widget) => {
    const handle = widget.querySelector('.home-widget-handle');
    if (!handle) return;
    handle.draggable = true;
    handle.addEventListener('dragstart', (event) => {
      dragging = widget;
      widget.classList.add('is-dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', widget.dataset.widgetId);
    });
    handle.addEventListener('dragend', () => {
      widget.classList.remove('is-dragging');
      dragging = null;
      clearDropMarkers();
    });

    widget.addEventListener('dragover', (event) => {
      if (!dragging || dragging === widget) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const before = event.clientY < widget.getBoundingClientRect().top + widget.offsetHeight / 2;
      widget.classList.toggle('drag-over-before', before);
      widget.classList.toggle('drag-over-after', !before);
    });
    widget.addEventListener('dragleave', () => widget.classList.remove('drag-over-before', 'drag-over-after'));
    widget.addEventListener('drop', (event) => {
      if (!dragging || dragging === widget) return;
      event.preventDefault();
      const before = widget.classList.contains('drag-over-before');
      clearDropMarkers();
      widget.insertAdjacentElement(before ? 'beforebegin' : 'afterend', dragging);
      persistOrder();
    });
  });
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
