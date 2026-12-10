// ==================== GitHub 私有仓库免费云同步引擎 ====================
(function () {
  const API = 'https://api.github.com';

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const clean = b64.replace(/\s/g, '');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function isConfigured(cfg) {
    return Boolean(cfg && cfg.owner && cfg.repo && cfg.token);
  }

  function headers(cfg) {
    return {
      'Authorization': 'Bearer ' + cfg.token.trim(),
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json'
    };
  }

  async function getFile(cfg, path) {
    const branch = encodeURIComponent(cfg.branch || 'main');
    const url = `${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${path}?ref=${branch}&_t=${Date.now()}`;
    const res = await fetch(url, { headers: headers(cfg) });
    if (res.status === 404) return null;
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `GitHub 读取失败 (${res.status})`);
    }
    return await res.json();
  }

  async function putFile(cfg, path, base64Content, message, sha = null) {
    const url = `${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${path}`;
    const body = {
      message,
      content: base64Content,
      branch: cfg.branch || 'main'
    };
    if (sha) body.sha = sha;
    const res = await fetch(url, {
      method: 'PUT',
      headers: headers(cfg),
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `GitHub 上传失败 (${res.status})`);
    }
    return await res.json();
  }

  async function testConnection(cfg) {
    if (!isConfigured(cfg)) throw new Error('请填写完整的 GitHub 用户名、仓库名和 Token');
    const url = `${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;
    const res = await fetch(url, { headers: headers(cfg) });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `无法访问仓库 (${res.status})，请检查名称和 Token 权限`);
    }
    const repo = await res.json();
    return { fullName: repo.full_name, isPrivate: repo.private, defaultBranch: repo.default_branch };
  }

  // 智能合并远端与本地状态，避免多设备打卡互相覆盖
  function mergeStates(local, remote) {
    if (!remote) return local;
    const base = (remote.updatedAt || 0) > (local.updatedAt || 0)
      ? JSON.parse(JSON.stringify(remote))
      : JSON.parse(JSON.stringify(local));

    // 合并每日打卡记录（保留双方已完成的站台和照片）
    const mergedDays = Object.assign({}, remote.days || {});
    Object.keys(local.days || {}).forEach(dateKey => {
      const lDay = local.days[dateKey];
      const rDay = mergedDays[dateKey];
      if (!rDay) {
        mergedDays[dateKey] = lDay;
      } else {
        const tasks = Object.assign({}, rDay.tasks || {});
        Object.keys(lDay.tasks || {}).forEach(stId => {
          const lt = lDay.tasks[stId];
          const rt = tasks[stId];
          if (!rt || (lt.updatedAt || 0) >= (rt.updatedAt || 0)) {
            tasks[stId] = Object.assign({}, rt || {}, lt);
          }
        });
        mergedDays[dateKey] = {
          launched: Boolean(lDay.launched || rDay.launched),
          launchedAt: lDay.launchedAt || rDay.launchedAt || null,
          starEarned: Boolean(lDay.starEarned || rDay.starEarned),
          tasks
        };
      }
    });
    base.days = mergedDays;

    // 合并兑换记录（按 id 去重）
    const seen = new Set();
    const hist = [];
    [...(remote.redeemHistory || []), ...(local.redeemHistory || [])].forEach(item => {
      const k = item.id || `${item.date}_${item.rewardName}`;
      if (!seen.has(k)) {
        seen.add(k);
        hist.push(item);
      }
    });
    hist.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    base.redeemHistory = hist;

    base.updatedAt = Math.max(local.updatedAt || 0, remote.updatedAt || 0, Date.now());
    return base;
  }

  async function uploadPhoto(cfg, photoKey, dataUrl) {
    if (!isConfigured(cfg)) return false;
    const path = `photos/${photoKey}.jpg`;
    const base64 = dataUrl.split(',')[1];
    let sha = null;
    try {
      const existing = await getFile(cfg, path);
      if (existing && existing.sha) sha = existing.sha;
    } catch (e) {}
    await putFile(cfg, path, base64, `upload photo ${photoKey}`, sha);
    return true;
  }

  async function downloadPhoto(cfg, photoKey) {
    if (!isConfigured(cfg)) return null;
    const path = `photos/${photoKey}.jpg`;
    const file = await getFile(cfg, path);
    if (!file || !file.content) return null;
    const clean = file.content.replace(/\s/g, '');
    return 'data:image/jpeg;base64,' + clean;
  }

  async function syncState(cfg, localState) {
    if (!isConfigured(cfg)) return { synced: false, state: localState };
    const path = 'data/state.json';
    const remoteFile = await getFile(cfg, path);
    let remoteState = null;
    let sha = null;
    if (remoteFile && remoteFile.content) {
      sha = remoteFile.sha;
      remoteState = JSON.parse(base64ToUtf8(remoteFile.content));
    }
    const merged = mergeStates(localState, remoteState);
    const encoded = utf8ToBase64(JSON.stringify(merged, null, 2));
    await putFile(cfg, path, encoded, `sync train state ${new Date().toISOString()}`, sha);
    return { synced: true, state: merged };
  }

  // 生成快捷配置链接（方便从电脑发到 iPad 一键导入）
  function buildMagicLink(cfg) {
    const payload = utf8ToBase64(JSON.stringify(cfg));
    const baseUrl = window.location.origin + window.location.pathname;
    return `${baseUrl}#sync=${encodeURIComponent(payload)}`;
  }

  function parseMagicLink() {
    const hash = window.location.hash || '';
    const m = hash.match(/sync=([^&]+)/);
    if (!m) return null;
    try {
      const cfg = JSON.parse(base64ToUtf8(decodeURIComponent(m[1])));
      if (cfg && cfg.owner && cfg.repo && cfg.token) {
        // 清理地址栏避免 Token 暴露在历史记录里
        history.replaceState(null, '', window.location.pathname + window.location.search);
        return cfg;
      }
    } catch (e) {}
    return null;
  }

  window.GitHubSync = {
    isConfigured,
    testConnection,
    uploadPhoto,
    downloadPhoto,
    syncState,
    buildMagicLink,
    parseMagicLink
  };
})();
