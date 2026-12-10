// ==================== 默认数据、本地状态与 IndexedDB 照片存储 ====================
(function () {
  const STATE_KEY = 'lele_train_state_v1';
  const GH_KEY = 'lele_train_gh_cfg_v1';
  const DB_NAME = 'lele_train_photos_db';
  const STORE_NAME = 'photos';

  // 按 PPT 一周时刻表预设（0=周日, 1=周一 ... 6=周六）
  const DEFAULT_SCHEDULE = {
    1: {
      theme: '探险日 · 能量补给站',
      stations: [
        { id: 's1', name: '1号站台', time: '5分钟', icon: '✏️', color: '#FF5A5F', tint: '#FFF1F1', desc: '认识1个汉字宝宝 + 铺好火车轨道（控笔/写字）' },
        { id: 's2', name: '2号站台', time: '5分钟', icon: '🦸', color: '#FFB703', tint: '#FFF9E6', desc: '认识1个英语单词 + 加上超人动作' },
        { id: 's3', name: '3号站台', time: '5分钟', icon: '🚀', color: '#3A86FF', tint: '#EEF5FF', desc: '完成火花思维 / 伴鱼英语小任务' }
      ]
    },
    2: {
      theme: '火花思维日 · 挑战大魔王',
      stations: [
        { id: 's1', name: '热身站台', time: '15分钟', icon: '🔥', color: '#FF8A3D', tint: '#FFF3E6', desc: '15分钟能量热身，做好课前准备！' },
        { id: 's2', name: '数学大魔王', time: '20:20', icon: '👾', color: '#8E5CF7', tint: '#F4EEFF', desc: '晚上 20:20 挑战数学大魔王（火花思维）' }
      ]
    },
    3: {
      theme: '探险日 · 能量补给站',
      stations: [
        { id: 's1', name: '1号站台', time: '5分钟', icon: '✏️', color: '#FF5A5F', tint: '#FFF1F1', desc: '认识1个汉字宝宝 + 铺好火车轨道（控笔/写字）' },
        { id: 's2', name: '2号站台', time: '5分钟', icon: '🦸', color: '#FFB703', tint: '#FFF9E6', desc: '认识1个英语单词 + 加上超人动作' },
        { id: 's3', name: '3号站台', time: '5分钟', icon: '🚀', color: '#3A86FF', tint: '#EEF5FF', desc: '完成火花思维 / 伴鱼英语小任务' }
      ]
    },
    4: {
      theme: '围棋+英语日 · 轻松闯关不写字',
      stations: [
        { id: 's1', name: '围棋站台', time: '18:30', icon: '⚫', color: '#2BB673', tint: '#E9FAF1', desc: '18:30 围棋对决，落子如飞！' },
        { id: 's2', name: '英语站台', time: '20:30', icon: '🐠', color: '#3A86FF', tint: '#EEF5FF', desc: '20:30 伴鱼英语，轻松闯关不写字！' }
      ]
    },
    5: {
      theme: '双响炮日 · 周末大奖就在眼前',
      stations: [
        { id: 's1', name: '英语站台', time: '18:30', icon: '🐠', color: '#FF4D8D', tint: '#FFF0F6', desc: '18:30 伴鱼英语，大声说出来！' },
        { id: 's2', name: '思维站台', time: '20:20', icon: '✨', color: '#8E5CF7', tint: '#F4EEFF', desc: '20:20 火花思维，周末大奖就在眼前！' }
      ]
    },
    6: {
      theme: '周末自由探险日',
      stations: [
        { id: 's1', name: '故事站台', time: '自由', icon: '📚', color: '#FF8A3D', tint: '#FFF3E6', desc: '读一本喜欢的绘本或故事书' },
        { id: 's2', name: '快乐站台', time: '自由', icon: '🌈', color: '#2BB673', tint: '#E9FAF1', desc: '户外运动或完成一个小作品' }
      ]
    },
    0: {
      theme: '周末自由探险日',
      stations: [
        { id: 's1', name: '故事站台', time: '自由', icon: '📚', color: '#FF8A3D', tint: '#FFF3E6', desc: '读一本喜欢的绘本或故事书' },
        { id: 's2', name: '快乐站台', time: '自由', icon: '🌈', color: '#2BB673', tint: '#E9FAF1', desc: '户外运动或完成一个小作品' }
      ]
    }
  };

  const DEFAULT_REWARDS = [
    { id: 'r_zoo', icon: '🦁', name: '周末去动物园', desc: '坐着小火车去动物园看大狮子和小猴子！', cost: 10 },
    { id: 'r_park', icon: '🎡', name: '去游乐场大冒险', desc: '周末去游乐场痛痛快快玩一场！', cost: 10 },
    { id: 'r_mystery', icon: '🎁', name: '神秘小奖励', desc: '集齐 10 颗能量星开启神秘礼物盒！', cost: 10 },
    { id: 'r_train', icon: '🚂', name: '超级火车大奖', desc: '集齐 30 颗能量星赢得终极超级大奖！', cost: 30 }
  ];

  function createDefaultState() {
    return {
      version: 1,
      updatedAt: Date.now(),
      childName: '乐乐',
      parentPin: '1234',
      stars: 0,
      destinationId: 'r_zoo',
      schedule: JSON.parse(JSON.stringify(DEFAULT_SCHEDULE)),
      rewards: JSON.parse(JSON.stringify(DEFAULT_REWARDS)),
      days: {},
      redeemHistory: []
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      return Object.assign(createDefaultState(), parsed);
    } catch (e) {
      return createDefaultState();
    }
  }

  function saveState(state) {
    state.updatedAt = Date.now();
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  }

  function loadGhConfig() {
    try {
      const raw = localStorage.getItem(GH_KEY);
      return raw ? JSON.parse(raw) : { owner: '', repo: '', branch: 'main', token: '' };
    } catch (e) {
      return { owner: '', repo: '', branch: 'main', token: '' };
    }
  }

  function saveGhConfig(cfg) {
    localStorage.setItem(GH_KEY, JSON.stringify(cfg));
  }

  // ==================== IndexedDB 照片存取 ====================
  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function savePhoto(key, dataUrl) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(dataUrl, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getPhoto(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function deletePhoto(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // 前端压缩作业照片（最长边 900px，JPEG 0.78，清晰省空间）
  function compressImage(file, maxSide = 900, quality = 0.78) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('解析图片失败'));
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          if (w > maxSide || h > maxSide) {
            if (w >= h) {
              h = Math.round((h * maxSide) / w);
              w = maxSide;
            } else {
              w = Math.round((w * maxSide) / h);
              h = maxSide;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  window.TrainStorage = {
    DEFAULT_SCHEDULE,
    DEFAULT_REWARDS,
    createDefaultState,
    loadState,
    saveState,
    loadGhConfig,
    saveGhConfig,
    savePhoto,
    getPhoto,
    deletePhoto,
    compressImage
  };
})();
