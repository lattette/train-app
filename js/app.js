// ==================== 小小火车长互动站 · Stitch 绘本版主程序 ====================
(function () {
  const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const COLORS = [
    { color: '#FF5A5F', tint: '#FFDAD2' },
    { color: '#FEB700', tint: '#FFDEA8' },
    { color: '#3A86FF', tint: '#DCEBFF' },
    { color: '#00B251', tint: '#DCFCE7' },
    { color: '#8B5CF6', tint: '#EDE9FE' }
  ];

  // Stitch 蜿蜒 S 形地图上的 5 座每日车站 + 第 6 座周末终点站预设坐标 (对应 viewBox 1000x560)
  const MAP_STOPS_META = [
    { wd: 1, svgX: 120, svgY: 415, left: 12.0, top: 74.1, bg: '#FF6B4A', building: '🏠', shortTag: '探险站' },
    { wd: 2, svgX: 300, svgY: 200, left: 30.0, top: 35.7, bg: '#8B5CF6', building: '🎪', shortTag: '火花大魔王站' },
    { wd: 3, svgX: 500, svgY: 380, left: 50.0, top: 67.9, bg: '#38BDF8', building: '⛺', shortTag: '探险站' },
    { wd: 4, svgX: 680, svgY: 190, left: 68.0, top: 33.9, bg: '#22C55E', building: '🏡', shortTag: '围棋英语站' },
    { wd: 5, svgX: 800, svgY: 403, left: 80.0, top: 72.0, bg: '#EC4899', building: '🎡', shortTag: '双响炮站' },
    { wd: 6, svgX: 900, svgY: 145, left: 90.0, top: 25.9, isFinale: true }
  ];

  let state = TrainStorage.loadState();
  let ghCfg = TrainStorage.loadGhConfig();
  let activeTab = 'station';
  let currentDate = formatDate(new Date());
  let diaryMonth = new Date();
  let parentUnlocked = false;
  let parentEditDay = 1;
  let pendingPhotoStationId = null;
  let photoCache = {};
  let syncTimer = null;

  // 地图曲线长度缓存与小火车当前弧长位置
  let mapPathLengths = null; // 长度数组 [len0, len1, ..., len5] 与 totalLen
  let currentMapTrainLen = null;
  let mapTrainAnimId = null;

  // ==================== 工具函数 ====================
  function $(id) { return document.getElementById(id); }

  function formatDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function parseDate(str) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(str, delta) {
    const d = parseDate(str);
    d.setDate(d.getDate() + delta);
    return formatDate(d);
  }

  function getWeekday(str) {
    return parseDate(str).getDay();
  }

  // 获取某个日期所在周的周一日期字符串
  function getMondayOfWeek(str) {
    const d = parseDate(str);
    const wd = d.getDay();
    const diffToMon = wd === 0 ? -6 : (1 - wd);
    d.setDate(d.getDate() + diffToMon);
    return formatDate(d);
  }

  function getDaySchedule(str) {
    const wd = getWeekday(str);
    return state.schedule[wd] || TrainStorage.DEFAULT_SCHEDULE[wd];
  }

  function ensureDayRecord(str) {
    if (!state.days[str]) {
      state.days[str] = { launched: false, launchedAt: null, starEarned: false, tasks: {} };
    }
    return state.days[str];
  }

  function getDestination() {
    let dest = state.rewards.find(r => r.id === state.destinationId);
    if (!dest && state.rewards.length > 0) {
      dest = state.rewards[0];
      state.destinationId = dest.id;
    }
    return dest || { id: 'default', icon: '🦁', name: '周末去动物园', cost: 10, desc: '' };
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
  }

  function persist(triggerSync = true) {
    TrainStorage.saveState(state);
    if (triggerSync && GitHubSync.isConfigured(ghCfg)) {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => runCloudSync(false), 1200);
    }
  }

  async function resolvePhoto(photoKey) {
    if (!photoKey) return null;
    if (photoCache[photoKey]) return photoCache[photoKey];
    let dataUrl = await TrainStorage.getPhoto(photoKey);
    if (!dataUrl && GitHubSync.isConfigured(ghCfg)) {
      try {
        dataUrl = await GitHubSync.downloadPhoto(ghCfg, photoKey);
        if (dataUrl) await TrainStorage.savePhoto(photoKey, dataUrl);
      } catch (e) {}
    }
    if (dataUrl) photoCache[photoKey] = dataUrl;
    return dataUrl;
  }

  // ==================== 云端同步状态 ====================
  function setSyncUI(status, text) {
    const dot = $('syncDot');
    const lbl = $('syncLabel');
    dot.className = 'sync-dot ' + status;
    lbl.textContent = text;
  }

  async function runCloudSync(showMessage = false) {
    if (!GitHubSync.isConfigured(ghCfg)) {
      setSyncUI('', '本地');
      return;
    }
    setSyncUI('syncing', '同步中');
    try {
      const res = await GitHubSync.syncState(ghCfg, state);
      if (res.synced) {
        state = res.state;
        TrainStorage.saveState(state);
        setSyncUI('online', '已同步');
        renderAll();
        if (showMessage) showToast('☁️ 已与 GitHub 云端同步成功！');
      }
    } catch (e) {
      setSyncUI('error', '同步失败');
      if (showMessage) showToast('同步失败：' + e.message);
    }
  }

  // ==================== 顶栏与标签切换 ====================
  function switchTab(tab) {
    activeTab = tab;
    Sound.click();
    const shell = $('app');
    shell.className = `app-shell tab-${tab}`;
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    $(`view-${tab}`).classList.add('active');

    document.querySelectorAll('.nav-item[data-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    document.querySelectorAll('.dnav-btn[data-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    renderAll();
  }

  function jumpToAdventureMap() {
    if (activeTab !== 'station') {
      switchTab('station');
    } else {
      Sound.click();
    }
    setTimeout(() => {
      const sec = $('adventureMapSection');
      if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }

  function renderHeader() {
    $('childNameDisplay').textContent = state.childName || '乐乐';
    $('totalStarsDisplay').textContent = state.stars;
    $('soundToggleBtn').textContent = Sound.isEnabled() ? '🔊' : '🔇';
    if (!GitHubSync.isConfigured(ghCfg)) {
      setSyncUI('', '本地');
    } else if (!$('syncDot').classList.contains('syncing')) {
      setSyncUI('online', '已同步');
    }
  }

  // ==================== 1. 顶部：10 颗能量星轨道进度条 ====================
  function renderJourney() {
    const dest = getDestination();
    const cost = Math.max(1, Number(dest.cost) || 10);
    const cur = state.stars;

    $('destTitleDisplay').textContent = `${dest.icon} ${dest.name}`;
    $('railDestFlag').textContent = dest.icon;
    $('railProgressText').innerHTML = `已收集 <strong>${cur} / ${cost}</strong> 颗能量星`;

    const remain = cost - cur;
    const remainEl = $('railRemainText');
    if (remain <= 0) {
      remainEl.textContent = '🎉 已攒够星星到达！快去兑换站领奖吧！';
      remainEl.style.background = '#DCFCE7';
      remainEl.style.color = '#005321';
    } else {
      remainEl.textContent = `✨ 还差 ${remain} 颗星到达！`;
      remainEl.style.background = '#FFDEA8';
      remainEl.style.color = '#5E4200';
    }

    // 轨道上渲染星星节点（默认 10 颗星，若目标 <= 12 则按实际颗数渲染，若 30 颗则渲染 10 个里程碑星）
    const starCount = cost <= 12 ? cost : 10;
    const stopsEl = $('railStops');
    stopsEl.innerHTML = '';
    let litCount = 0;

    for (let i = 1; i <= starCount; i++) {
      const threshold = Math.round((i / starCount) * cost);
      const isDone = cur >= threshold && cur > 0;
      if (isDone) litCount = i;
      const node = document.createElement('div');
      node.className = 'rail-star-node' + (isDone ? ' done' : '');
      node.textContent = isDone ? '⭐' : '☆';
      node.title = `第 ${threshold} 颗能量星`;
      stopsEl.appendChild(node);
    }

    // 精准把小火车与金色能量轨对齐到最新点亮的那颗星星中心
    const trainEl = $('railTrain');
    const fillEl = $('railProgressFill');
    if (litCount === 0) {
      fillEl.style.width = '0%';
      trainEl.style.left = '19px';
    } else if (starCount === 1) {
      fillEl.style.width = 'calc(100% - 36px)';
      trainEl.style.left = '50%';
    } else {
      const ratio = (litCount - 1) / (starCount - 1);
      fillEl.style.width = `calc((100% - 36px) * ${ratio.toFixed(4)})`;
      trainEl.style.left = `calc(19px + (100% - 38px) * ${ratio.toFixed(4)})`;
    }
  }

  // ==================== 2 & 3 & 4. 今日站台 + 装载照片车厢的整列小火车 ====================
  async function renderStationView() {
    renderJourney();

    const todayStr = formatDate(new Date());
    const wd = getWeekday(currentDate);
    const sched = getDaySchedule(currentDate);
    const rec = ensureDayRecord(currentDate);

    $('dayWeekdayBadge').textContent = WEEKDAY_NAMES[wd];
    $('dayDateText').textContent = currentDate;
    $('todayChip').classList.toggle('hidden', currentDate !== todayStr);
    $('dayThemeTitle').textContent = sched.theme;

    const stations = sched.stations || [];
    let doneCount = 0;

    // 渲染能量电池
    const cellsEl = $('batteryCells');
    cellsEl.innerHTML = '';
    stations.forEach((st) => {
      const tRec = rec.tasks[st.id];
      const isDone = Boolean(tRec && tRec.done);
      if (isDone) doneCount++;
      const cell = document.createElement('div');
      cell.className = 'battery-cell' + (isDone ? ' lit' : '');
      cellsEl.appendChild(cell);
    });

    const allDone = stations.length > 0 && doneCount === stations.length;
    $('batteryFullTag').classList.toggle('show', allDone);

    // 预先解析各站台照片
    const photoUrls = {};
    for (const st of stations) {
      const tRec = rec.tasks[st.id] || {};
      if (tRec.photoKey) {
        photoUrls[st.id] = await resolvePhoto(tRec.photoKey);
      }
    }

    // 渲染站台卡片
    const grid = $('stationsGrid');
    grid.innerHTML = '';

    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      const tRec = rec.tasks[st.id] || {};
      const isDone = Boolean(tRec.done);
      const col = st.color || COLORS[i % COLORS.length].color;
      const tint = st.tint || COLORS[i % COLORS.length].tint;
      const photoUrl = photoUrls[st.id] || null;

      const card = document.createElement('article');
      card.className = 'station-card' + (isDone ? ' completed' : '');
      card.style.setProperty('--st-color', col);
      card.style.setProperty('--st-tint', tint);

      let winHtml = '';
      if (photoUrl) {
        winHtml = `<img src="${photoUrl}" class="photo-preview" alt="${st.name}作业" />
                   <span class="done-stamp">✅ 已上传</span>`;
      } else if (isDone) {
        winHtml = `<div class="photo-placeholder-ico">🌟</div>
                   <div class="photo-placeholder-txt" style="color:#006E2F;">已打卡装入 ${i + 1} 号车厢！也可补拍照片</div>
                   <span class="done-stamp">✅ 已装车</span>`;
      } else {
        winHtml = `<div class="photo-placeholder-ico">📸</div>
                   <div class="photo-placeholder-txt">拍下作业照片，自动飞进下面的 ${i + 1} 号火车车厢！</div>`;
      }

      card.innerHTML = `
        <div>
          <div class="station-head">
            <h3 class="station-title">${st.icon || '🚂'} ${st.name}</h3>
            <span class="station-time">${st.time || '5分钟'}</span>
          </div>
          <p class="station-desc" style="margin-top:8px;">${st.desc}</p>
        </div>
        <div class="photo-window" data-action="preview" data-st="${st.id}">
          ${winHtml}
        </div>
        <div>
          <div class="station-actions">
            <button class="st-btn camera ${photoUrl ? 'rephoto tactile-neutral' : 'tactile-primary'}" data-action="camera" data-st="${st.id}">
              📷 ${photoUrl ? '重拍作业' : '拍照上传'}
            </button>
            <button class="st-btn check ${isDone ? 'checked tactile-tertiary' : 'tactile-secondary'}" data-action="toggle" data-st="${st.id}">
              ${isDone ? '✅ 已完成' : '⭐ 一键打卡'}
            </button>
          </div>
          <div style="text-align:center;margin-top:8px;">
            <button class="st-sub-link" data-action="gallery" data-st="${st.id}">从相册选择照片</button>
          </div>
        </div>
      `;
      grid.appendChild(card);
    }

    // 渲染装车船坞里的整列小火车（每节彩色车厢带作业照片窗 + 火车头）
    renderDockConsist(stations, rec, photoUrls);

    // 底部出发按钮状态
    const launchBtn = $('launchBtn');
    const speech = $('dockSpeech');
    const dest = getDestination();
    launchBtn.classList.remove('ready', 'launched');

    if (rec.launched) {
      launchBtn.disabled = false;
      launchBtn.classList.add('launched');
      $('launchBtnText').textContent = '今天已获得 ⭐！再看一次拉车厢出发';
      speech.textContent = `“嘀嘀！今天满载作业车厢出发啦，向「${dest.name}」前进！”`;
    } else if (allDone) {
      launchBtn.disabled = false;
      launchBtn.classList.add('ready');
      $('launchBtnText').textContent = '加满油，拉着车厢出发！🚂';
      speech.textContent = `“哇！${stations.length} 节车厢全都装好啦，快点按钮开动小火车吧！”`;
    } else {
      launchBtn.disabled = true;
      $('launchBtnText').textContent = `还差 ${stations.length - doneCount} 节车厢装满就能出发`;
      speech.textContent = '“嘀嘀！拍照或打卡后，作业会动态飞进下面的火车车厢哦！”';
    }

    // 渲染底部蜿蜒冒险大地图
    renderAdventureMap(false);
  }

  function renderDockConsist(stations, rec, photoUrls) {
    const consist = $('dockConsist');
    consist.innerHTML = '';

    stations.forEach((st, idx) => {
      const tRec = rec.tasks[st.id] || {};
      const isDone = Boolean(tRec.done);
      const col = st.color || COLORS[idx % COLORS.length].color;
      const url = photoUrls[st.id] || null;

      const car = document.createElement('div');
      car.className = 'train-carriage';
      car.id = `dock-car-${st.id}`;
      car.style.setProperty('--car-color', col);

      let winContent = '';
      if (url) {
        winContent = `<img src="${url}" alt="${st.name}车厢照片" />`;
      } else if (isDone) {
        winContent = `<span class="loaded-badge">⭐</span><span style="color:#006E2F;">已装车</span>`;
      } else {
        winContent = `<span class="empty-car-ico">${st.icon || '📦'}</span><span>待装车</span>`;
      }

      car.innerHTML = `
        <span class="carriage-label">${idx + 1}号 · ${st.name}</span>
        <div class="carriage-window" data-car-st="${st.id}" title="点击查看车厢里的作业">
          ${winContent}
        </div>
        <div class="carriage-wheels">
          <span class="car-wheel"></span>
          <span class="car-wheel"></span>
        </div>
      `;
      consist.appendChild(car);
    });

    // 最右侧挂上火车头
    const loco = document.createElement('div');
    loco.className = 'dock-loco';
    loco.innerHTML = `<img src="./assets/train_cut.png" alt="乐乐火车头" />`;
    consist.appendChild(loco);
  }

  // 点击船坞火车车厢窗户可放大预览照片
  $('dockConsist').addEventListener('click', async (e) => {
    const win = e.target.closest('[data-car-st]');
    if (!win) return;
    const stId = win.dataset.carSt;
    const rec = ensureDayRecord(currentDate);
    const tRec = rec.tasks[stId];
    if (tRec && tRec.photoKey) {
      const url = await resolvePhoto(tRec.photoKey);
      if (url) {
        const st = (getDaySchedule(currentDate).stations || []).find(s => s.id === stId);
        openLightbox(url, `${currentDate} · ${st ? st.name : ''}（已装入火车车厢）`);
      }
    }
  });

  // ==================== 实时动态飞入火车车厢特效 ====================
  async function flyItemToDockCarriage(stId, photoUrl, fallbackEmoji = '⭐') {
    const srcEl = document.querySelector(`.photo-window[data-st="${stId}"]`);
    const dstCar = document.getElementById(`dock-car-${stId}`);
    if (!srcEl || !dstCar) return;

    const dstWin = dstCar.querySelector('.carriage-window');
    // 若下方车厢超出屏幕底部，轻微滚入视野方便孩子看到飞入过程
    const dstCheck = dstCar.getBoundingClientRect();
    if (dstCheck.bottom > window.innerHeight + 30) {
      dstCar.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      await wait(240);
    }

    const fromR = srcEl.getBoundingClientRect();
    const toR = (dstWin || dstCar).getBoundingClientRect();

    const flyer = document.createElement('div');
    flyer.className = 'flying-photo-card';
    flyer.style.left = `${fromR.left + fromR.width / 2 - 48}px`;
    flyer.style.top = `${fromR.top + fromR.height / 2 - 36}px`;
    flyer.innerHTML = photoUrl ? `<img src="${photoUrl}" />` : `<span>${fallbackEmoji}</span>`;
    $('flyFxLayer').appendChild(flyer);

    Sound.orbFly();
    // 强制重绘后触发抛物线过渡
    flyer.getBoundingClientRect();
    flyer.style.left = `${toR.left + toR.width / 2 - 48}px`;
    flyer.style.top = `${toR.top + toR.height / 2 - 36}px`;
    flyer.style.transform = 'scale(0.65) rotate(8deg)';
    flyer.style.opacity = '0.15';

    await wait(720);
    flyer.remove();
    Sound.chargeHit();

    // 重新找到最新的车厢元素触发开心弹跳发光
    const freshCar = document.getElementById(`dock-car-${stId}`);
    if (freshCar) {
      freshCar.classList.remove('pop-hit');
      freshCar.getBoundingClientRect();
      freshCar.classList.add('pop-hit');
    }
  }

  // 处理站台按钮点击
  $('stationsGrid').addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const stId = target.dataset.st;

    if (action === 'camera') {
      Sound.click();
      pendingPhotoStationId = stId;
      $('cameraInput').value = '';
      $('cameraInput').click();
    } else if (action === 'gallery') {
      Sound.click();
      pendingPhotoStationId = stId;
      $('galleryInput').value = '';
      $('galleryInput').click();
    } else if (action === 'toggle') {
      const rec = ensureDayRecord(currentDate);
      const cur = rec.tasks[stId] || {};
      const nextDone = !cur.done;
      rec.tasks[stId] = Object.assign({}, cur, { done: nextDone, updatedAt: Date.now() });
      persist(true);

      if (nextDone) {
        const existUrl = cur.photoKey ? await resolvePhoto(cur.photoKey) : null;
        const flyTask = flyItemToDockCarriage(stId, existUrl, '⭐');
        await renderStationView();
        await flyTask;
        const c = document.getElementById(`dock-car-${stId}`);
        if (c) c.classList.add('pop-hit');
      } else {
        Sound.click();
        renderStationView();
      }
    } else if (action === 'preview') {
      const rec = ensureDayRecord(currentDate);
      const tRec = rec.tasks[stId];
      if (tRec && tRec.photoKey) {
        const url = await resolvePhoto(tRec.photoKey);
        if (url) {
          const st = (getDaySchedule(currentDate).stations || []).find(s => s.id === stId);
          openLightbox(url, `${currentDate} · ${st ? st.name : ''}`);
        }
      } else {
        Sound.click();
        pendingPhotoStationId = stId;
        $('cameraInput').value = '';
        $('cameraInput').click();
      }
    }
  });

  async function handlePhotoSelected(file) {
    if (!file || !pendingPhotoStationId) return;
    const stId = pendingPhotoStationId;
    pendingPhotoStationId = null;
    try {
      showToast('📸 正在把作业照片传送到火车车厢...');
      const dataUrl = await TrainStorage.compressImage(file, 900, 0.78);
      const photoKey = `${currentDate}_${stId}`;
      await TrainStorage.savePhoto(photoKey, dataUrl);
      photoCache[photoKey] = dataUrl;

      const rec = ensureDayRecord(currentDate);
      rec.tasks[stId] = {
        done: true,
        photoKey,
        updatedAt: Date.now()
      };
      persist(true);

      // 先渲染站台预览，再播放照片从站台飞入下方对应火车车厢的动画！
      await renderStationView();
      await flyItemToDockCarriage(stId, dataUrl, '📸');
      showToast('🚂 照片已装入火车车厢！');

      if (GitHubSync.isConfigured(ghCfg)) {
        GitHubSync.uploadPhoto(ghCfg, photoKey, dataUrl).catch(() => {});
      }
    } catch (err) {
      showToast('照片处理失败，请重试');
    }
  }

  $('cameraInput').addEventListener('change', (e) => handlePhotoSelected(e.target.files[0]));
  $('galleryInput').addEventListener('change', (e) => handlePhotoSelected(e.target.files[0]));

  // ==================== 5. 底部：Stitch 蜿蜒 S 形铁道冒险大地图与曲线行驶动画 ====================
  function computeMapPathMetrics() {
    if (mapPathLengths) return mapPathLengths;
    const master = $('mapMasterPath');
    if (!master || typeof master.getTotalLength !== 'function') return null;
    const total = master.getTotalLength();
    if (!total || total < 10) return null;

    // 采样曲线点，找到 6 个预设车站坐标对应的精确曲线弧长
    const samples = 300;
    const pts = [];
    for (let i = 0; i <= samples; i++) {
      const len = (i / samples) * total;
      const p = master.getPointAtLength(len);
      pts.push({ len, x: p.x, y: p.y });
    }

    const stopLens = MAP_STOPS_META.map(stop => {
      let best = pts[0];
      let bestDist = Infinity;
      for (const pt of pts) {
        const dx = pt.x - stop.svgX;
        const dy = pt.y - stop.svgY;
        const d = dx * dx + dy * dy;
        if (d < bestDist) {
          bestDist = d;
          best = pt;
        }
      }
      return best.len;
    });

    mapPathLengths = { total, stopLens };
    return mapPathLengths;
  }

  function placeMapTrainAtLength(len) {
    const master = $('mapMasterPath');
    const train = $('mapRoamingTrain');
    if (!master || !train) return;
    const pt = master.getPointAtLength(len);
    const leftPct = (pt.x / 1000) * 100;
    const topPct = (pt.y / 560) * 100;
    train.style.left = `${leftPct.toFixed(2)}%`;
    train.style.top = `${topPct.toFixed(2)}%`;
  }

  function animateMapTrainToStop(stopIndex, immediate = false) {
    const metrics = computeMapPathMetrics();
    const fallback = MAP_STOPS_META[Math.max(0, Math.min(5, stopIndex))];
    const train = $('mapRoamingTrain');
    if (!metrics) {
      train.style.left = `${fallback.left}%`;
      train.style.top = `${fallback.top}%`;
      return;
    }

    const targetLen = metrics.stopLens[Math.max(0, Math.min(5, stopIndex))];
    if (immediate || currentMapTrainLen === null || Math.abs(targetLen - currentMapTrainLen) < 2) {
      currentMapTrainLen = targetLen;
      placeMapTrainAtLength(targetLen);
      return;
    }

    const startLen = currentMapTrainLen;
    const dur = 750;
    const t0 = performance.now();
    cancelAnimationFrame(mapTrainAnimId);

    function step(now) {
      const p = Math.min(1, (now - t0) / dur);
      // 平滑加减速缓动
      const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const curLen = startLen + (targetLen - startLen) * ease;
      currentMapTrainLen = curLen;
      placeMapTrainAtLength(curLen);
      if (p < 1) {
        mapTrainAnimId = requestAnimationFrame(step);
      } else {
        currentMapTrainLen = targetLen;
      }
    }
    mapTrainAnimId = requestAnimationFrame(step);
  }

  function renderAdventureMap(animateTrain = true) {
    const mondayStr = getMondayOfWeek(currentDate);
    const sundayStr = addDays(mondayStr, 6);
    $('mapWeekRangeText').textContent = `本周冒险航线：${mondayStr.slice(5)}（周一）~ ${sundayStr.slice(5)}（周末大奖终点站）`;

    const dest = getDestination();
    const layer = $('mapStopsLayer');
    layer.innerHTML = '';

    let highestCompletedIdx = -1;
    let activeStopIdx = 0;
    const curWd = getWeekday(currentDate);

    // 1. 渲染周一 ~ 周五 5 座车站
    for (let i = 0; i < 5; i++) {
      const meta = MAP_STOPS_META[i];
      const dateStr = addDays(mondayStr, i);
      const rec = state.days[dateStr] || {};
      const isLaunched = Boolean(rec.launched);
      const hasPartial = Object.values(rec.tasks || {}).some(t => t.done);
      if (isLaunched) highestCompletedIdx = i;
      if (dateStr === currentDate) activeStopIdx = i;

      const daySched = state.schedule[meta.wd] || TrainStorage.DEFAULT_SCHEDULE[meta.wd];
      const shortNames = (daySched.stations || []).map(s => s.name.replace(/站台$/, '')).slice(0, 2).join('+');

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-stop-node' + (dateStr === currentDate ? ' active-stop' : '');
      btn.style.left = `${meta.left}%`;
      btn.style.top = `${meta.top}%`;
      btn.style.setProperty('--node-bg', meta.bg);
      btn.dataset.mapDate = dateStr;

      let cornerHtml = '';
      if (isLaunched) {
        cornerHtml = `<span class="stop-corner-badge star-lit">⭐</span>`;
      } else if (hasPartial) {
        cornerHtml = `<span class="stop-corner-badge">⛽</span>`;
      } else {
        cornerHtml = `<span class="stop-corner-badge">☆</span>`;
      }

      const subLabel = dateStr === currentDate
        ? '📍 当前停靠'
        : (isLaunched ? '⭐ 已点亮' : (shortNames || '点击查看'));

      btn.innerHTML = `
        <div class="stop-circle-wrap">
          <div class="stop-circle">${meta.building}</div>
          ${cornerHtml}
        </div>
        <div class="stop-pill-label">
          <div class="stop-pill-name">${WEEKDAY_NAMES[meta.wd]} · ${meta.shortTag}</div>
          <div class="stop-pill-sub">${subLabel}</div>
        </div>
      `;
      layer.appendChild(btn);
    }

    // 如果当前选中的是周六或周日，小火车直接停靠在右上角周末大奖终点站！
    if (curWd === 6 || curWd === 0) {
      activeStopIdx = 5;
    }

    // 2. 渲染右上角第 6 站：周末大奖终点大车站
    const finMeta = MAP_STOPS_META[5];
    const finDiv = document.createElement('div');
    finDiv.className = 'map-finale-node';
    finDiv.style.left = `${finMeta.left}%`;
    finDiv.style.top = `${finMeta.top}%`;
    finDiv.innerHTML = `
      <div class="finale-circle-wrap" data-finale-action="weekend" title="查看周末自由探险或兑换大奖">
        <div class="finale-circle">${dest.icon || '🦁'}</div>
        <span class="finale-gift-tag">🎁</span>
      </div>
      <div class="finale-banner">🎉 周末大奖站：${dest.name}</div>
      <button type="button" class="finale-switch-btn" data-finale-action="rewards">换奖励 / 去兑换</button>
    `;
    layer.appendChild(finDiv);

    // 3. 更新已点亮路段的金色流光能量轨道
    const metrics = computeMapPathMetrics();
    const energyPath = $('mapEnergyPath');
    if (metrics && energyPath) {
      let litStopIdx = Math.max(highestCompletedIdx, curWd === 6 || curWd === 0 ? (highestCompletedIdx >= 4 ? 5 : highestCompletedIdx) : -1);
      const litLen = litStopIdx <= 0 ? (litStopIdx === 0 ? metrics.stopLens[0] : 0) : metrics.stopLens[litStopIdx];
      energyPath.style.strokeDasharray = `${metrics.total}`;
      energyPath.style.strokeDashoffset = `${Math.max(0, metrics.total - litLen)}`;
    }

    // 4. 移动地图上的动态小火车到当前停靠车站
    animateMapTrainToStop(activeStopIdx, !animateTrain && currentMapTrainLen === null);
  }

  $('mapStopsLayer').addEventListener('click', (e) => {
    const finBtn = e.target.closest('[data-finale-action]');
    if (finBtn) {
      const act = finBtn.dataset.finaleAction;
      if (act === 'rewards') {
        switchTab('rewards');
      } else {
        Sound.click();
        const mondayStr = getMondayOfWeek(currentDate);
        currentDate = addDays(mondayStr, 5); // 切换到本周六
        renderStationView();
        animateMapTrainToStop(5, false);
        showToast('🎉 已停靠周末站！上方可查看周末探险任务');
      }
      return;
    }

    const stopBtn = e.target.closest('[data-map-date]');
    if (!stopBtn) return;
    const targetDate = stopBtn.dataset.mapDate;
    Sound.click();
    currentDate = targetDate;
    renderStationView();
    const targetWd = getWeekday(targetDate);
    const idx = targetWd >= 1 && targetWd <= 5 ? targetWd - 1 : 5;
    animateMapTrainToStop(idx, false);
    showToast(`🚂 小火车已开到 ${targetDate}（${WEEKDAY_NAMES[targetWd]}）！`);
  });

  // ==================== 全屏加油出发动画：照片装入各节车厢 -> 火车头拉着照片车厢开走 ====================
  let fxAnimId = null;
  let particles = [];

  function startConfetti(mode = 'confetti') {
    const canvas = $('fxCanvas');
    const c = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    particles = [];
    const palette = ['#FF6B4A', '#FEB700', '#3A86FF', '#00B251', '#EC4899', '#8B5CF6'];

    const count = mode === 'fireworks' ? 110 : 85;
    for (let i = 0; i < count; i++) {
      if (mode === 'fireworks') {
        const cx = canvas.width * (0.25 + (i % 3) * 0.25);
        const cy = canvas.height * (0.28 + (i % 2) * 0.16);
        const ang = Math.random() * Math.PI * 2;
        const spd = 2 + Math.random() * 6;
        particles.push({
          x: cx, y: cy, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
          r: 4 + Math.random() * 4, color: palette[i % palette.length], life: 1, decay: 0.012 + Math.random() * 0.01
        });
      } else {
        particles.push({
          x: Math.random() * canvas.width,
          y: -20 - Math.random() * 200,
          vx: (Math.random() - 0.5) * 3,
          vy: 2.5 + Math.random() * 4.5,
          r: 6 + Math.random() * 6,
          color: palette[i % palette.length],
          life: 1,
          decay: 0.005
        });
      }
    }

    cancelAnimationFrame(fxAnimId);
    function loop() {
      c.clearRect(0, 0, canvas.width, canvas.height);
      particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        if (mode === 'fireworks') p.vy += 0.08;
        p.life -= p.decay;
        if (p.life > 0) {
          c.globalAlpha = Math.max(0, p.life);
          c.fillStyle = p.color;
          c.beginPath();
          c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          c.fill();
        }
      });
      c.globalAlpha = 1;
      particles = particles.filter(p => p.life > 0 && p.y < canvas.height + 30);
      if (particles.length > 0) fxAnimId = requestAnimationFrame(loop);
    }
    loop();
  }

  function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

  async function playLaunchCinema() {
    const rec = ensureDayRecord(currentDate);
    const sched = getDaySchedule(currentDate);
    const stations = sched.stations || [];
    const dest = getDestination();
    const isFirstLaunch = !rec.launched;

    const overlay = $('cinemaOverlay');
    const orbLayer = $('orbLayer');
    const trainActor = $('cinemaTrainActor');
    const carriagesRow = $('cinemaCarriagesRow');
    const energyFill = $('cinemaEnergyFill');
    const energyPct = $('cinemaEnergyPct');
    const stageText = $('cinemaStageText');
    const bubble = $('trainWhistleBubble');
    const celeb = $('celebrateCard');

    // 初始化舞台与空车厢编组
    orbLayer.innerHTML = '';
    carriagesRow.innerHTML = '';
    trainActor.className = 'cinema-train-actor';
    bubble.classList.remove('show');
    celeb.classList.add('hidden');
    energyFill.style.width = '0%';
    energyPct.textContent = '0%';
    $('cinemaDestIco').textContent = dest.icon;
    $('cinemaDestTxt').textContent = dest.name;
    stageText.textContent = '⛽ 正在把作业照片装进火车车厢...';

    // 为今天每个站台创建一节大尺寸彩色车厢
    const photoUrls = [];
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      const tRec = rec.tasks[st.id] || {};
      const url = tRec.photoKey ? await resolvePhoto(tRec.photoKey) : null;
      photoUrls.push(url);

      const col = st.color || COLORS[i % COLORS.length].color;
      const car = document.createElement('div');
      car.className = 'train-carriage cinema-carriage';
      car.id = `cinema-car-${i}`;
      car.style.setProperty('--car-color', col);
      car.innerHTML = `
        <span class="carriage-label">${i + 1}号 · ${st.name}</span>
        <div class="carriage-window" id="cinema-win-${i}">
          <span class="empty-car-ico">${st.icon || '📦'}</span>
        </div>
        <div class="carriage-wheels">
          <span class="car-wheel"></span>
          <span class="car-wheel"></span>
        </div>
      `;
      carriagesRow.appendChild(car);
    }

    overlay.classList.remove('hidden');
    await wait(320);

    // 阶段 1：每张作业照片从空中飞入对应的第 i 节火车车厢车窗里！
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      const photoUrl = photoUrls[i];
      const targetCar = document.getElementById(`cinema-car-${i}`);
      const targetWin = document.getElementById(`cinema-win-${i}`);
      const winRect = targetWin.getBoundingClientRect();

      const orb = document.createElement('div');
      orb.className = 'photo-orb';
      const startX = window.innerWidth * ((i + 1) / (stations.length + 1)) - 56;
      const startY = window.innerHeight * 0.22;
      orb.style.left = `${startX}px`;
      orb.style.top = `${startY}px`;
      orb.innerHTML = photoUrl ? `<img src="${photoUrl}" />` : `<span>${st.icon || '⭐'}</span>`;
      orbLayer.appendChild(orb);

      Sound.orbFly();
      await wait(80);

      // 精准飞向对应车厢的窗户正中心
      orb.style.left = `${winRect.left + winRect.width / 2 - 56}px`;
      orb.style.top = `${winRect.top + winRect.height / 2 - 43}px`;
      orb.style.transform = 'scale(0.86)';
      await wait(780);

      orb.style.opacity = '0';
      Sound.chargeHit();

      // 车厢窗户亮出真实作业照片并开心弹跳！
      targetWin.innerHTML = photoUrl
        ? `<img src="${photoUrl}" alt="${st.name}" />`
        : `<span class="loaded-badge">⭐</span>`;
      targetCar.classList.add('pop-hit');

      const pct = Math.round(((i + 1) / stations.length) * 100);
      energyFill.style.width = `${pct}%`;
      energyPct.textContent = `${pct}%`;
      await wait(340);
    }

    // 阶段 2：火车头鸣笛，拉着后面满载作业照片的车厢整列向右加速开走！
    stageText.textContent = `🚂 车厢装满啦！拉着作业开往「${dest.name}」！`;
    bubble.classList.add('show');
    Sound.whistle();
    await wait(680);
    Sound.chug();
    trainActor.classList.add('departing');
    await wait(2250);

    // 阶段 3：首次出发发放今日 1 颗大星星 + 漫天彩带 + 简短语音夸奖
    if (isFirstLaunch) {
      rec.launched = true;
      rec.launchedAt = Date.now();
      rec.starEarned = true;
      state.stars += 1;
      persist(true);
    }

    Sound.starFanfare();
    startConfetti('confetti');
    const name = state.childName || '乐乐';
    Sound.speak(`哇！${name}太棒啦！`);

    const remain = Math.max(0, (Number(dest.cost) || 10) - state.stars);
    $('celebrateTitle').textContent = `哇！${name}太棒啦！`;
    if (isFirstLaunch) {
      $('celebrateSub').textContent = remain === 0
        ? `获得 1 颗能量大星星！已经攒够星星到达「${dest.name}」啦，快去兑换站领奖吧！`
        : `获得 1 颗能量大星星！现在共有 ${state.stars} 颗星，离「${dest.name}」只差 ${remain} 颗星啦！`;
    } else {
      $('celebrateSub').textContent = `小火车拉着满满的照片车厢出发啦！现在共有 ${state.stars} 颗能量星！`;
    }
    celeb.classList.remove('hidden');
  }

  $('launchBtn').addEventListener('click', () => {
    if ($('launchBtn').disabled) return;
    playLaunchCinema();
  });

  $('celebrateOkBtn').addEventListener('click', () => {
    Sound.click();
    $('cinemaOverlay').classList.add('hidden');
    cancelAnimationFrame(fxAnimId);
    renderAll();
  });

  // ==================== TAB 2: 星星兑换站 ====================
  function renderRewardsView() {
    $('rewardsStarNum').textContent = state.stars;
    const jar = $('starJarRow');
    jar.innerHTML = '';
    const showMax = Math.max(10, Math.ceil(Math.max(1, state.stars) / 10) * 10);
    for (let i = 0; i < Math.min(showMax, 30); i++) {
      const s = document.createElement('span');
      s.textContent = i < state.stars ? '⭐' : '☆';
      s.style.opacity = i < state.stars ? '1' : '0.45';
      jar.appendChild(s);
    }

    const grid = $('rewardsGrid');
    grid.innerHTML = '';
    const dest = getDestination();

    state.rewards.forEach(r => {
      const isDest = r.id === dest.id;
      const canRedeem = state.stars >= r.cost;
      const card = document.createElement('div');
      card.className = 'reward-card' + (isDest ? ' is-dest' : '');
      card.innerHTML = `
        ${isDest ? '<span class="dest-ribbon">🚂 当前目的地站台</span>' : ''}
        <div class="reward-top">
          <div class="reward-ico">${r.icon || '🎁'}</div>
          <div>
            <h3 class="reward-name">${r.name}</h3>
            <p class="reward-desc">${r.desc || '集齐能量星星就能兑换哦！'}</p>
          </div>
        </div>
        <div class="reward-cost-bar">
          <span>需要 ${r.cost} 颗 ⭐</span>
          <span>${canRedeem ? '🎉 可以兑换啦！' : `还差 ${r.cost - state.stars} 颗`}</span>
        </div>
        <div class="reward-btns">
          <button class="ghost-btn tactile-neutral" data-reward-action="dest" data-id="${r.id}">
            ${isDest ? '📍 已是目的地' : '🗺️ 设为目的地'}
          </button>
          <button class="${canRedeem ? 'primary-btn tactile-primary' : 'ghost-btn'}" data-reward-action="redeem" data-id="${r.id}" ${canRedeem ? '' : 'disabled'}>
            🎁 兑换奖励
          </button>
        </div>
      `;
      grid.appendChild(card);
    });

    const histEl = $('redeemHistoryList');
    if (!state.redeemHistory || state.redeemHistory.length === 0) {
      histEl.innerHTML = '<div class="helper-text">还没有兑换过奖品，加油攒星星吧！</div>';
    } else {
      histEl.innerHTML = state.redeemHistory.slice(0, 15).map(h => `
        <div class="history-row">
          <span>${h.icon || '🎁'} ${h.rewardName}</span>
          <span style="color:#59413C;font-size:12px;">-${h.cost}⭐ · ${h.date}</span>
        </div>
      `).join('');
    }
  }

  $('rewardsGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-reward-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.rewardAction;
    const r = state.rewards.find(x => x.id === btn.dataset.id);
    if (!r) return;

    if (action === 'dest') {
      Sound.click();
      state.destinationId = r.id;
      persist(true);
      renderAll();
      showToast(`🚂 火车目的地与周末大奖站已设为：${r.icon} ${r.name}`);
    } else if (action === 'redeem') {
      if (state.stars < r.cost) return;
      if (!confirm(`确定消耗 ${r.cost} 颗星星兑换「${r.name}」吗？`)) return;
      state.stars -= r.cost;
      state.redeemHistory.unshift({
        id: 'rd_' + Date.now(),
        ts: Date.now(),
        date: formatDate(new Date()),
        icon: r.icon,
        rewardName: r.name,
        cost: r.cost
      });
      persist(true);
      renderAll();
      celebrateRedeem(r);
    }
  });

  function celebrateRedeem(reward) {
    const overlay = $('cinemaOverlay');
    const celeb = $('celebrateCard');
    $('orbLayer').innerHTML = '';
    $('cinemaCarriagesRow').innerHTML = '';
    $('cinemaStageText').textContent = `🎆 恭喜兑换：${reward.icon} ${reward.name}！`;
    $('cinemaEnergyFill').style.width = '100%';
    $('cinemaEnergyPct').textContent = '100%';
    $('cinemaTrainActor').className = 'cinema-train-actor';
    $('trainWhistleBubble').classList.remove('show');
    $('celebrateTitle').textContent = `🎉 兑换成功！`;
    $('celebrateSub').textContent = `${state.childName || '乐乐'}成功兑换了「${reward.icon} ${reward.name}」！爸爸妈妈记得兑现奖励哦！`;
    celeb.classList.remove('hidden');
    overlay.classList.remove('hidden');
    Sound.firework();
    setTimeout(() => Sound.firework(), 450);
    Sound.speak(`哇！${state.childName || '乐乐'}太棒啦！`);
    startConfetti('fireworks');
  }

  // ==================== TAB 3: 火车日记（成长相册） ====================
  async function renderDiaryView() {
    const y = diaryMonth.getFullYear();
    const m = diaryMonth.getMonth();
    $('diaryMonthTitle').textContent = `${y}年${m + 1}月`;

    const firstDay = new Date(y, m, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(y, m + 1, 0).getDate();

    const grid = $('calGrid');
    grid.innerHTML = '';
    for (let i = 0; i < startOffset; i++) {
      const empty = document.createElement('div');
      empty.className = 'cal-day empty';
      grid.appendChild(empty);
    }

    let monthDone = 0;
    const monthEntries = [];

    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const rec = state.days[ds];
      const hasAny = rec && Object.values(rec.tasks || {}).some(t => t.done);
      const isLaunched = Boolean(rec && rec.launched);
      if (isLaunched) monthDone++;
      if (hasAny || isLaunched) monthEntries.push({ date: ds, rec });

      const cell = document.createElement('div');
      cell.className = 'cal-day' + (isLaunched ? ' done' : (hasAny ? ' partial' : '')) + (ds === currentDate ? ' selected' : '');
      cell.innerHTML = `<span>${d}</span>${isLaunched ? '<span class="cal-star">⭐</span>' : ''}`;
      cell.addEventListener('click', () => {
        Sound.click();
        currentDate = ds;
        switchTab('station');
      });
      grid.appendChild(cell);
    }

    $('diaryStats').textContent = `本月已完成 ${monthDone} 天冒险，继续加油！`;

    const feed = $('diaryFeed');
    if (monthEntries.length === 0) {
      feed.innerHTML = '<div class="diary-entry"><p class="helper-text" style="text-align:center;">本月还没有冒险记录，快去能量站打卡吧！🚂</p></div>';
      return;
    }

    feed.innerHTML = '';
    monthEntries.reverse();
    for (const entry of monthEntries) {
      const sched = getDaySchedule(entry.date);
      const stMap = {};
      (sched.stations || []).forEach(s => { stMap[s.id] = s; });

      const card = document.createElement('div');
      card.className = 'diary-entry';
      let photosHtml = '';
      const taskKeys = Object.keys(entry.rec.tasks || {});
      for (const stId of taskKeys) {
        const t = entry.rec.tasks[stId];
        if (!t.done) continue;
        const stInfo = stMap[stId] || { name: stId, icon: '⭐' };
        const url = t.photoKey ? await resolvePhoto(t.photoKey) : null;
        if (url) {
          photosHtml += `
            <div class="diary-photo-tile" data-url="${url}" data-cap="${entry.date} · ${stInfo.name}">
              <img src="${url}" alt="${stInfo.name}" />
              <div class="tile-cap">${stInfo.icon || ''} ${stInfo.name}</div>
            </div>`;
        } else {
          photosHtml += `
            <div class="diary-photo-tile">
              <div style="height:110px;display:flex;align-items:center;justify-content:center;font-size:34px;">✅</div>
              <div class="tile-cap">${stInfo.icon || ''} ${stInfo.name}</div>
            </div>`;
        }
      }

      card.innerHTML = `
        <div class="diary-entry-head">
          <span>📅 ${entry.date}（${WEEKDAY_NAMES[getWeekday(entry.date)]}）</span>
          <span>${entry.rec.launched ? '⭐ 已出发领星' : '⛽ 装车中'}</span>
        </div>
        <div class="diary-photos">${photosHtml}</div>
      `;
      feed.appendChild(card);
    }
  }

  $('diaryFeed').addEventListener('click', (e) => {
    const tile = e.target.closest('.diary-photo-tile');
    if (tile && tile.dataset.url) {
      openLightbox(tile.dataset.url, tile.dataset.cap || '');
    }
  });

  // ==================== TAB 4: 家长模式 ====================
  function renderParentView() {
    $('parentLockCard').classList.toggle('hidden', parentUnlocked);
    $('parentPanel').classList.toggle('hidden', !parentUnlocked);
    if (!parentUnlocked) return;

    $('ghOwner').value = ghCfg.owner || '';
    $('ghRepo').value = ghCfg.repo || '';
    $('ghBranch').value = ghCfg.branch || 'main';
    $('ghToken').value = ghCfg.token || '';
    $('ghStatusBox').textContent = GitHubSync.isConfigured(ghCfg)
      ? `✅ 已绑定仓库：${ghCfg.owner}/${ghCfg.repo}（分支：${ghCfg.branch || 'main'}）`
      : '当前模式：本地离线存储（数据保存在本设备浏览器中）';

    renderParentScheduleEditor();

    const list = $('parentRewardsList');
    list.innerHTML = '';
    state.rewards.forEach(r => {
      const row = document.createElement('div');
      row.className = 'parent-reward-row';
      row.innerHTML = `
        <div><strong>${r.icon} ${r.name}</strong> <span style="color:#7C5800;">(${r.cost}⭐)</span>
          <div style="font-size:12px;color:#59413C;">${r.desc || ''}</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="ghost-btn" data-pr-action="dest" data-id="${r.id}">${state.destinationId === r.id ? '📍当前目的地' : '设为目的地'}</button>
          <button class="danger-btn" data-pr-action="del" data-id="${r.id}">删除</button>
        </div>
      `;
      list.appendChild(row);
    });

    $('childNameInput').value = state.childName || '乐乐';
    $('parentStarReadout').textContent = state.stars;
  }

  function renderParentScheduleEditor() {
    const pills = $('parentWeekdayPills');
    const order = [1, 2, 3, 4, 5, 6, 0];
    pills.innerHTML = order.map(wd => `
      <button class="wday-pill ${wd === parentEditDay ? 'active' : ''}" data-wd="${wd}">${WEEKDAY_NAMES[wd]}</button>
    `).join('');

    const dayCfg = state.schedule[parentEditDay] || TrainStorage.DEFAULT_SCHEDULE[parentEditDay];
    const ed = $('scheduleEditor');
    ed.innerHTML = `
      <label style="display:flex;flex-direction:column;gap:5px;font-size:13px;font-weight:700;margin-bottom:12px;">
        <span>当天主题名称</span>
        <input type="text" id="schedThemeInput" value="${dayCfg.theme}" />
      </label>
      <div id="schedRowsWrap">
        ${dayCfg.stations.map((st, idx) => `
          <div class="sched-item-row" data-idx="${idx}">
            <input type="text" class="st-name-in" value="${st.name}" placeholder="站台名" />
            <input type="text" class="st-time-in" value="${st.time}" placeholder="时长" />
            <input type="text" class="st-desc-in" value="${st.desc}" placeholder="任务描述" />
            <button class="danger-btn" data-del-st="${idx}">删</button>
          </div>
        `).join('')}
      </div>
      <div class="btn-row">
        <button class="ghost-btn" id="addStationRowBtn">➕ 增加一个站台</button>
        <button class="primary-btn tactile-primary" id="saveScheduleBtn">💾 保存当天课表</button>
      </div>
    `;
  }

  $('parentWeekdayPills').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-wd]');
    if (!btn) return;
    parentEditDay = Number(btn.dataset.wd);
    renderParentScheduleEditor();
  });

  $('scheduleEditor').addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-st]');
    if (delBtn) {
      const idx = Number(delBtn.dataset.delSt);
      state.schedule[parentEditDay].stations.splice(idx, 1);
      renderParentScheduleEditor();
      return;
    }
    if (e.target.id === 'addStationRowBtn') {
      const list = state.schedule[parentEditDay].stations;
      const n = list.length + 1;
      const c = COLORS[(n - 1) % COLORS.length];
      list.push({ id: 's' + Date.now(), name: `${n}号站台`, time: '5分钟', icon: '⭐', color: c.color, tint: c.tint, desc: '新任务内容' });
      renderParentScheduleEditor();
    } else if (e.target.id === 'saveScheduleBtn') {
      const theme = $('schedThemeInput').value.trim() || '探险日';
      const rows = document.querySelectorAll('#schedRowsWrap .sched-item-row');
      const oldList = state.schedule[parentEditDay].stations;
      const newStations = [];
      rows.forEach((row, i) => {
        const prev = oldList[i] || {};
        const c = COLORS[i % COLORS.length];
        newStations.push({
          id: prev.id || ('s' + (i + 1)),
          name: row.querySelector('.st-name-in').value.trim() || `${i + 1}号站台`,
          time: row.querySelector('.st-time-in').value.trim() || '5分钟',
          icon: prev.icon || '🚂',
          color: prev.color || c.color,
          tint: prev.tint || c.tint,
          desc: row.querySelector('.st-desc-in').value.trim() || '完成任务'
        });
      });
      state.schedule[parentEditDay] = { theme, stations: newStations };
      persist(true);
      showToast('✅ 课表已保存！');
    }
  });

  $('resetScheduleBtn').addEventListener('click', () => {
    if (!confirm('确定恢复为 PPT 默认的一周时刻表吗？')) return;
    state.schedule = JSON.parse(JSON.stringify(TrainStorage.DEFAULT_SCHEDULE));
    persist(true);
    renderParentScheduleEditor();
    showToast('✅ 已恢复 PPT 默认课表');
  });

  $('parentRewardsList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pr-action]');
    if (!btn) return;
    const act = btn.dataset.prAction;
    const id = btn.dataset.id;
    if (act === 'dest') {
      state.destinationId = id;
      persist(true);
      renderAll();
      showToast('🚂 目的地已更新！');
    } else if (act === 'del') {
      if (state.rewards.length <= 1) return showToast('至少保留 1 个奖品哦');
      state.rewards = state.rewards.filter(r => r.id !== id);
      persist(true);
      renderAll();
    }
  });

  $('addRewardBtn').addEventListener('click', () => {
    const icon = $('newRewardIcon').value.trim() || '🎁';
    const cost = Math.max(1, Number($('newRewardCost').value) || 10);
    const name = $('newRewardName').value.trim();
    const desc = $('newRewardDesc').value.trim();
    if (!name) return showToast('请输入奖品或目的地名称');
    state.rewards.push({ id: 'r_' + Date.now(), icon, cost, name, desc });
    $('newRewardName').value = '';
    $('newRewardDesc').value = '';
    persist(true);
    renderAll();
    showToast(`✅ 已添加「${name}」！`);
  });

  $('unlockParentBtn').addEventListener('click', () => {
    const val = $('pinInput').value.trim();
    if (val === (state.parentPin || '1234')) {
      parentUnlocked = true;
      $('pinError').textContent = '';
      $('pinInput').value = '';
      Sound.click();
      renderParentView();
    } else {
      $('pinError').textContent = '密码不对哦（默认 1234）';
    }
  });
  $('pinInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('unlockParentBtn').click(); });
  $('lockParentBtn').addEventListener('click', () => {
    parentUnlocked = false;
    renderParentView();
  });

  document.querySelectorAll('.subtab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.subtab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.subpanel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      $(`sub-${btn.dataset.sub}`).classList.add('active');
    });
  });

  $('saveGhBtn').addEventListener('click', async () => {
    const cfg = {
      owner: $('ghOwner').value.trim(),
      repo: $('ghRepo').value.trim(),
      branch: $('ghBranch').value.trim() || 'main',
      token: $('ghToken').value.trim()
    };
    $('ghStatusBox').textContent = '⏳ 正在测试连接 GitHub...';
    try {
      const info = await GitHubSync.testConnection(cfg);
      if (!cfg.branch && info.defaultBranch) cfg.branch = info.defaultBranch;
      ghCfg = cfg;
      TrainStorage.saveGhConfig(ghCfg);
      $('ghStatusBox').textContent = `✅ 连接成功：${info.fullName}（${info.isPrivate ? '私有仓库' : '公开仓库'}）`;
      await runCloudSync(true);
    } catch (e) {
      $('ghStatusBox').textContent = '❌ ' + e.message;
    }
  });

  $('syncNowBtn').addEventListener('click', () => runCloudSync(true));
  $('clearGhBtn').addEventListener('click', () => {
    ghCfg = { owner: '', repo: '', branch: 'main', token: '' };
    TrainStorage.saveGhConfig(ghCfg);
    renderAll();
    showToast('已切换回本地离线模式');
  });

  $('copyMagicLinkBtn').addEventListener('click', async () => {
    if (!GitHubSync.isConfigured(ghCfg)) return showToast('请先保存有效的 GitHub 配置');
    const link = GitHubSync.buildMagicLink(ghCfg);
    try {
      await navigator.clipboard.writeText(link);
      showToast('📋 快捷配置链接已复制！发到 iPad 浏览器打开即可');
    } catch (e) {
      prompt('请手动复制此快捷链接发到 iPad 浏览器打开：', link);
    }
  });

  $('exportBackupBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `乐乐小火车备份_${formatDate(new Date())}.json`;
    a.click();
  });

  $('importBackupInput').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const obj = JSON.parse(r.result);
        state = Object.assign(TrainStorage.createDefaultState(), obj);
        persist(true);
        renderAll();
        showToast('✅ 备份导入成功！');
      } catch (err) {
        showToast('备份文件格式不对');
      }
    };
    r.readAsText(f);
  });

  $('plusStarBtn').addEventListener('click', () => {
    state.stars += 1;
    persist(true);
    renderAll();
  });
  $('minusStarBtn').addEventListener('click', () => {
    state.stars = Math.max(0, state.stars - 1);
    persist(true);
    renderAll();
  });
  $('saveGeneralBtn').addEventListener('click', () => {
    const name = $('childNameInput').value.trim();
    if (name) state.childName = name;
    const np = $('newPinInput').value.trim();
    if (np) {
      if (/^\d{4}$/.test(np)) {
        state.parentPin = np;
        $('newPinInput').value = '';
      } else {
        return showToast('新密码必须是 4 位数字哦');
      }
    }
    persist(true);
    renderAll();
    showToast('✅ 设置已保存！');
  });

  // ==================== 灯箱与全局事件 ====================
  function openLightbox(url, caption) {
    $('lightboxImg').src = url;
    $('lightboxCaption').textContent = caption;
    $('lightbox').classList.remove('hidden');
  }
  $('lightboxClose').addEventListener('click', () => $('lightbox').classList.add('hidden'));
  $('lightbox').addEventListener('click', (e) => { if (e.target.id === 'lightbox') $('lightbox').classList.add('hidden'); });

  document.querySelectorAll('.nav-item[data-tab], .dnav-btn[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  $('jumpMapBtn').addEventListener('click', jumpToAdventureMap);
  $('mobileJumpMapBtn').addEventListener('click', jumpToAdventureMap);
  $('starCounterBtn').addEventListener('click', () => switchTab('rewards'));
  $('quickChangeDestBtn').addEventListener('click', () => switchTab('rewards'));
  $('railDestFlag').addEventListener('click', () => switchTab('rewards'));
  $('syncBtn').addEventListener('click', () => {
    if (GitHubSync.isConfigured(ghCfg)) runCloudSync(true);
    else switchTab('parent');
  });
  $('soundToggleBtn').addEventListener('click', () => {
    Sound.toggle();
    renderHeader();
  });

  $('prevDayBtn').addEventListener('click', () => {
    Sound.click();
    currentDate = addDays(currentDate, -1);
    renderStationView();
    const wd = getWeekday(currentDate);
    animateMapTrainToStop(wd >= 1 && wd <= 5 ? wd - 1 : 5, false);
  });
  $('nextDayBtn').addEventListener('click', () => {
    Sound.click();
    currentDate = addDays(currentDate, 1);
    renderStationView();
    const wd = getWeekday(currentDate);
    animateMapTrainToStop(wd >= 1 && wd <= 5 ? wd - 1 : 5, false);
  });
  $('prevMonthBtn').addEventListener('click', () => {
    Sound.click();
    diaryMonth = new Date(diaryMonth.getFullYear(), diaryMonth.getMonth() - 1, 1);
    renderDiaryView();
  });
  $('nextMonthBtn').addEventListener('click', () => {
    Sound.click();
    diaryMonth = new Date(diaryMonth.getFullYear(), diaryMonth.getMonth() + 1, 1);
    renderDiaryView();
  });

  function renderAll() {
    renderHeader();
    if (activeTab === 'station') renderStationView();
    if (activeTab === 'rewards') renderRewardsView();
    if (activeTab === 'diary') renderDiaryView();
    if (activeTab === 'parent') renderParentView();
  }

  // ==================== 初始化 ====================
  async function init() {
    const magic = GitHubSync.parseMagicLink();
    if (magic) {
      ghCfg = magic;
      TrainStorage.saveGhConfig(ghCfg);
      showToast('☁️ 已自动导入 GitHub 云同步配置！');
    }

    renderAll();

    if (GitHubSync.isConfigured(ghCfg)) {
      runCloudSync(false);
    }
  }

  init();
})();
