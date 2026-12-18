// ========================================================
// 巷口麵店記帳 - 主程式邏輯 (App.js)
// ========================================================

// 預設分類表 (對應 Google Sheet 損益表與記帳本)
const CATEGORIES_CONFIG = {
  '營收 (銷售額)': ['現金', '吳柏毅', 'LINE PAY', '其他支付'],
  '銷售成本': [
    '水餃', '中泰', '餛飩', '禾家歡', '杰帆', '菜市場', '麵',
    '十甲旺內臟', '靜宜豬肉', '蛋', '豬耳朵', '百豐',
    '米食家', '彰化', '頭張素料', '新東', '九大', '宥杏', '萬成'
  ],
  '營業支出': [
    '薪水', '租金', '水費', '天然氣', '天然氣（公司）', '電費', '電話網路', 'POS',
    '營業雜支', '吳伯毅抽成', 'line抽成', '健保', '設備', '裝潢'
  ],
  '房屋': ['116租金', '118租金', '118房貸', '116房貸', '潭子房貸'],
  '生活支出': [
    '飲食', '生活雜支', '好市多', '貓', '機車', '汽車', '旅遊',
    '天然氣', '串流平台'
  ]
};

// 常用捷徑分類清單 (顯示在表單晶片按鈕)
const QUICK_CHIPS = [
  '飲食', '設備', '貓', '菜市場',
  '麵', '豬肉', '水餃', '蛋',
  '電費', '水費', '瓦斯', '雜支'
];

// 預設 Demo 測試資料 (完美符合截圖畫面，離線或無 API 時依然能展示)
const DEMO_ENTRIES = [
  { id: 'd1', date: '2026-09-03', type: '支出', section: '生活支出', category: '飲食', account: '現金', amount: 80, note: '巷口麵店' },
  { id: 'd2', date: '2026-09-03', type: '支出', section: '生活支出', category: '飲食', account: '現金', amount: 120, note: '巷口麵店' },
  { id: 'd3', date: '2026-09-03', type: '支出', section: '營業支出', category: '設備', account: '現金', amount: 1500, note: '巷口麵店 | 角鋼' },
  { id: 'd4', date: '2026-09-03', type: '支出', section: '營業支出', category: '設備', account: '現金', amount: 800, note: '巷口麵店 | 飯鍋' },
  { id: 'd5', date: '2026-09-03', type: '支出', section: '生活支出', category: '貓', account: '現金', amount: 323, note: '巷口麵店 | 貓砂盆' },
  { id: 'd6', date: '2026-09-01', type: '支出', section: '銷售成本', category: '水餃', account: '小花', amount: 2400, note: '水餃皮進貨' },
  { id: 'd7', date: '2026-09-02', type: '支出', section: '銷售成本', category: '菜市場', account: '羅', amount: 1250, note: '蔥、青菜' },
  { id: 'd8', date: '2026-09-04', type: '支出', section: '銷售成本', category: '靜宜豬肉', account: '小花', amount: 3600, note: '絞肉、胛心' },
  { id: 'd9', date: '2026-09-05', type: '支出', section: '營業支出', category: '瓦斯', account: '公司', amount: 1800, note: '瓦斯兩桶' },
  { id: 'd10', date: '2026-09-06', type: '支出', section: '生活支出', category: '飲食', account: '現金', amount: 150, note: '午餐' },
  { id: 'd11', date: '2026-09-07', type: '支出', section: '銷售成本', category: '麵', account: '羅', amount: 1800, note: '拉麵、陽春麵條' },
  { id: 'd12', date: '2026-09-08', type: '支出', section: '銷售成本', category: '蛋', account: '現金', amount: 960, note: '白蛋兩箱' },
  { id: 'd13', date: '2026-09-10', type: '支出', section: '生活支出', category: '好市多', account: '小花', amount: 2150, note: '清潔劑、紙巾' },
  { id: 'd14', date: '2026-09-11', type: '支出', section: '生活支出', category: '貓', account: '現金', amount: 450, note: '飼料' },
  { id: 'd15', date: '2026-09-12', type: '支出', section: '營業支出', category: '營業雜支', account: '現金', amount: 380, note: '免洗餐具' },
  { id: 'd16', date: '2026-09-13', type: '支出', section: '銷售成本', category: '十甲旺內臟', account: '羅', amount: 1600, note: '大腸、肝連' },
  { id: 'd17', date: '2026-09-14', type: '支出', section: '銷售成本', category: '菜市場', account: '小花', amount: 890, note: '蔬菜補貨' }
];

class BookkeepingApp {
  constructor() {
    const now = new Date();
    // 預設永遠精準對齊「今天」的真實日期與真實月份
    this.currentYear = now.getFullYear();
    this.currentMonth = now.getMonth() + 1; // 1-12
    this.selectedDate = this.formatDate(now);

    this.currentView = 'calendar'; // 'calendar' 或 'list'
    this.pendingWriteCount = 0;
    this.writeGeneration = 0;
    this.lastSyncTime = 0;
    this.expectedSignatureCounts = {};
    this.initDeletedTombstones();
    this.entries = this.loadLocalEntries();
    this.unreimbursedCache = this.loadUnreimbursedCache();
    
    this.initElements();
    this.bindEvents();
    this.initFormOptions();
    this.render();
    
    // 啟動時預設從 Google Sheet 拉取當前月份的最新資料 (秒開不卡頓)
    this.syncFromBackend(this.currentYear, this.currentMonth, false);
    // 背景預先抓取未結清代墊資料，讓點開「🏛️ 帳戶」秒開且資料最新
    setTimeout(() => this.prefetchUnreimbursed(), 1500);

    // 當使用者從 LINE 或背景切換回網頁時，使用節流與寫入保護避免與新增記帳發生衝突
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.triggerBackgroundSync();
      }
    });
    window.addEventListener('focus', () => {
      this.triggerBackgroundSync();
    });
  }

  triggerBackgroundSync() {
    if (this.pendingWriteCount > 0) return;
    if (this.addModal && this.addModal.classList.contains('active')) return;
    const now = Date.now();
    if (now - (this.lastSyncTime || 0) < 12000) return;
    if (now - (this._lastSubmitTime || 0) < 8000) return;
    this.syncFromBackend(this.currentYear, this.currentMonth, false);
  }

  getItemSignature(item) {
    if (!item) return '';
    return [
      item.date || '',
      item.type || '支出',
      (item.category || '').trim(),
      Number(item.amount) || 0,
      (item.account || '').trim().toLowerCase(),
      (item.note || '').trim()
    ].join('|');
  }

  // 初始化已刪除項目的墓碑快取 (防止雲端延遲導致刪除的資料復活)
  initDeletedTombstones() {
    try {
      // 升級至 v=20，重置快取確保與雲端試算表精確同步
      const v = localStorage.getItem('xiangkou_tombstone_version');
      if (v !== 'v20') {
        localStorage.removeItem('xiangkou_deleted_items');
        localStorage.setItem('xiangkou_tombstone_version', 'v20');
      }
      const raw = localStorage.getItem('xiangkou_deleted_items');
      this.deletedItems = raw ? JSON.parse(raw) : [];
      const fifteenMinsAgo = Date.now() - 15 * 60 * 1000;
      this.deletedItems = this.deletedItems.filter(d => d.time > fifteenMinsAgo);
      this.saveDeletedTombstones();
    } catch (e) {
      this.deletedItems = [];
    }
  }

  saveDeletedTombstones() {
    try {
      localStorage.setItem('xiangkou_deleted_items', JSON.stringify(this.deletedItems));
    } catch (e) {}
  }

  markItemAsDeleted(item) {
    if (!item) return;
    const entry = {
      id: item.id || '',
      uid: item.uid || '',
      rowId: item.rowId || '',
      date: item.date || '',
      category: item.category || '',
      amount: Number(item.amount) || 0,
      account: (item.account || '').trim().toLowerCase(),
      time: Date.now()
    };
    this.deletedItems.push(entry);
    this.saveDeletedTombstones();
  }

  // 判斷某個刪除墓碑是否就是這筆雲端紀錄
  // 有永久編號 → 只比編號；舊墓碑沒有編號 → 列號相同「且」內容也相同才算 (避免刪除後列號位移把別筆帳藏起來)
  tombstoneIdMatch(tb, item) {
    if (tb.uid && item.uid) {
      return tb.uid === item.uid;
    }
    const sameRow = (tb.rowId && (tb.rowId === item.rowId || tb.rowId === item.id || tb.rowId === 'row_' + item.rowId)) ||
                    (tb.id && (tb.id === item.id || tb.id === item.rowId));
    if (!sameRow) return false;
    return tb.date === item.date &&
           tb.category === item.category &&
           Math.abs(Number(tb.amount) - Number(item.amount)) < 0.001 &&
           (tb.account || '').trim().toLowerCase() === (item.account || '').trim().toLowerCase();
  }

  isItemDeleted(item) {
    if (!item || !Array.isArray(this.deletedItems)) return false;
    if (item.id) {
      return this.deletedItems.some(d => d.id && d.id === item.id);
    }
    return false;
  }

  // 讀取本地快取資料
  loadLocalEntries() {
    const saved = localStorage.getItem('xiangkou_entries');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && !parsed.some(item => item.id === 'd1')) {
          return parsed;
        }
      } catch (e) {}
    }
    return [];
  }

  saveLocalEntries() {
    localStorage.setItem('xiangkou_entries', JSON.stringify(this.entries));
  }

  formatDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  initElements() {
    // 頂部導覽
    this.todayBtn = document.getElementById('today-btn');
    this.tabCalendar = document.getElementById('tab-calendar');
    this.tabList = document.getElementById('tab-list');
    this.calendarView = document.getElementById('calendar-view');

    // 月份切換
    this.monthDisplay = document.getElementById('month-display');
    this.prevMonthBtn = document.getElementById('prev-month-btn');
    this.nextMonthBtn = document.getElementById('next-month-btn');

    // 行事曆網格
    this.daysGrid = document.getElementById('days-grid');

    // 統計列
    this.summaryTypeLabel = document.getElementById('summary-type-label');
    this.summaryAmount = document.getElementById('summary-amount');
    this.summaryDetails = document.getElementById('summary-details');

    // 明細列表
    this.transactionsContainer = document.getElementById('transactions-container');
    this.transactionsList = document.getElementById('transactions-list');

    // 底部導覽
    this.navHome = document.getElementById('nav-home');
    this.navAccounts = document.getElementById('nav-accounts');
    this.navAdd = document.getElementById('nav-add');
    this.navCharts = document.getElementById('nav-charts');
    this.navSettings = document.getElementById('nav-settings');

    // 彈出視窗
    this.addModal = document.getElementById('add-modal');
    this.closeAddModalBtn = document.getElementById('close-add-modal');
    this.recordForm = document.getElementById('record-form');
    this.entryAmount = document.getElementById('entry-amount');
    this.toggleSignBtn = document.getElementById('toggle-sign-btn');
    this.amountSignSymbol = document.getElementById('amount-sign-symbol');
    this.entryDate = document.getElementById('entry-date');
    this.entryCategorySelect = document.getElementById('entry-category-select');
    this.entryAccount = document.getElementById('entry-account');
    this.entryCustomAccount = document.getElementById('entry-custom-account');
    this.entryNote = document.getElementById('entry-note');
    this.typeBtnExpense = document.getElementById('type-btn-expense');
    this.typeBtnIncome = document.getElementById('type-btn-income');
    this.categoryChips = document.getElementById('category-chips');

    // 帳戶視窗
    this.accountsModal = document.getElementById('accounts-modal');
    this.closeAccountsModalBtn = document.getElementById('close-accounts-modal');
    this.unreimbursedListContent = document.getElementById('unreimbursed-list-content');

    // 設定視窗
    this.settingsModal = document.getElementById('settings-modal');
    this.closeSettingsModalBtn = document.getElementById('close-settings-modal');
    this.settingGasUrl = document.getElementById('setting-gas-url');
    this.saveSettingsBtn = document.getElementById('save-settings-btn');
    this.reloadBtn = document.getElementById('reload-btn');
    this.forceReloadBtn = document.getElementById('force-reload-btn');
    this.syncPnlBtn = document.getElementById('sync-pnl-btn');

    // 損益分析視窗
    this.pnlModal = document.getElementById('pnl-modal');
    this.closePnlModalBtn = document.getElementById('close-pnl-modal');
    this.pnlModalTitle = document.getElementById('pnl-modal-title');
    this.pnlModalContent = document.getElementById('pnl-modal-content');

    // 搜尋記帳視窗
    this.searchBtn = document.getElementById('search-btn');
    this.searchModal = document.getElementById('search-modal');
    this.closeSearchModalBtn = document.getElementById('close-search-modal');
    this.searchInput = document.getElementById('search-input');
    this.searchClearBtn = document.getElementById('search-clear-btn');
    this.searchSummary = document.getElementById('search-summary');
    this.searchResults = document.getElementById('search-results');
    this.searchScope = 'all';
    this.searchType = 'all';
    this.searchLimit = 80;
    this.searchAllEntries = null;
    this.searchLoadingAll = false;

    // 轉為合夥人先墊視窗
    this.transferAdvanceModal = document.getElementById('transfer-advance-modal');
    this.closeTransferAdvanceModalBtn = document.getElementById('close-transfer-advance-modal');
    this.cancelTransferAdvanceBtn = document.getElementById('cancel-transfer-advance-btn');
    this.confirmTransferAdvanceBtn = document.getElementById('confirm-transfer-advance-btn');
    this.transferAdvanceSummary = document.getElementById('transfer-advance-summary');
    this.transferTargetAccount = document.getElementById('transfer-target-account');
    this.transferCustomAccount = document.getElementById('transfer-custom-account');
    this.transferNote = document.getElementById('transfer-note');
    this.pendingTransferData = null;

    // 記帳人身分
    this.operatorName = localStorage.getItem('xiangkou_operator') || '小花';
    this.currentOperatorLabel = document.getElementById('current-operator-label');
    this.changeOperatorBtn = document.getElementById('change-operator-btn');

    // Toast
    this.toast = document.getElementById('toast-msg');
  }

  bindEvents() {
    // 切換記帳人身分
    if (this.changeOperatorBtn) {
      this.changeOperatorBtn.addEventListener('click', () => {
        const name = prompt('請輸入這支手機的記帳人名字（例如：小花、羅、老闆）：', this.operatorName);
        if (name && name.trim()) {
          this.operatorName = name.trim();
          localStorage.setItem('xiangkou_operator', this.operatorName);
          if (this.currentOperatorLabel) {
            this.currentOperatorLabel.textContent = this.operatorName;
          }
          this.showToast(`👤 已將本機記帳人設為：${this.operatorName}`);
        }
      });
    }

    // 視圖切換 (行事曆 vs 清單)
    this.tabCalendar.addEventListener('click', () => this.switchView('calendar'));
    this.tabList.addEventListener('click', () => this.switchView('list'));

    // 回到今天按鈕
    this.todayBtn.addEventListener('click', () => {
      const now = new Date();
      const prevY = this.currentYear;
      const prevM = this.currentMonth;
      this.currentYear = now.getFullYear();
      this.currentMonth = now.getMonth() + 1;
      this.selectedDate = this.formatDate(now);
      this.render();
      this.showToast('📅 已回到今天');
      if (prevY !== this.currentYear || prevM !== this.currentMonth) {
        this.syncFromBackend(this.currentYear, this.currentMonth);
      }
    });

    // 月份切換
    this.prevMonthBtn.addEventListener('click', () => this.changeMonth(-1));
    this.nextMonthBtn.addEventListener('click', () => this.changeMonth(1));

    // 底部按鈕
    this.navHome.addEventListener('click', () => {
      this.setActiveNav(this.navHome);
      this.switchView('calendar');
    });

    this.navAdd.addEventListener('click', () => this.openAddModal());
    this.closeAddModalBtn.addEventListener('click', () => this.closeAddModal());

    this.navAccounts.addEventListener('click', () => this.openAccountsModal());
    this.closeAccountsModalBtn.addEventListener('click', () => this.closeAccountsModal());

    this.navCharts.addEventListener('click', () => {
      this.openPnlModal();
    });
    this.closePnlModalBtn.addEventListener('click', () => this.closePnlModal());

    this.navSettings.addEventListener('click', () => this.openSettingsModal());
    this.closeSettingsModalBtn.addEventListener('click', () => this.closeSettingsModal());

    // 搜尋記帳視窗事件
    if (this.searchBtn) {
      this.searchBtn.addEventListener('click', () => this.openSearchModal());
    }
    if (this.closeSearchModalBtn) {
      this.closeSearchModalBtn.addEventListener('click', () => this.closeSearchModal());
    }
    if (this.searchModal) {
      this.searchModal.addEventListener('click', (e) => {
        if (e.target === this.searchModal) this.closeSearchModal();
      });
      this.searchModal.querySelectorAll('.search-pill[data-scope]').forEach(btn => {
        btn.addEventListener('click', () => {
          this.searchModal.querySelectorAll('.search-pill[data-scope]').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          this.searchScope = btn.dataset.scope;
          this.searchLimit = 80;
          this.renderSearchResults();
        });
      });
      this.searchModal.querySelectorAll('.search-pill[data-type]').forEach(btn => {
        btn.addEventListener('click', () => {
          this.searchModal.querySelectorAll('.search-pill[data-type]').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          this.searchType = btn.dataset.type;
          this.searchLimit = 80;
          this.renderSearchResults();
        });
      });
    }
    if (this.searchInput) {
      this.searchInput.addEventListener('input', () => {
        this.searchLimit = 80;
        if (this.searchClearBtn) {
          this.searchClearBtn.style.display = this.searchInput.value ? 'flex' : 'none';
        }
        this.renderSearchResults();
      });
    }
    if (this.searchClearBtn) {
      this.searchClearBtn.addEventListener('click', () => {
        this.searchInput.value = '';
        this.searchClearBtn.style.display = 'none';
        this.searchLimit = 80;
        this.renderSearchResults();
        this.searchInput.focus();
      });
    }

    // 帳戶下拉選單 (選「其他」時顯示手動輸入框)
    this.entryAccount.addEventListener('change', () => {
      if (this.entryAccount.value === '__other__') {
        this.entryCustomAccount.style.display = 'block';
        this.entryCustomAccount.focus();
      } else {
        this.entryCustomAccount.style.display = 'none';
      }
    });

    // 收支按鈕切換
    this.typeBtnExpense.addEventListener('click', () => {
      this.typeBtnExpense.classList.add('active', 'expense');
      this.typeBtnIncome.classList.remove('active', 'income');
      this.renderCategorySelect('支出');
    });
    this.typeBtnIncome.addEventListener('click', () => {
      this.typeBtnIncome.classList.add('active', 'income');
      this.typeBtnExpense.classList.remove('active', 'expense');
      this.renderCategorySelect('收入');
    });

    // 正負數切換按鈕
    if (this.toggleSignBtn) {
      this.toggleSignBtn.addEventListener('click', () => this.handleToggleSign());
    }
    if (this.entryAmount) {
      this.initCalculator();
      this.entryAmount.addEventListener('input', () => this.syncSignUI());
    }

    // 表單送出
    this.recordForm.addEventListener('submit', (e) => this.handleFormSubmit(e));

    // 設定儲存
    this.saveSettingsBtn.addEventListener('click', () => {
      const url = this.settingGasUrl.value.trim();
      api.setApiUrl(url);
      this.closeSettingsModal();
      this.showToast('✅ API 網址已儲存，正在同步…');
      this.syncFromBackend();
    });

    // 同步當月損益表
    // 重新讀取網頁 (強制繞過手機 App 快取，載入最新版本)
    const doForceReload = () => {
      if (this.pendingWriteCount > 0) {
        this.showToast('⏳ 還有記帳正在寫入，請稍候再重整');
        return;
      }
      this.showToast('🔄 重新讀取最新版本中…');
      const url = new URL(window.location.href);
      url.searchParams.set('_r', Date.now());
      setTimeout(() => window.location.replace(url.toString()), 150);
    };
    if (this.reloadBtn) this.reloadBtn.addEventListener('click', doForceReload);
    if (this.forceReloadBtn) this.forceReloadBtn.addEventListener('click', doForceReload);

    if (this.syncPnlBtn) {
      this.syncPnlBtn.addEventListener('click', async () => {
        const y = this.currentYear;
        const m = this.currentMonth;
        if (!confirm(`確定要將【${y}年${m}月】的記帳加總同步寫入「損益表」Google Sheet 嗎？`)) {
          return;
        }
        this.showToast(`📈 正在同步 ${y}年${m}月 損益表…`);
        const res = await api.syncPnL(y, m);
        if (res && res.success) {
          alert('📈 損益表同步成功！\n\n' + (res.message || ''));
        } else {
          alert('同步提示: ' + (res.message || '連線逾時'));
        }
      });
    }

    // 點擊 Modal 背景關閉
    [this.addModal, this.accountsModal, this.settingsModal, this.pnlModal, this.transferAdvanceModal].forEach(modal => {
      if (!modal) return;
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          modal.classList.remove('active');
        }
      });
    });

    // 轉為合夥人先墊視窗事件
    if (this.closeTransferAdvanceModalBtn) {
      this.closeTransferAdvanceModalBtn.addEventListener('click', () => this.closeTransferAdvanceModal());
    }
    if (this.cancelTransferAdvanceBtn) {
      this.cancelTransferAdvanceBtn.addEventListener('click', () => this.closeTransferAdvanceModal());
    }
    if (this.transferTargetAccount) {
      this.transferTargetAccount.addEventListener('change', () => {
        const isOther = this.transferTargetAccount.value === '__other__';
        if (this.transferCustomAccount) {
          this.transferCustomAccount.style.display = isOther ? 'block' : 'none';
          if (isOther) this.transferCustomAccount.focus();
        }
      });
    }
    if (this.confirmTransferAdvanceBtn) {
      this.confirmTransferAdvanceBtn.addEventListener('click', () => this.confirmTransferAdvance());
    }
  }

  // 初始化分類清單
  initFormOptions() {
    this.renderCategorySelect('支出');
  }

  // 根據收支性質動態渲染分類選單
  renderCategorySelect(currentType = '支出') {
    this.entryCategorySelect.innerHTML = '';

    if (currentType === '收入') {
      const incomeSections = {
        '營收 (銷售額)': ['現金', '吳柏毅', 'LINE PAY', '其他支付'],
        '房屋 (租金收入)': ['116租金', '118租金'],
        '其他收入': ['其他']
      };
      Object.keys(incomeSections).forEach(section => {
        const group = document.createElement('optgroup');
        group.label = section;
        incomeSections[section].forEach(cat => {
          const opt = document.createElement('option');
          opt.value = cat;
          opt.textContent = `${getCategoryIcon(cat)} ${cat}`;
          group.appendChild(opt);
        });
        this.entryCategorySelect.appendChild(group);
      });
    } else {
      // 支出 (生活支出與飲食在最上面)
      const expenseSections = {
        '生活支出': CATEGORIES_CONFIG['生活支出'],
        '銷售成本': CATEGORIES_CONFIG['銷售成本'],
        '營業支出': CATEGORIES_CONFIG['營業支出'],
        '房屋 (房貸支出)': ['118房貸', '116房貸', '潭子房貸'],
        '其他支出': ['其他']
      };
      Object.keys(expenseSections).forEach(section => {
        const group = document.createElement('optgroup');
        group.label = section;
        expenseSections[section].forEach(cat => {
          const opt = document.createElement('option');
          opt.value = cat;
          opt.textContent = `${getCategoryIcon(cat)} ${cat}`;
          group.appendChild(opt);
        });
        this.entryCategorySelect.appendChild(group);
      });
    }
  }

  // 切換月份
  changeMonth(delta) {
    this.currentMonth += delta;
    if (this.currentMonth > 12) {
      this.currentMonth = 1;
      this.currentYear += 1;
    } else if (this.currentMonth < 1) {
      this.currentMonth = 12;
      this.currentYear -= 1;
    }
    
    // 將選取日期切換至該月第一天
    this.selectedDate = `${this.currentYear}-${String(this.currentMonth).padStart(2, '0')}-01`;
    this.render();
    this.syncFromBackend(this.currentYear, this.currentMonth);
  }

  // 切換視圖 (行事曆 vs 清單)
  switchView(viewName) {
    this.currentView = viewName;
    if (viewName === 'calendar') {
      this.tabCalendar.classList.add('active');
      this.tabList.classList.remove('active');
      this.calendarView.style.display = 'block';
    } else {
      this.tabList.classList.add('active');
      this.tabCalendar.classList.remove('active');
      this.calendarView.style.display = 'none';
    }
    this.render();
  }

  setActiveNav(activeBtn) {
    document.querySelectorAll('.bottom-nav .nav-item').forEach(btn => {
      btn.classList.toggle('active', btn === activeBtn);
    });
  }

  // 渲染主畫面
  render() {
    this.monthDisplay.textContent = `${this.currentYear}年${this.currentMonth}月`;
    if (this.currentView === 'calendar') {
      this.renderCalendarGrid();
      this.renderDayTransactions();
    } else {
      this.renderListTransactions();
    }
  }

  // 渲染行事曆網格
  renderCalendarGrid() {
    this.daysGrid.innerHTML = '';
    const year = this.currentYear;
    const month = this.currentMonth; // 1-12

    // 該月第一天是星期幾 (0: 週日, 1: 週一, ...)
    const firstDayIndex = new Date(year, month - 1, 1).getDay();
    // 該月天數
    const daysInCurrentMonth = new Date(year, month, 0).getDate();
    // 上個月天數
    const daysInPrevMonth = new Date(year, month - 1, 0).getDate();

    // 彙整當月有記帳的日期與收支類型 (綠點表示收入，紅點表示支出)
    const dayStats = {};
    this.entries.forEach(item => {
      if (item.date && item.date.startsWith(`${year}-${String(month).padStart(2, '0')}`)) {
        if (!dayStats[item.date]) {
          dayStats[item.date] = { hasExpense: false, hasIncome: false };
        }
        if (item.type === '收入') {
          dayStats[item.date].hasIncome = true;
        } else {
          dayStats[item.date].hasExpense = true;
        }
      }
    });

    const nowStr = this.formatDate(new Date());

    // 1. 填補上個月尾巴的天數 (如 8/30, 8/31)
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const prevDay = daysInPrevMonth - i;
      const cell = document.createElement('div');
      cell.className = 'day-cell other-month';
      if (i === firstDayIndex - 1) cell.classList.add('sunday');
      cell.innerHTML = `<span class="day-number">${prevDay}</span><div class="day-dots"></div>`;
      this.daysGrid.appendChild(cell);
    }

    // 2. 當月所有天數
    for (let day = 1; day <= daysInCurrentMonth; day++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayOfWeek = new Date(year, month - 1, day).getDay();

      const cell = document.createElement('div');
      cell.className = 'day-cell';
      if (dayOfWeek === 0) cell.classList.add('sunday');
      if (dateStr === this.selectedDate) cell.classList.add('selected');
      if (dateStr === nowStr) cell.classList.add('is-today');

      // 檢查此日是否有記帳 (綠點表示收入，紅點表示支出)
      const stat = dayStats[dateStr];
      let dotsHtml = '';
      if (stat) {
        if (stat.hasIncome) {
          dotsHtml += '<span class="dot income" title="收入"></span>';
        }
        if (stat.hasExpense) {
          dotsHtml += '<span class="dot expense" title="支出"></span>';
        }
      }

      cell.innerHTML = `
        <span class="day-number">${day}</span>
        <div class="day-dots">${dotsHtml}</div>
      `;

      // 點選日期事件
      cell.addEventListener('click', () => {
        this.selectedDate = dateStr;
        document.querySelectorAll('.day-cell').forEach(c => c.classList.remove('selected'));
        cell.classList.add('selected');
        this.renderDayTransactions();
      });

      this.daysGrid.appendChild(cell);
    }

    // 3. 填補下個月開頭的天數，湊滿 35 或 42 格
    const totalCells = firstDayIndex + daysInCurrentMonth;
    const nextDaysCount = totalCells > 35 ? (42 - totalCells) : (35 - totalCells);
    for (let i = 1; i <= nextDaysCount; i++) {
      const cell = document.createElement('div');
      cell.className = 'day-cell other-month';
      cell.innerHTML = `<span class="day-number">${i}</span><div class="day-dots"></div>`;
      this.daysGrid.appendChild(cell);
    }
  }

  // 判斷是否為內部代墊還款 / 代繳卡費移轉（不計入損益營收或費用）
  isInternalTransfer(item) {
    const cat = ((item && item.category) || '').trim();
    return cat === '公司還款' || cat === '代繳卡費';
  }

  // 渲染當日明細清單 (行事曆選中日的項目)
  renderDayTransactions() {
    this.transactionsList.innerHTML = '';
    const dayEntries = this.entries.filter(e => e.date === this.selectedDate);

    // 計算當日支出加總 (完美對應截圖: 支出: 16,083)
    let dayExpense = 0;
    let dayIncome = 0;
    dayEntries.forEach(e => {
      if (this.isInternalTransfer(e)) return;
      const amt = Number(e.amount) || 0;
      if (e.type === '收入') dayIncome += amt;
      else dayExpense += amt;
    });

    if (dayIncome > 0 && dayExpense === 0) {
      this.summaryTypeLabel.textContent = '收入';
      this.summaryAmount.textContent = dayIncome.toLocaleString();
    } else {
      this.summaryTypeLabel.textContent = '支出';
      this.summaryAmount.textContent = dayExpense.toLocaleString();
    }

    // 點擊日期的文字提示 (例如: 9月3日)
    const dateParts = this.selectedDate.split('-');
    const extraIncomeText = (dayIncome > 0 && dayExpense > 0) ? ` · 收入 $${dayIncome.toLocaleString()}` : '';
    this.summaryDetails.textContent = `${Number(dateParts[1])}月${Number(dateParts[2])}日 (${dayEntries.length}筆${extraIncomeText})`;

    if (dayEntries.length === 0) {
      this.transactionsList.innerHTML = `
        <div class="empty-state">
          <div style="font-size:32px;">🍵</div>
          <p>這天還沒有任何記帳紀錄</p>
        </div>
      `;
      return;
    }

    dayEntries.forEach(item => {
      const el = this.createTransactionElement(item);
      this.transactionsList.appendChild(el);
    });
  }

  // 渲染清單模式 (全月份按日期倒序分組)
  renderListTransactions() {
    this.transactionsList.innerHTML = '';
    const monthPrefix = `${this.currentYear}-${String(this.currentMonth).padStart(2, '0')}`;
    const monthEntries = this.entries.filter(e => e.date && e.date.startsWith(monthPrefix));

    // 計算本月總支出
    const totalExp = this.getMonthTotalExpense();
    this.summaryTypeLabel.textContent = '本月支出';
    this.summaryAmount.textContent = totalExp.toLocaleString();
    this.summaryDetails.textContent = `共 ${monthEntries.length} 筆`;

    if (monthEntries.length === 0) {
      this.transactionsList.innerHTML = `
        <div class="empty-state">
          <div style="font-size:32px;">📊</div>
          <p>本月尚無任何記帳紀錄</p>
        </div>
      `;
      return;
    }

    // 依日期分組
    const groups = {};
    monthEntries.forEach(item => {
      if (!groups[item.date]) groups[item.date] = [];
      groups[item.date].push(item);
    });

    const sortedDates = Object.keys(groups).sort().reverse();
    sortedDates.forEach(dateStr => {
      const groupEl = document.createElement('div');
      groupEl.className = 'list-view-group';

      let dayTotal = 0;
      groups[dateStr].forEach(it => {
        if (!this.isInternalTransfer(it) && it.type !== '收入') {
          dayTotal += (Number(it.amount) || 0);
        }
      });

      const parts = dateStr.split('-');
      const header = document.createElement('div');
      header.className = 'list-view-date-header';
      header.innerHTML = `
        <span>${Number(parts[1])}月${Number(parts[2])}日</span>
        <span>當日支出: $${dayTotal.toLocaleString()}</span>
      `;
      groupEl.appendChild(header);

      groups[dateStr].forEach(item => {
        const itemEl = this.createTransactionElement(item);
        groupEl.appendChild(itemEl);
      });

      this.transactionsList.appendChild(groupEl);
    });
  }

  // 建立單筆明細卡片 (完美復刻截圖排版)
  createTransactionElement(item) {
    const el = document.createElement('div');
    el.className = 'transaction-item';

    const icon = getCategoryIcon(item.category);
    const isIncome = item.type === '收入';
    const rawAmt = Number(item.amount) || 0;
    const isNegative = rawAmt < 0;

    let formattedAmount;
    if (isIncome) {
      formattedAmount = rawAmt >= 0 ? `+${rawAmt.toLocaleString()}` : `-${Math.abs(rawAmt).toLocaleString()}`;
    } else {
      formattedAmount = isNegative ? `-$${Math.abs(rawAmt).toLocaleString()}` : `$${rawAmt.toLocaleString()}`;
    }

    const amountClass = isIncome ? 'income' : (isNegative ? 'refund' : 'expense');

    // 副標題格式 (例如: 巷口麵店 | 角鋼)
    let subtitle = item.note ? `${item.note}` : '巷口麵店';
    if (isNegative) {
      subtitle = subtitle ? `[退款/折讓] ${subtitle}` : '[退款/折讓]';
    }

    let accountBadgeText = item.account || '現金';
    if (item.displayName && item.displayName !== item.account) {
      accountBadgeText = `${item.account || '現金'} · ${item.displayName}`;
    }

    el.innerHTML = `
      <div class="item-left">
        <div class="item-icon-badge">${icon}</div>
        <div class="item-info">
          <div class="item-title">${item.category}</div>
          <div class="item-subtitle">${subtitle}</div>
        </div>
      </div>
      <div class="item-right">
        <div class="item-amount-group">
          <div class="item-amount ${amountClass}">${formattedAmount}</div>
          <div class="item-account-badge">${accountBadgeText}</div>
        </div>
        <button class="item-more-btn" title="選項">⋮</button>
      </div>
    `;

    // 點擊 ⋮ 刪除或操作
    const moreBtn = el.querySelector('.item-more-btn');
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (confirm(`確定要刪除這筆「${item.category} $${item.amount}」的紀錄嗎？`)) {
        this.deleteEntry(item);
      }
    });

    // 點擊整筆明細 → 修改
    el.style.cursor = 'pointer';
    el.addEventListener('click', () => this.openEditModal(item));

    return el;
  }

  // 計算本月總支出
  getMonthTotalExpense() {
    const monthPrefix = `${this.currentYear}-${String(this.currentMonth).padStart(2, '0')}`;
    let total = 0;
    this.entries.forEach(e => {
      if (e.date && e.date.startsWith(monthPrefix) && e.type !== '收入' && !this.isInternalTransfer(e)) {
        total += Number(e.amount) || 0;
      }
    });
    return total;
  }

  // 簡易計算機：安全計算金額算式 (只允許數字與 + - * / . ( ))
  evalAmount(raw) {
    let s = String(raw === undefined ? this.entryAmount.value : raw).trim();
    if (!s) return NaN;
    s = s.replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/,/g, '').replace(/\s+/g, '');
    if (!/^[0-9+\-*/.()]+$/.test(s)) return NaN;
    s = s.replace(/[+\-*/.(]+$/, ''); // 去掉結尾未完成的運算子
    if (!s) return NaN;
    try {
      const v = Function('"use strict"; return (' + s + ');')();
      if (typeof v !== 'number' || !isFinite(v)) return NaN;
      return Math.round(v * 100) / 100;
    } catch (e) {
      return NaN;
    }
  }

  // 更新算式預覽 (例如：= 190)
  updateCalcPreview() {
    if (!this.calcPreview) return;
    const raw = this.entryAmount.value.trim();
    if (/[+\-*/×÷()]/.test(raw.replace(/^-/, ''))) {
      const v = this.evalAmount(raw);
      this.calcPreview.textContent = isNaN(v) ? '算式未完成' : `= ${v.toLocaleString()}`;
    } else {
      this.calcPreview.textContent = '';
    }
  }

  initCalculator() {
    this.calcPreview = document.getElementById('calc-preview');
    this.calcPad = document.getElementById('calc-pad');
    const toggleBtn = document.getElementById('calc-toggle-btn');
    if (!this.calcPad || !toggleBtn) return;

    toggleBtn.addEventListener('click', () => {
      const show = this.calcPad.style.display === 'none';
      this.calcPad.style.display = show ? 'grid' : 'none';
      toggleBtn.classList.toggle('negative', show);
      // 開計算機時不跳出手機系統鍵盤
      this.entryAmount.setAttribute('inputmode', show ? 'none' : 'decimal');
      this.entryAmount.blur();
    });

    this.calcPad.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-k]');
      if (!btn) return;
      const k = btn.dataset.k;
      let v = this.entryAmount.value;
      if (k === 'C') v = '';
      else if (k === 'back') v = v.slice(0, -1);
      else if (k === '=') {
        const r = this.evalAmount(v);
        if (!isNaN(r)) v = String(r);
      } else {
        // 連按運算子時替換前一個運算子
        if (/[+\-*/]/.test(k) && /[+\-*/]$/.test(v)) v = v.slice(0, -1);
        v += k;
      }
      this.entryAmount.value = v;
      this.syncSignUI();
    });

    this.entryAmount.addEventListener('blur', () => {
      // 離開欄位時自動把算式換成結果
      const raw = this.entryAmount.value.trim();
      if (/[+\-*/×÷()]/.test(raw.replace(/^-/, ''))) {
        const r = this.evalAmount(raw);
        if (!isNaN(r) && this.calcPad.style.display === 'none') {
          this.entryAmount.value = String(r);
          this.syncSignUI();
        }
      }
    });
  }

  // 正負數切換
  handleToggleSign() {
    const val = this.entryAmount.value.trim();
    if (val) {
      const num = this.evalAmount(val);
      if (!isNaN(num)) {
        this.entryAmount.value = -num;
        this.isNegativeAmount = (-num < 0);
      }
    } else {
      this.isNegativeAmount = !this.isNegativeAmount;
    }
    this.syncSignUI();
  }

  // 同步正負號 UI 狀態
  syncSignUI() {
    this.updateCalcPreview();
    const val = this.evalAmount();
    const isNeg = (!isNaN(val) && val < 0) || (isNaN(val) && this.isNegativeAmount);
    if (this.toggleSignBtn) {
      if (isNeg) {
        this.toggleSignBtn.classList.add('negative');
        this.toggleSignBtn.textContent = '➖ 負數模式 (點此切回正數)';
      } else {
        this.toggleSignBtn.classList.remove('negative');
        this.toggleSignBtn.textContent = '± 正 / 負 切換';
      }
    }
    if (this.amountSignSymbol) {
      this.amountSignSymbol.textContent = isNeg ? '-$' : '$';
    }
  }

  // 打開新增記帳 Modal
  openAddModal() {
    this.editingItem = null;
    const titleEl = document.getElementById('add-modal-title');
    if (titleEl) titleEl.textContent = '記一筆';

    this.isSubmitting = false;
    this.isNegativeAmount = false;
    this.syncSignUI();

    const submitBtn = document.getElementById('submit-record-btn');
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = '送出記帳';
    }

    this.entryDate.value = this.selectedDate;
    this.entryAmount.value = '';
    this.updateCalcPreview();
    this.entryNote.value = '';
    this.entryCustomAccount.value = '';
    this.entryCustomAccount.style.display = 'none';
    this.entryAccount.value = '公司'; // 預設帳戶為公司

    // 顯示當前記帳人身分
    if (this.currentOperatorLabel) {
      this.currentOperatorLabel.textContent = this.operatorName;
    }

    // 預設支出
    this.typeBtnExpense.click();

    this.addModal.classList.add('active');
    setTimeout(() => this.entryAmount.focus(), 150);
  }

  // 打開修改紀錄 Modal (重用記帳表單，欄位預先填入)
  openEditModal(item) {
    if (!item) return;
    this.openAddModal();
    this.editingItem = item;

    const titleEl = document.getElementById('add-modal-title');
    if (titleEl) titleEl.textContent = '修改紀錄';
    const submitBtn = document.getElementById('submit-record-btn');
    if (submitBtn) submitBtn.textContent = '儲存修改';

    // 收支類型 (會重新渲染分類選單)
    if (item.type === '收入') this.typeBtnIncome.click();
    else this.typeBtnExpense.click();

    this.entryDate.value = item.date;
    this.entryAmount.value = item.amount;
    this.syncSignUI();

    // 分類：若選單沒有這個分類 (例如舊資料)，臨時補上避免被改成別的分類
    this.entryCategorySelect.value = item.category;
    if (this.entryCategorySelect.value !== item.category) {
      const opt = document.createElement('option');
      opt.value = item.category;
      opt.textContent = item.category;
      this.entryCategorySelect.appendChild(opt);
      this.entryCategorySelect.value = item.category;
    }

    // 帳戶 / 代墊人
    const acc = item.account || '公司';
    this.entryAccount.value = acc;
    if (this.entryAccount.value !== acc) {
      this.entryAccount.value = '__other__';
      this.entryCustomAccount.value = acc;
      this.entryCustomAccount.style.display = 'block';
    }

    this.entryNote.value = item.note || '';
  }

  closeAddModal() {
    this.addModal.classList.remove('active');
  }

  // 套用修改：先更新畫面，再通知雲端覆蓋該列
  async applyEdit(item, fields) {
    const original = {
      date: item.date,
      category: item.category,
      amount: item.amount,
      account: item.account
    };
    const oldSig = this.getItemSignature(item);

    Object.assign(item, fields);

    // 同步更新 this.entries、this.searchAllEntries 與 this.unreimbursedCache 中的同筆紀錄（避免從「帳戶」或「搜尋」跨月修改時兩邊不同步）
    const isSameRecord = (e) => {
      if (e === item) return true;
      if (item.uid && e.uid && e.uid === item.uid) return true;
      if (item.rowId && e.rowId && String(e.rowId) === String(item.rowId)) return true;
      return false;
    };
    this.entries.forEach(e => {
      if (e !== item && isSameRecord(e)) Object.assign(e, fields);
    });
    this.saveLocalEntries();

    if (Array.isArray(this.searchAllEntries)) {
      this.searchAllEntries.forEach(e => {
        if (e !== item && isSameRecord(e)) Object.assign(e, fields);
      });
    }

    if (Array.isArray(this.unreimbursedCache)) {
      const acc = (item.account || '').trim();
      const stillUnreimbursed = acc && acc !== '現金' && acc !== '公司' && !String(item.reimbursed || '').trim();
      const idx = this.unreimbursedCache.findIndex(isSameRecord);
      if (idx !== -1) {
        if (stillUnreimbursed) {
          Object.assign(this.unreimbursedCache[idx], fields);
        } else {
          this.unreimbursedCache.splice(idx, 1);
        }
        this.saveUnreimbursedCache(this.unreimbursedCache);
      } else if (stillUnreimbursed) {
        this.unreimbursedCache.unshift(Object.assign({}, item));
        this.saveUnreimbursedCache(this.unreimbursedCache);
      }
    }

    // 簽章筆數校正，避免「新增後防重複」機制把改出來的相同紀錄誤判成重複而清掉
    const newSig = this.getItemSignature(item);
    const countOf = (sig) => this.entries.filter(e => this.getItemSignature(e) === sig).length;
    if (this.expectedSignatureCounts[oldSig]) {
      this.expectedSignatureCounts[oldSig].count = countOf(oldSig);
    }
    this.expectedSignatureCounts[newSig] = { count: countOf(newSig), time: Date.now() };

    const editingFromAccounts = !!(this.accountsModal && this.accountsModal.classList.contains('active'));
    const editingFromSearch = !!(this.searchModal && this.searchModal.classList.contains('active'));
    if (!editingFromAccounts && !editingFromSearch) {
      this.selectedDate = item.date;
      const parts = item.date.split('-');
      this.currentYear = Number(parts[0]);
      this.currentMonth = Number(parts[1]);
    }

    this.closeAddModal();
    this.render();
    if (editingFromAccounts) {
      this.renderAccountsList(this.unreimbursedCache || this.entries, false);
    }
    if (editingFromSearch) {
      this.renderSearchResults();
    }
    this.showToast(`✏️ 已修改 ${item.category} $${item.amount}`);

    this.pendingWriteCount = (this.pendingWriteCount || 0) + 1;
    this.writeGeneration = (this.writeGeneration || 0) + 1;

    let ok = false;
    let message = '';
    try {
      // 剛新增還沒拿到列號：等新增完成
      if (item._pendingPromise) {
        try {
          const addRes = await item._pendingPromise;
          if (addRes && addRes.rowId) {
            item.rowId = addRes.rowId;
            if (String(item.id).startsWith('local_')) item.id = 'row_' + addRes.rowId;
            this.saveLocalEntries();
          }
        } catch (err) {}
      }

      const rowId = String(item.id).startsWith('row_') ? item.id : (item.rowId ? 'row_' + item.rowId : '');
      const res = await api.updateEntry({
        uid: item.uid || '',
        rowId: rowId,
        original: original,
        entry: {
          date: item.date,
          type: item.type,
          section: item.section,
          category: item.category,
          account: item.account,
          amount: item.amount,
          note: item.note
        }
      });
      ok = !!(res && res.success);
      message = res ? res.message : '無回應';
    } catch (err) {
      message = String(err);
    } finally {
      this.pendingWriteCount = Math.max(0, (this.pendingWriteCount || 1) - 1);
      this.isSubmitting = false;
    }

    if (!ok) {
      alert('修改未能寫入雲端：' + message + '\n將重新載入雲端資料。');
    }
    // 無論成功與否，以雲端為準重新同步
    setTimeout(() => {
      if (this.pendingWriteCount === 0) {
        this.syncFromBackend(this.currentYear, this.currentMonth, false);
        if (this.accountsModal && this.accountsModal.classList.contains('active')) {
          this.openAccountsModal();
        } else {
          this.prefetchUnreimbursed();
        }
      }
    }, 800);
  }

  // 處理新增記帳送出
  async handleFormSubmit(e) {
    e.preventDefault();
    const now = Date.now();
    if (this.isSubmitting || (now - (this._lastSubmitTime || 0) < 1800)) {
      return;
    }

    let amount = this.evalAmount();
    if (isNaN(amount) || amount === 0) {
      alert('請輸入有效金額或算式（非 0，可為正負數）！');
      return;
    }

    this._lastSubmitTime = now;
    this.isSubmitting = true;

    // 如果使用者在空欄位時點了負數模式，在此將金額轉為負值
    if (this.isNegativeAmount && amount > 0) {
      amount = -amount;
    }

    const submitBtn = document.getElementById('submit-record-btn');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '寫入中…';
    }

    const isIncome = this.typeBtnIncome.classList.contains('active');
    const category = this.entryCategorySelect.value;
    const account = this.entryAccount.value === '__other__' 
      ? (this.entryCustomAccount.value.trim() || '其他') 
      : this.entryAccount.value;
    const date = this.entryDate.value;
    const note = this.entryNote.value.trim();

    // 找出所屬 section（保留內部轉帳「代繳卡費」「公司還款」與「其他」為 section = '其他'，絕不誤歸損益分類）
    let section = '其他';
    if (category === '代繳卡費' || category === '公司還款' || category === '其他') {
      section = '其他';
    } else if (isIncome) {
      if (category === '租金' || category === '116租金' || category === '118租金') {
        section = '房屋';
      } else {
        section = '營收 (銷售額)';
      }
    } else {
      let matched = false;
      for (const sec in CATEGORIES_CONFIG) {
        if (CATEGORIES_CONFIG[sec].includes(category)) {
          section = sec;
          matched = true;
          break;
        }
      }
      if (!matched) {
        section = (this.editingItem && this.editingItem.section) ? this.editingItem.section : '其他';
      }
    }

    // 修改模式：覆蓋原紀錄，不新增
    if (this.editingItem) {
      const target = this.editingItem;
      this.editingItem = null;
      await this.applyEdit(target, {
        date: date,
        type: isIncome ? '收入' : '支出',
        section: section,
        category: category,
        account: account,
        amount: amount,
        note: note
      });
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '送出記帳';
      }
      return;
    }

    // 重複送出防呆：2 分鐘內剛記過完全一樣的內容，先詢問 (跨重新整理也有效)
    const dupSig = this.getItemSignature({
      date: date,
      type: isIncome ? '收入' : '支出',
      category: category,
      amount: amount,
      account: account,
      note: note
    });
    let recentSubmits = [];
    try {
      recentSubmits = JSON.parse(localStorage.getItem('xiangkou_recent_submits') || '[]');
    } catch (err) {}
    recentSubmits = recentSubmits.filter(r => (now - r.time) < 120000);
    if (recentSubmits.some(r => r.sig === dupSig)) {
      if (!confirm('2 分鐘內剛記過一筆一模一樣的紀錄，確定還要再記一筆嗎？')) {
        this.isSubmitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = '送出記帳';
        }
        return;
      }
    }
    recentSubmits.push({ sig: dupSig, time: now });
    try {
      localStorage.setItem('xiangkou_recent_submits', JSON.stringify(recentSubmits));
    } catch (err) {}

    const payload = {
      id: 'local_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      date: date,
      type: isIncome ? '收入' : '支出',
      section: section,
      category: category,
      account: account,
      amount: amount,
      note: note,
      userId: 'web_' + encodeURIComponent(this.operatorName),
      displayName: this.operatorName,
      createdAt: Date.now()
    };
    if (section === '其他') {
      payload.isCustom = true;
      payload.customCategory = category;
      payload.customType = payload.type;
    }

    // 紀錄本次新增後該特徵的預期筆數上限 (防止網路異常重試時雲端多寫入重複筆數)
    const sig = this.getItemSignature(payload);
    const existingSameCount = this.entries.filter(item => this.getItemSignature(item) === sig).length;
    this.expectedSignatureCounts[sig] = {
      count: existingSameCount + 1,
      time: Date.now()
    };

    // 嚴格模式：必須等 Google Sheet 明確回傳寫入成功，才更新畫面與關閉視窗！
    this.pendingWriteCount = (this.pendingWriteCount || 0) + 1;
    this.writeGeneration = (this.writeGeneration || 0) + 1;

    try {
      const res = await api.addEntry(payload);
      if (res && res.success && res.rowId) {
        payload.id = 'row_' + res.rowId;
        payload.rowId = res.rowId;
        if (res.uid) payload.uid = res.uid;
        
        // 成功寫入雲端後，才加入本地畫面
        this.entries.unshift(payload);
        this.saveLocalEntries();
        if (Array.isArray(this.unreimbursedCache) && account && account !== '現金' && account !== '公司') {
          this.unreimbursedCache.unshift(Object.assign({}, payload));
          this.saveUnreimbursedCache(this.unreimbursedCache);
        }
        this.selectedDate = date;

        const parts = date.split('-');
        this.currentYear = Number(parts[0]);
        this.currentMonth = Number(parts[1]);

        this.closeAddModal();
        this.render();
        const signPrompt = amount < 0 ? `-$${Math.abs(amount)} (負數/折讓)` : `$${amount}`;
        this.showToast(`✅ 已成功寫入試算表！${category} ${signPrompt}`);
      } else {
        const errMsg = (res && res.message) ? res.message : '雲端無回應';
        alert(`❌ 寫入 Google 試算表失敗：\n${errMsg}\n\n為保證帳目精確，本筆資料未建立。請檢查網路後再次點擊送出。`);
      }
    } catch (err) {
      alert(`❌ 連線至 Google 試算表失敗：\n${err.message}\n\n請檢查網路狀態後再試一次。`);
    } finally {
      this.pendingWriteCount = Math.max(0, (this.pendingWriteCount || 1) - 1);
      this.isSubmitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '送出記帳';
      }
    }
  }

  // 刪除紀錄 (精確刪除單一特定項目，絕不影響其他相同金額或分類的紀錄)
  async deleteEntry(itemOrId) {
    let itemToDelete = null;
    let targetId = '';
    if (typeof itemOrId === 'object' && itemOrId !== null) {
      itemToDelete = itemOrId;
      targetId = itemOrId.id;
    } else {
      targetId = itemOrId;
      itemToDelete = this.entries.find(e => e.id === targetId);
    }

    if (!itemToDelete && !targetId) return;

    if (itemToDelete) {
      const sig = this.getItemSignature(itemToDelete);
      if (this.expectedSignatureCounts && this.expectedSignatureCounts[sig]) {
        this.expectedSignatureCounts[sig].count = Math.max(0, this.expectedSignatureCounts[sig].count - 1);
      }
    }

    // 1. 只從本地陣列精確刪除這唯一一筆 (以 index 移除，絕不誤殺相同金額/分類的其他紀錄)
    const targetIdx = this.entries.findIndex(e => targetId ? e.id === targetId : e === itemToDelete);
    if (targetIdx !== -1) {
      this.entries.splice(targetIdx, 1);
    }
    this.saveLocalEntries();

    if (Array.isArray(this.unreimbursedCache) && itemToDelete) {
      this.saveUnreimbursedCache(this.unreimbursedCache.filter(e => {
        if (itemToDelete.uid && e.uid) return e.uid !== itemToDelete.uid;
        if (targetId && (e.id === targetId || ('row_' + e.rowId) === targetId)) return false;
        return e !== itemToDelete;
      }));
    }

    // 2. 登記 1 個墓碑快取
    if (itemToDelete) {
      this.markItemAsDeleted(itemToDelete);
    } else if (targetId) {
      this.markItemAsDeleted({ id: targetId });
    }

    // 3. 立即強制重新渲染畫面 (即時更新明細、統計加總與行事曆圓點)
    this.render();
    const catLabel = itemToDelete ? `${itemToDelete.category} $${itemToDelete.amount}` : '該筆紀錄';
    this.showToast(`🗑️ 已刪除 ${catLabel}`);

    this.pendingWriteCount = (this.pendingWriteCount || 0) + 1;
    this.writeGeneration = (this.writeGeneration || 0) + 1;

    try {
      // 4. 若該筆本地紀錄仍有背景新增請求在進行，等待其完成以取得 rowId
      if (itemToDelete && itemToDelete._pendingPromise) {
        try {
          const addRes = await itemToDelete._pendingPromise;
          if (addRes && addRes.rowId) {
            const rowIdStr = 'row_' + addRes.rowId;
            itemToDelete.rowId = rowIdStr;
            // 同步更新剛剛存入的墓碑快取
            const tb = this.deletedItems.find(d => d.id === itemToDelete.id);
            if (tb) {
              tb.rowId = rowIdStr;
              this.saveDeletedTombstones();
            }
          }
        } catch (err) {}
      }

      // 5. 後台非同步通知雲端刪除
      const payload = itemToDelete ? {
        uid: itemToDelete.uid || '',
        id: itemToDelete.rowId || itemToDelete.id,
        rowId: itemToDelete.rowId || itemToDelete.id,
        date: itemToDelete.date,
        category: itemToDelete.category,
        amount: itemToDelete.amount,
        account: itemToDelete.account,
        type: itemToDelete.type,
        note: itemToDelete.note
      } : { rowId: targetId };

      const res = await api.deleteEntry(payload);
      if (res && res.success) {
        console.log('雲端刪除成功:', res);
      } else {
        console.warn('雲端刪除提示:', res ? res.message : '無回應');
      }
    } catch (err) {
      console.warn('雲端刪除失敗:', err);
    } finally {
      this.pendingWriteCount = Math.max(0, (this.pendingWriteCount || 1) - 1);
    }
  }

  // 讀取 / 儲存未結清代墊快取（讓打開「🏛️ 帳戶」秒開）
  loadUnreimbursedCache() {
    try {
      const raw = localStorage.getItem('xiangkou_unreimbursed_cache');
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  saveUnreimbursedCache(list) {
    this.unreimbursedCache = list;
    try {
      localStorage.setItem('xiangkou_unreimbursed_cache', JSON.stringify(list));
    } catch (e) {}
  }

  async prefetchUnreimbursed() {
    if (this._fetchingUnreimbursed) return;
    try {
      await this.fetchUnreimbursedFresh();
    } catch (e) {}
  }

  async fetchUnreimbursedFresh() {
    if (this._fetchingUnreimbursed) return this._fetchingUnreimbursed;
    const task = (async () => {
      const res = await api.getUnreimbursedEntries();
      if (res && res.success && Array.isArray(res.entries)) {
        const now = Date.now();
        const activeTombstones = (this.deletedItems || []).filter(d => (now - (d.time || 0)) < 86400000);
        const consumed = new Set();
        const validServer = [];
        for (const item of res.entries) {
          const acc = (item.account || '現金').trim();
          const reimbursed = String(item.reimbursed || '').trim();
          if (!acc || acc === '現金' || acc === '公司' || reimbursed) continue;

          const mIdx = activeTombstones.findIndex((tb, idx) => {
            if (consumed.has(idx)) return false;
            return this.tombstoneIdMatch(tb, item);
          });
          if (mIdx !== -1) {
            consumed.add(mIdx);
          } else {
            validServer.push(item);
          }
        }
        this.saveUnreimbursedCache(validServer);
        return validServer;
      }
      return null;
    })();
    this._fetchingUnreimbursed = task;
    try {
      return await task;
    } finally {
      this._fetchingUnreimbursed = null;
    }
  }

  // 打開帳戶與代墊結算 Modal（先用本機快取秒開，再背景同步最新雲端資料）
  async openAccountsModal() {
    this.accountsModal.classList.add('active');

    if (Array.isArray(this.unreimbursedCache)) {
      this.renderAccountsList(this.unreimbursedCache, true);
    } else {
      this.unreimbursedListContent.innerHTML = '<p style="text-align:center; padding:20px; color:#8e8e93;">讀取最新未結算紀錄中…</p>';
    }

    try {
      const fresh = await this.fetchUnreimbursedFresh();
      if (!this.accountsModal.classList.contains('active')) return;

      if (fresh) {
        // 保留使用者在秒開畫面上已經勾選的項目
        const checkedKeys = new Set();
        this.unreimbursedListContent.querySelectorAll('.reimburse-checkbox:checked').forEach(b => {
          if (b.dataset.uid) checkedKeys.add('u:' + b.dataset.uid);
          if (b.dataset.rowid) checkedKeys.add('r:' + b.dataset.rowid);
        });

        this.renderAccountsList(fresh, false);

        if (checkedKeys.size > 0) {
          const touchedCards = new Set();
          this.unreimbursedListContent.querySelectorAll('.reimburse-checkbox').forEach(b => {
            if ((b.dataset.uid && checkedKeys.has('u:' + b.dataset.uid)) ||
                (b.dataset.rowid && checkedKeys.has('r:' + b.dataset.rowid))) {
              b.checked = true;
              touchedCards.add(Number(b.dataset.card));
            }
          });
          touchedCards.forEach(cIdx => this.updateReimburseSelection(cIdx));
        }
      } else if (!Array.isArray(this.unreimbursedCache)) {
        this.renderAccountsList(this.entries, false);
      } else {
        const badge = document.getElementById('accounts-sync-badge');
        if (badge) badge.remove();
      }
    } catch (err) {
      if (!Array.isArray(this.unreimbursedCache)) {
        this.renderAccountsList(this.entries, false);
      } else {
        const badge = document.getElementById('accounts-sync-badge');
        if (badge) badge.remove();
      }
    }
  }

  renderAccountsList(allEntries, isRefreshing = false) {
    // 計算各帳戶未還款代墊加總 (支出為代墊，收入為代收扣除)
    const totals = {};
    this.personFormulas = {};

    (allEntries || []).forEach(item => {
      const acc = (item.account || '現金').trim();
      const reimbursed = String(item.reimbursed || '').trim();
      if (!acc || acc === '現金' || acc === '公司' || reimbursed) return;

      const amt = Number(item.amount) || 0;
      if (!totals[acc]) {
        totals[acc] = { expense: 0, income: 0, net: 0, count: 0, items: [] };
      }
      totals[acc].count++;
      if (item.type === '收入') {
        totals[acc].income += amt;
      } else {
        totals[acc].expense += amt;
      }
      totals[acc].net = totals[acc].expense - totals[acc].income;
      totals[acc].items.push(item);
    });

    const syncBanner = isRefreshing
      ? '<div id="accounts-sync-badge" style="text-align:center; font-size:12px; color:#8e8e93; margin-bottom:10px;">☁️ 同步最新雲端資料中…</div>'
      : '';

    const names = Object.keys(totals);
    if (names.length === 0) {
      this.unreimbursedListContent.innerHTML = syncBanner + `
        <div class="empty-state">
          <div style="font-size:32px;">🎉</div>
          <p>目前沒有任何代墊未結算款項</p>
        </div>
      `;
      return;
    }

    this.reimburseCardNames = names;
    this.accountsItemMap = {};

    // 合夥人欠款總覽（依人彙總：拆成「已代墊/戶頭」與「未繳卡費」）
    const partnerTotals = {};
    names.forEach(accName => {
      const dashIdx = accName.indexOf('-');
      const owner = dashIdx !== -1 ? accName.slice(0, dashIdx).trim() : accName;
      const isCash = dashIdx === -1 || accName.includes('戶頭') || accName.includes('現金');
      if (!partnerTotals[owner]) {
        partnerTotals[owner] = { totalNet: 0, advancedNet: 0, cardNet: 0, count: 0, hasCash: false, hasCard: false };
      }
      const p = partnerTotals[owner];
      const t = totals[accName];
      p.totalNet += t.net;
      p.count += t.count;
      if (isCash) {
        p.advancedNet += t.net;
        p.hasCash = true;
      } else {
        p.cardNet += t.net;
        p.hasCard = true;
      }
    });

    const partnerList = Object.keys(partnerTotals).sort((a, b) => partnerTotals[b].totalNet - partnerTotals[a].totalNet);
    let overviewRowsHtml = '';
    partnerList.forEach(owner => {
      const p = partnerTotals[owner];
      let netClass = 'settled';
      let netLabel = '已打平';
      let netAmountStr = '$0';
      if (p.totalNet > 0) {
        netClass = 'pay-out';
        netLabel = '公司應還合計';
        netAmountStr = '$' + p.totalNet.toLocaleString();
      } else if (p.totalNet < 0) {
        netClass = 'pay-in';
        netLabel = '應繳回公司';
        netAmountStr = '$' + Math.abs(p.totalNet).toLocaleString();
      }

      const subParts = [];
      if (p.hasCash) {
        const sign = p.advancedNet < 0 ? '-' : '';
        subParts.push(`已代墊/戶頭 ${sign}$${Math.abs(p.advancedNet).toLocaleString()}`);
      }
      if (p.hasCard) {
        const sign = p.cardNet < 0 ? '-' : '';
        subParts.push(`未繳卡費 ${sign}$${Math.abs(p.cardNet).toLocaleString()}`);
      }
      const subText = subParts.join(' · ') + `（共 ${p.count} 筆）`;

      overviewRowsHtml += `
        <div class="partner-overview-row">
          <div class="partner-overview-left">
            <div class="partner-overview-name">👤 ${owner}</div>
            <div class="partner-overview-sub">${subText}</div>
          </div>
          <div class="partner-overview-net ${netClass}">
            <span class="partner-overview-label">${netLabel}</span>
            ${netAmountStr}
          </div>
        </div>
      `;
    });

    const overviewHtml = `
      <div class="partner-overview-card">
        <div class="partner-overview-title">
          <span>💼 欠款總覽</span>
          <span style="font-size:11px; color:#8e8e93; font-weight:500;">${partnerList.length} 位 · ${names.length} 個帳戶</span>
        </div>
        <div class="partner-overview-list">
          ${overviewRowsHtml}
        </div>
      </div>
    `;

    let html = syncBanner + overviewHtml + '<div style="display:flex; flex-direction:column; gap:14px;">';
    names.forEach((name, cardIdx) => {
      const t = totals[name];

      // 依日期先後排序
      t.items.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

      // 狀態與金額提示
      let statusHtml = '';
      if (t.net > 0) {
        statusHtml = `<div class="reimburse-status-net pay-out">公司應還款: $${t.net.toLocaleString()}</div>`;
      } else if (t.net < 0) {
        statusHtml = `<div class="reimburse-status-net pay-in">應繳回公司: $${Math.abs(t.net).toLocaleString()}</div>`;
      } else {
        statusHtml = `<div class="reimburse-status-net settled">已打平: $0</div>`;
      }

      const summaryHtml = `<div class="reimburse-summary-sub">代墊支出 $${t.expense.toLocaleString()} · 代收扣除 -$${t.income.toLocaleString()} (共 ${t.count} 筆)</div>`;

      // 組合對帳算式：相同分類合併加總 (例如：好市多7583 + 裝潢35000 + POS11856)
      const catTotals = {};
      const catOrder = [];

      t.items.forEach(item => {
        const cat = (item.category || item.section || (item.note || '').trim() || '款項').trim();
        const rawAmt = Number(item.amount) || 0;
        const isIncome = (item.type === '收入');
        const effectiveAmt = isIncome ? -rawAmt : rawAmt;

        if (catTotals[cat] === undefined) {
          catTotals[cat] = 0;
          catOrder.push(cat);
        }
        catTotals[cat] += effectiveAmt;
      });

      const formulaParts = [];
      catOrder.forEach(cat => {
        const netAmt = catTotals[cat];
        if (netAmt === 0) return;
        const sign = netAmt >= 0 ? '+' : '-';
        const absAmt = Math.abs(netAmt);
        formulaParts.push({
          sign: sign,
          label: cat,
          amt: absAmt
        });
      });

      let itemsHtml = '';
      t.items.forEach((item, itemIdx) => {
        let label = (item.note || '').trim();
        label = label.replace(/^巷口麵店\s*\|\s*/i, '').trim();
        if (!label) {
          label = (item.category || item.section || '款項').trim();
        }
        const rawAmt = Number(item.amount) || 0;
        const isIncome = (item.type === '收入');
        const effectiveAmt = isIncome ? -rawAmt : rawAmt;
        const absAmt = Math.abs(rawAmt);

        const amtFormatted = (effectiveAmt < 0 ? '-' : '+') + '$' + absAmt.toLocaleString();
        const amtClass = (effectiveAmt < 0) ? 'minus' : 'plus';
        const dateRaw = (item.date || '').slice(5);
        const dateDisplay = dateRaw ? dateRaw.replace('-', '/') : '';
        const whoBadge = (item.displayName || item.operator) ? `<span class="reimburse-who">✍️ ${item.displayName || item.operator}</span>` : '';

        const itemUid = String(item.uid || '').replace(/"/g, '&quot;');
        const itemRowId = String(item.rowId || item.id || '').replace(/"/g, '&quot;');
        const itemKey = `c${cardIdx}_${itemIdx}`;
        this.accountsItemMap[itemKey] = item;

        itemsHtml += `
          <label class="reimburse-item-row reimburse-selectable">
            <div class="reimburse-item-left">
              <input type="checkbox" class="reimburse-checkbox" data-card="${cardIdx}" data-uid="${itemUid}" data-rowid="${itemRowId}" data-amt="${effectiveAmt}" onchange="app.updateReimburseSelection(${cardIdx})">
              <span class="reimburse-date">${dateDisplay}</span>
              <span class="reimburse-title">${label}</span>
              <span class="reimburse-badge">${item.category || item.section || ''}</span>
              ${whoBadge}
            </div>
            <div class="reimburse-item-right">
              <div class="reimburse-amount ${amtClass}">${amtFormatted}</div>
              <button type="button" class="reimburse-edit-btn" title="修改紀錄" onclick="event.preventDefault(); event.stopPropagation(); app.editAccountItem('${itemKey}')">✏️</button>
            </div>
          </label>
        `;
      });

      let formulaStr = '';
      if (formulaParts.length === 0) {
        formulaStr = '0 = 0';
      } else {
        formulaParts.forEach((part, idx) => {
          if (idx === 0) {
            formulaStr += (part.sign === '-' ? `-${part.label}${part.amt}` : `${part.label}${part.amt}`);
          } else {
            formulaStr += (part.sign === '-' ? ` - ${part.label}${part.amt}` : ` + ${part.label}${part.amt}`);
          }
        });
        formulaStr += ` = ${t.net}`;
      }

      // 儲存算式至物件供複製使用
      this.personFormulas[name] = `${name}：\n${formulaStr}\n總計：$${t.net.toLocaleString()}`;

      html += `
        <div class="reimburse-card" data-card-idx="${cardIdx}">
          <div class="reimburse-card-header">
            <div>
              <div class="reimburse-person-name">👤 ${name}</div>
              ${statusHtml}
              ${summaryHtml}
            </div>
          </div>

          <!-- 對帳算式方塊 -->
          <div class="reimburse-formula-container">
            <div class="reimburse-formula-header">
              <span class="reimburse-formula-title">📐 對帳算式</span>
              <button class="copy-formula-btn" onclick="app.copyFormulaByCard(${cardIdx})">📋 複製算式</button>
            </div>
            <div class="reimburse-formula-content">${formulaStr}</div>
          </div>

          <!-- 逐筆明細清單 (可勾選結清) -->
          <div class="reimburse-items-header">
            <span>各筆明細 (${t.items.length} 筆 · 點選可勾選)</span>
            <button type="button" class="reimburse-select-all-btn" id="reimburse-select-all-${cardIdx}" onclick="app.toggleSelectAllReimburse(${cardIdx})">全選</button>
          </div>
          <div class="reimburse-items-list">
            ${itemsHtml}
          </div>

          <div class="reimburse-selected-actions" id="reimburse-selected-actions-${cardIdx}" style="display:none;">
            <button type="button" class="transfer-advance-btn" id="transfer-advance-btn-${cardIdx}" onclick="app.openTransferAdvanceModal(${cardIdx})">
              💳 代墊
            </button>
            <button type="button" class="settle-selected-btn" id="settle-selected-btn-${cardIdx}" onclick="app.settleSelectedItems(${cardIdx})">
              ✅ 結清已勾選
            </button>
          </div>
        </div>
      `;
    });
    html += '</div>';
    this.unreimbursedListContent.innerHTML = html;
  }

  // 透過卡片索引安全呼叫 (支援含 / 與 - 的帳戶名稱)
  editAccountItem(itemKey) {
    const item = this.accountsItemMap && this.accountsItemMap[itemKey];
    if (item) this.openEditModal(item);
  }

  copyFormulaByCard(cardIdx) {
    const name = this.reimburseCardNames && this.reimburseCardNames[cardIdx];
    if (name) this.copyFormula(name);
  }

  partialReimburseByCard(cardIdx) {
    const name = this.reimburseCardNames && this.reimburseCardNames[cardIdx];
    if (name) this.partialReimburse(name);
  }

  markPersonReimbursedByCard(cardIdx) {
    const name = this.reimburseCardNames && this.reimburseCardNames[cardIdx];
    if (name) this.markPersonReimbursed(name);
  }

  // 更新單張卡片的勾選統計與「結清已勾選」按鈕
  updateReimburseSelection(cardIdx) {
    const boxes = Array.from(this.unreimbursedListContent.querySelectorAll(`.reimburse-checkbox[data-card="${cardIdx}"]`));
    const checked = boxes.filter(b => b.checked);
    boxes.forEach(b => {
      const row = b.closest('.reimburse-item-row');
      if (row) row.classList.toggle('checked', b.checked);
    });

    const selectAllBtn = document.getElementById(`reimburse-select-all-${cardIdx}`);
    if (selectAllBtn) {
      selectAllBtn.textContent = (checked.length === boxes.length && boxes.length > 0) ? '取消全選' : '全選';
    }

    const actionsWrap = document.getElementById(`reimburse-selected-actions-${cardIdx}`);
    const settleBtn = document.getElementById(`settle-selected-btn-${cardIdx}`);
    const transferBtn = document.getElementById(`transfer-advance-btn-${cardIdx}`);
    if (!actionsWrap || !settleBtn) return;

    if (checked.length === 0) {
      actionsWrap.style.display = 'none';
      return;
    }

    const sum = checked.reduce((acc, b) => acc + (Number(b.dataset.amt) || 0), 0);
    const sumLabel = (sum < 0 ? '-' : '') + '$' + Math.abs(sum).toLocaleString();
    actionsWrap.style.display = 'flex';
    settleBtn.textContent = `✅ 結清已勾選 (${checked.length} 筆 · ${sumLabel})`;
    if (transferBtn) {
      if (sum > 0) {
        transferBtn.style.display = 'block';
        transferBtn.textContent = `💳 代墊 (${checked.length} 筆 · ${sumLabel})`;
      } else {
        transferBtn.style.display = 'none';
      }
    }
  }

  // 全選 / 取消全選單張卡片
  toggleSelectAllReimburse(cardIdx) {
    const boxes = Array.from(this.unreimbursedListContent.querySelectorAll(`.reimburse-checkbox[data-card="${cardIdx}"]`));
    const allChecked = boxes.length > 0 && boxes.every(b => b.checked);
    boxes.forEach(b => { b.checked = !allChecked; });
    this.updateReimburseSelection(cardIdx);
  }

  // 結清已勾選的項目
  async settleSelectedItems(cardIdx) {
    const name = (this.reimburseCardNames && this.reimburseCardNames[cardIdx]) || '';
    const checked = Array.from(this.unreimbursedListContent.querySelectorAll(`.reimburse-checkbox[data-card="${cardIdx}"]:checked`));
    if (checked.length === 0) return;

    const sum = checked.reduce((acc, b) => acc + (Number(b.dataset.amt) || 0), 0);
    const sumLabel = (sum < 0 ? '-' : '') + '$' + Math.abs(sum).toLocaleString();
    if (!confirm(`確定要將「${name}」勾選的 ${checked.length} 筆（合計 ${sumLabel}）標記為已結清嗎？\n\n未勾選的項目會繼續保留在清單中。`)) {
      return;
    }

    const items = checked.map(b => ({
      uid: b.dataset.uid || '',
      rowId: b.dataset.rowid || ''
    }));

    const settleBtn = document.getElementById(`settle-selected-btn-${cardIdx}`);
    if (settleBtn) {
      settleBtn.disabled = true;
      settleBtn.textContent = '⏳ 正在寫入結清狀態…';
    }

    const res = await api.markItemsReimbursed(items);
    if (res && res.success) {
      const uidSet = new Set(items.map(i => i.uid).filter(Boolean));
      const rowSet = new Set(items.map(i => String(i.rowId)).filter(Boolean));
      this.entries.forEach(e => {
        if ((e.uid && uidSet.has(e.uid)) || rowSet.has(String(e.rowId)) || rowSet.has(String(e.id))) {
          e.reimbursed = '已結清';
        }
      });
      this.saveLocalEntries();
      if (Array.isArray(this.unreimbursedCache)) {
        this.saveUnreimbursedCache(this.unreimbursedCache.filter(e =>
          !((e.uid && uidSet.has(e.uid)) || rowSet.has(String(e.rowId)) || rowSet.has(String(e.id)))
        ));
      }
      this.showToast(res.message || `✅ 已結清 ${checked.length} 筆項目`);
      await this.openAccountsModal();
    } else {
      alert('結清失敗：' + ((res && res.message) || '連線失敗，請確認已部署最新版後端程式'));
      if (settleBtn) {
        settleBtn.disabled = false;
        this.updateReimburseSelection(cardIdx);
      }
    }
  }

  // 打開「轉為合夥人先墊」視窗（把勾選的刷卡明細結清，轉成某位合夥人的代墊欠款）
  openTransferAdvanceModal(cardIdx) {
    const sourceName = (this.reimburseCardNames && this.reimburseCardNames[cardIdx]) || '';
    const checked = Array.from(this.unreimbursedListContent.querySelectorAll(`.reimburse-checkbox[data-card="${cardIdx}"]:checked`));
    if (checked.length === 0) return;

    const sum = checked.reduce((acc, b) => acc + (Number(b.dataset.amt) || 0), 0);
    if (sum <= 0) {
      alert('勾選項目合計需大於 $0 才能代墊。');
      return;
    }

    const items = checked.map(b => ({
      uid: b.dataset.uid || '',
      rowId: b.dataset.rowid || ''
    }));

    this.pendingTransferData = {
      cardIdx,
      sourceName,
      items,
      count: checked.length,
      sum
    };

    if (this.transferAdvanceSummary) {
      this.transferAdvanceSummary.innerHTML =
        `將把「<b>${sourceName}</b>」勾選的 <b>${checked.length} 筆</b>（合計 <b>$${sum.toLocaleString()}</b>）標記已結清，` +
        `並自動在下方選擇的帳戶記一筆「代繳卡費 $${sum.toLocaleString()}」顯示公司欠款。<br>` +
        `<span style="color:#8e8e93; font-size:12px;">※ 歸類於「其他」，完全不影響損益表，也不會重複計算欠款。</span>`;
    }

    // 智慧預設代墊人：卡名開頭是小花預設小花，否則預設羅
    if (this.transferTargetAccount) {
      const defaultTarget = sourceName.startsWith('小花') ? '小花-戶頭/現金' : '羅-戶頭/現金';
      this.transferTargetAccount.value = defaultTarget;
    }
    if (this.transferCustomAccount) {
      this.transferCustomAccount.value = '';
      this.transferCustomAccount.style.display = 'none';
    }
    if (this.transferNote) {
      this.transferNote.value = `先繳 ${sourceName} 卡費 (${checked.length}筆)`;
    }
    if (this.confirmTransferAdvanceBtn) {
      this.confirmTransferAdvanceBtn.disabled = false;
      this.confirmTransferAdvanceBtn.textContent = '💳 確認代墊';
    }

    if (this.transferAdvanceModal) {
      this.transferAdvanceModal.classList.add('active');
    }
  }

  closeTransferAdvanceModal() {
    if (this.transferAdvanceModal) {
      this.transferAdvanceModal.classList.remove('active');
    }
    this.pendingTransferData = null;
  }

  async confirmTransferAdvance() {
    const data = this.pendingTransferData;
    if (!data) return;

    let targetAccount = this.transferTargetAccount ? this.transferTargetAccount.value : '羅-戶頭/現金';
    if (targetAccount === '__other__') {
      targetAccount = this.transferCustomAccount ? this.transferCustomAccount.value.trim() : '';
      if (!targetAccount) {
        alert('請輸入代墊人名字！');
        if (this.transferCustomAccount) this.transferCustomAccount.focus();
        return;
      }
    }

    if (targetAccount === data.sourceName) {
      alert(`代墊帳戶與原帳戶都是「${targetAccount}」，請選擇其他帳戶或改用「結清已勾選」。`);
      return;
    }

    const note = (this.transferNote ? this.transferNote.value.trim() : '') || `先繳 ${data.sourceName} 卡費 (${data.count}筆)`;

    if (this.confirmTransferAdvanceBtn) {
      this.confirmTransferAdvanceBtn.disabled = true;
      this.confirmTransferAdvanceBtn.textContent = '⏳ 正在結清並轉帳…';
    }

    try {
      // 1) 先將原卡勾選的明細標記已結清，確保不重複計債
      const settleRes = await api.markItemsReimbursed(data.items);
      if (!settleRes || !settleRes.success) {
        alert('結清原卡費明細失敗：' + ((settleRes && settleRes.message) || '連線失敗，請確認已部署最新版後端程式'));
        if (this.confirmTransferAdvanceBtn) {
          this.confirmTransferAdvanceBtn.disabled = false;
          this.confirmTransferAdvanceBtn.textContent = '💳 確認代墊';
        }
        return;
      }

      // 同步更新本地快取的結清狀態
      const uidSet = new Set(data.items.map(i => i.uid).filter(Boolean));
      const rowSet = new Set(data.items.map(i => String(i.rowId)).filter(Boolean));
      this.entries.forEach(e => {
        if ((e.uid && uidSet.has(e.uid)) || rowSet.has(String(e.rowId)) || rowSet.has(String(e.id))) {
          e.reimbursed = '已結清';
        }
      });
      this.saveLocalEntries();
      if (Array.isArray(this.unreimbursedCache)) {
        this.saveUnreimbursedCache(this.unreimbursedCache.filter(e =>
          !((e.uid && uidSet.has(e.uid)) || rowSet.has(String(e.rowId)) || rowSet.has(String(e.id)))
        ));
      }

      // 2) 在指定代墊人名下新增一筆「代繳卡費」（section: 其他，不影響損益表）
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const payload = {
        isCustom: true,
        customType: '支出',
        customCategory: '代繳卡費',
        section: '其他',
        account: targetAccount,
        amount: data.sum,
        date: todayStr,
        note: note,
        userId: 'web_' + encodeURIComponent(this.operatorName),
        displayName: this.operatorName
      };

      const addRes = await api.addEntry(payload);
      if (!addRes || !addRes.success) {
        alert(
          `⚠️ 原卡費的 ${data.count} 筆明細已結清，但寫入「${targetAccount}」代墊紀錄失敗：` +
          ((addRes && addRes.message) || '連線逾時') +
          `\n請手動確認記帳本後補記一筆「代繳卡費 $${data.sum.toLocaleString()}」。`
        );
        this.closeTransferAdvanceModal();
        await this.openAccountsModal();
        return;
      }

      if (Array.isArray(this.unreimbursedCache)) {
        this.unreimbursedCache.unshift({
          id: addRes.rowId ? ('row_' + addRes.rowId) : ('local_' + Date.now()),
          rowId: addRes.rowId || '',
          uid: addRes.uid || '',
          date: todayStr,
          userId: payload.userId,
          displayName: payload.displayName,
          type: '支出',
          section: '其他',
          category: '代繳卡費',
          account: targetAccount,
          amount: data.sum,
          note: note,
          reimbursed: ''
        });
        this.saveUnreimbursedCache(this.unreimbursedCache);
      }

      this.closeTransferAdvanceModal();
      this.showToast(`💳 已將 $${data.sum.toLocaleString()} 轉入「${targetAccount}」代墊！`);
      await this.openAccountsModal();
      if (typeof this.syncFromBackend === 'function') {
        this.syncFromBackend(this.currentYear, this.currentMonth, false);
      }
    } catch (err) {
      alert('處理失敗：' + err.message);
      if (this.confirmTransferAdvanceBtn) {
        this.confirmTransferAdvanceBtn.disabled = false;
        this.confirmTransferAdvanceBtn.textContent = '💳 確認代墊';
      }
    }
  }

  // 複製對帳算式到剪貼簿
  copyFormula(personName) {
    const text = this.personFormulas && this.personFormulas[personName];
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        this.showToast(`📋 已複製 ${personName} 的對帳算式！`);
      }).catch(() => {
        this.fallbackCopy(text, personName);
      });
    } else {
      this.fallbackCopy(text, personName);
    }
  }

  fallbackCopy(text, personName) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      this.showToast(`📋 已複製 ${personName} 的對帳算式！`);
    } catch (e) {
      prompt('請手動選取複製算式：', text);
    }
    document.body.removeChild(ta);
  }

  async partialReimburse(personName) {
    const input = prompt(`請輸入要先還給「${personName}」的金額（不管分類直接扣抵總欠款）：`, '25000');
    if (!input) return;
    const amt = parseFloat(input.replace(/[^\d.]/g, ''));
    if (!amt || isNaN(amt) || amt <= 0) {
      alert('請輸入有效的金額');
      return;
    }

    const note = prompt(`請輸入備註（選填）：`, '公司先還款') || '公司先還款';

    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const todayStr = `${yyyy}-${mm}-${dd}`;

    const payload = {
      isCustom: true,
      customType: '收入',
      customCategory: '公司還款',
      section: '其他',
      account: personName,
      amount: amt,
      date: todayStr,
      note: note
    };

    this.showToast(`⏳ 正在記錄還款 $${amt.toLocaleString()} 給 ${personName}...`);

    try {
      const res = await api.addEntry(payload);
      if (res && res.success) {
        this.showToast(`✅ 已成功記錄先還款 $${amt.toLocaleString()} 給 ${personName}！`);
        await this.openAccountsModal();
        if (typeof this.syncFromBackend === 'function') {
          this.syncFromBackend(this.currentYear, this.currentMonth, false);
        }
      } else {
        alert('還款記錄失敗：' + ((res && res.message) || '未知錯誤'));
      }
    } catch (err) {
      alert('連線或伺服器錯誤：' + err.message);
    }
  }

  closeAccountsModal() {
    this.accountsModal.classList.remove('active');
  }

  markPersonReimbursed(personName) {
    if (confirm(`確定已將「${personName}」的所有代墊與代收款項結清銷帳嗎？`)) {
      this.entries.forEach(e => {
        if (e.account === personName) {
          e.reimbursed = '已結清';
        }
      });
      this.saveLocalEntries();
      this.render();
      this.openAccountsModal();
      this.showToast(`✅ 已將 ${personName} 的款項標記結清`);
      api.markReimbursed(personName);
    }
  }

  // 設定 Modal
  openSettingsModal() {
    this.settingGasUrl.value = api.getApiUrl();
    this.settingsModal.classList.add('active');
  }

  closeSettingsModal() {
    this.settingsModal.classList.remove('active');
  }

  // 損益與營運分析 Modal
  openPnlModal() {
    this.pnlModal.classList.add('active');
    this.pnlModalTitle.textContent = `📈 ${this.currentYear}年${this.currentMonth}月 損益與營運分析`;
    this.renderPnlModal();
  }

  closePnlModal() {
    this.pnlModal.classList.remove('active');
  }

  // ==================== 搜尋記帳功能 ====================
  async openSearchModal() {
    if (!this.searchModal) return;
    this.searchModal.classList.add('active');
    this.searchLimit = 80;
    this.renderSearchResults();
    setTimeout(() => this.searchInput && this.searchInput.focus(), 120);

    // 每次打開都背景拉取全部歷史帳目，確保跨月份與最新資料都搜得到
    if (!this.searchLoadingAll) {
      this.searchLoadingAll = true;
      this.renderSearchResults();
      try {
        const res = await api.getEntries();
        if (res && res.success && Array.isArray(res.entries)) {
          const now = Date.now();
          const activeTombstones = (this.deletedItems || []).filter(d => (now - (d.time || 0)) < 86400000);
          const consumed = new Set();
          const valid = [];
          for (const item of res.entries) {
            const mIdx = activeTombstones.findIndex((tb, idx) => !consumed.has(idx) && this.tombstoneIdMatch(tb, item));
            if (mIdx !== -1) consumed.add(mIdx);
            else valid.push(item);
          }
          this.searchAllEntries = valid;
        }
      } catch (err) {
        console.warn('載入全部搜尋資料失敗:', err);
      } finally {
        this.searchLoadingAll = false;
        if (this.searchModal.classList.contains('active')) {
          this.renderSearchResults();
        }
      }
    }
  }

  closeSearchModal() {
    if (this.searchModal) this.searchModal.classList.remove('active');
  }

  renderSearchResults() {
    if (!this.searchResults || !this.searchSummary) return;

    const query = (this.searchInput ? this.searchInput.value : '').trim().toLowerCase();
    const tokens = query ? query.split(/\s+/).filter(Boolean) : [];
    const monthPrefix = `${this.currentYear}-${String(this.currentMonth).padStart(2, '0')}`;

    const source = (this.searchScope === 'all' && Array.isArray(this.searchAllEntries))
      ? this.searchAllEntries
      : this.entries;

    const filtered = source.filter(item => {
      if (this.searchScope === 'month' && !(item.date && item.date.startsWith(monthPrefix))) {
        return false;
      }
      if (this.searchType !== 'all' && (item.type || '支出') !== this.searchType) {
        return false;
      }
      if (tokens.length === 0) return true;

      const haystack = [
        item.date || '',
        item.category || '',
        item.section || '',
        item.note || '',
        item.account || '',
        item.displayName || '',
        String(item.amount ?? '')
      ].join(' ').toLowerCase();

      return tokens.every(tok => haystack.includes(tok));
    });

    // 依日期由新到舊排序
    filtered.sort((a, b) => {
      const dCmp = (b.date || '').localeCompare(a.date || '');
      if (dCmp !== 0) return dCmp;
      return (Number(b.rowId) || 0) - (Number(a.rowId) || 0);
    });

    // 統計總金額
    let totalExp = 0;
    let totalInc = 0;
    filtered.forEach(it => {
      const amt = Number(it.amount) || 0;
      if (it.type === '收入') totalInc += amt;
      else totalExp += amt;
    });

    const loadingBadge = this.searchLoadingAll ? ' · ☁️ 載入全部歷史中…' : '';
    const scopeText = this.searchScope === 'month' ? `${this.currentYear}/${this.currentMonth}月` : '全部月份';
    const parts = [`${scopeText} 共 ${filtered.length} 筆`];
    if (totalExp !== 0) parts.push(`支出 $${totalExp.toLocaleString()}`);
    if (totalInc !== 0) parts.push(`收入 $${totalInc.toLocaleString()}`);
    this.searchSummary.textContent = parts.join(' · ') + loadingBadge;

    this.searchResults.innerHTML = '';

    if (filtered.length === 0) {
      this.searchResults.innerHTML = `
        <div class="empty-state" style="padding:36px 12px;">
          <div style="font-size:30px; margin-bottom:8px;">🔍</div>
          <p>${query ? `找不到符合「${this.searchInput.value.trim()}」的紀錄` : '目前沒有符合條件的紀錄'}</p>
        </div>
      `;
      return;
    }

    const slice = filtered.slice(0, this.searchLimit);
    const frag = document.createDocumentFragment();

    slice.forEach(item => {
      const row = document.createElement('div');
      row.className = 'search-result-row';

      const icon = getCategoryIcon(item.category);
      const isIncome = item.type === '收入';
      const rawAmt = Number(item.amount) || 0;
      const isNegative = rawAmt < 0;
      const amtText = isIncome
        ? (rawAmt >= 0 ? `+$${rawAmt.toLocaleString()}` : `-$${Math.abs(rawAmt).toLocaleString()}`)
        : (isNegative ? `-$${Math.abs(rawAmt).toLocaleString()}` : `$${rawAmt.toLocaleString()}`);
      const amtClass = isIncome ? 'income' : (isNegative ? 'refund' : 'expense');

      const noteText = (item.note || '').trim();
      const accText = item.account || '公司';
      const metaText = [item.date || '', accText, noteText].filter(Boolean).join(' · ');

      row.innerHTML = `
        <div class="search-row-left">
          <div class="item-icon-badge" style="width:36px; height:36px; font-size:17px;">${icon}</div>
          <div class="search-row-info">
            <div class="search-row-title">${item.category || '未分類'}</div>
            <div class="search-row-meta">${metaText}</div>
          </div>
        </div>
        <div class="search-row-right">
          <div class="item-amount ${amtClass}" style="font-size:15px;">${amtText}</div>
          <button type="button" class="search-jump-btn" title="跳到該日">📅</button>
        </div>
      `;

      // 點 📅 跳到該日期
      row.querySelector('.search-jump-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        if (item.date) {
          const [y, m] = item.date.split('-').map(Number);
          this.currentYear = y;
          this.currentMonth = m;
          this.selectedDate = item.date;
          this.closeSearchModal();
          this.render();
          this.syncFromBackend(y, m, false);
          this.showToast(`📅 已跳轉至 ${item.date}`);
        }
      });

      // 點整筆直接開啟修改
      row.addEventListener('click', () => {
        this.closeSearchModal();
        // 若該筆不在目前本地陣列，先補進來以便修改同步
        const existing = this.entries.find(e => (item.uid && e.uid === item.uid) || e.id === item.id);
        const target = existing || item;
        if (!existing) this.entries.unshift(target);
        this.openEditModal(target);
      });

      frag.appendChild(row);
    });

    this.searchResults.appendChild(frag);

    if (filtered.length > this.searchLimit) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'search-more-btn';
      moreBtn.textContent = `載入更多（尚有 ${filtered.length - this.searchLimit} 筆）`;
      moreBtn.addEventListener('click', () => {
        this.searchLimit += 100;
        this.renderSearchResults();
      });
      this.searchResults.appendChild(moreBtn);
    }
  }

  async syncCurrentMonthPnL() {
    const y = this.currentYear;
    const m = this.currentMonth;
    if (!confirm(`確定要將【${y}年${m}月】的記帳加總同步寫入「損益表」Google Sheet 嗎？`)) {
      return;
    }
    this.showToast(`📈 正在同步 ${y}年${m}月 損益表…`);
    const res = await api.syncPnL(y, m);
    if (res && res.success) {
      alert(`📈 ${y}年${m}月 損益表同步成功！\n\n` + (res.message || ''));
    } else {
      alert('同步提示: ' + (res.message || '連線逾時'));
    }
  }

  renderPnlModal() {
    const monthPrefix = `${this.currentYear}-${String(this.currentMonth).padStart(2, '0')}`;
    const monthEntries = this.entries.filter(e => e.date && e.date.startsWith(monthPrefix));

    // 各大項計算
    let totalRevenue = 0;
    let revCash = 0;
    let revUber = 0;
    let revLinePay = 0;
    let revOther = 0;

    let foodCost = 0;
    const foodItems = {};

    let opExpense = 0;
    let houseIncome = 0;
    let mortgageExpense = 0;
    let lifeExpense = 0;

    monthEntries.forEach(item => {
      const amt = Number(item.amount) || 0;
      const isIncome = (item.type === '收入');
      const cat = (item.category || '').trim();
      const sec = (item.section || '').trim();

      // 內部代墊還款 / 代繳卡費移轉不計入損益營收或費用 (與損益表同步口徑完全一致)
      if (this.isInternalTransfer(item)) return;

      if (isIncome) {
        if (sec.includes('房屋') || cat.includes('租金')) {
          houseIncome += amt;
        } else {
          totalRevenue += amt;
          if (cat.includes('現金') || cat.includes('收入')) revCash += amt;
          else if (cat.includes('吳') || cat.includes('Uber')) revUber += amt;
          else if (cat.includes('Line') || cat.includes('LINE')) revLinePay += amt;
          else revOther += amt;
        }
      } else {
        // 支出
        if (sec === '銷售成本') {
          foodCost += amt;
          foodItems[cat] = (foodItems[cat] || 0) + amt;
        } else if (sec === '營業支出') {
          opExpense += amt;
        } else if (sec === '房屋' || cat.includes('房貸') || cat.includes('116') || cat.includes('118') || cat.includes('潭子')) {
          mortgageExpense += amt;
        } else {
          // 生活支出與其他
          lifeExpense += amt;
        }
      }
    });

    // 核心指標
    const grossProfit = totalRevenue - foodCost;
    const foodCostRate = totalRevenue > 0 ? ((foodCost / totalRevenue) * 100).toFixed(1) : '0.0';
    const grossMarginRate = totalRevenue > 0 ? ((grossProfit / totalRevenue) * 100).toFixed(1) : '0.0';
    const operatingProfit = grossProfit - opExpense; // 麵店本業營業淨利
    const opProfitRate = totalRevenue > 0 ? ((operatingProfit / totalRevenue) * 100).toFixed(1) : '0.0';

    // 家庭與個人實質淨現金流
    const netCashFlow = operatingProfit + houseIncome - mortgageExpense - lifeExpense;

    // 食材成本率燈號評級 (餐飲標準: 30%~38% 最佳)
    let foodCostBadge = 'good';
    let foodCostText = '良好 (正常)';
    if (Number(foodCostRate) > 42) {
      foodCostBadge = 'warning';
      foodCostText = '偏高 (需注意食材成本)';
    } else if (Number(foodCostRate) === 0) {
      foodCostText = '無數據';
    }

    // 前 5 大食材進貨排行
    const topFoods = Object.entries(foodItems)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    let topFoodsHtml = '';
    if (topFoods.length > 0) {
      topFoodsHtml = topFoods.map(([name, val], idx) => `
        <div class="pnl-item-row">
          <span>${idx + 1}. ${name}</span>
          <span style="font-weight:600;">$${val.toLocaleString()}</span>
        </div>
      `).join('');
    } else {
      topFoodsHtml = '<div style="color:#8e8e93; font-size:12px; padding:4px 0;">本月尚無食材成本記錄</div>';
    }

    this.pnlModalContent.innerHTML = `
      <!-- 四大核心 KPI 儀表板 -->
      <div class="pnl-kpi-grid">
        <div class="pnl-kpi-card">
          <div class="pnl-kpi-label">
            <span>💰 本月總營收</span>
          </div>
          <div class="pnl-kpi-val" style="color:#34c759;">$${totalRevenue.toLocaleString()}</div>
          <div class="pnl-kpi-sub green">營業額加總</div>
        </div>

        <div class="pnl-kpi-card">
          <div class="pnl-kpi-label">
            <span>🥩 食材成本率</span>
            <span class="pnl-badge-health ${foodCostBadge}">${foodCostRate}%</span>
          </div>
          <div class="pnl-kpi-val" style="color:#ff9500;">$${foodCost.toLocaleString()}</div>
          <div class="pnl-kpi-sub orange">${foodCostText}</div>
        </div>

        <div class="pnl-kpi-card">
          <div class="pnl-kpi-label">
            <span>📈 營業毛利率</span>
            <span class="pnl-badge-health good">${grossMarginRate}%</span>
          </div>
          <div class="pnl-kpi-val" style="color:#0a84ff;">$${grossProfit.toLocaleString()}</div>
          <div class="pnl-kpi-sub blue">毛利 (營收 - 食材)</div>
        </div>

        <div class="pnl-kpi-card">
          <div class="pnl-kpi-label">
            <span>🏬 麵店營業淨利</span>
            <span class="pnl-badge-health good">${opProfitRate}%</span>
          </div>
          <div class="pnl-kpi-val" style="color:${operatingProfit >= 0 ? '#34c759' : '#ff3b30'};">
            $${operatingProfit.toLocaleString()}
          </div>
          <div class="pnl-kpi-sub ${operatingProfit >= 0 ? 'green' : 'orange'}">本業純利潤</div>
        </div>
      </div>

      <!-- 第一層：麵店本業營業損益 -->
      <div class="pnl-section-card">
        <div class="pnl-section-title">
          <span>🍜【第一層：麵店本業營業損益】</span>
          <span style="font-size:12px; color:#8e8e93;">看店面實質賺多少</span>
        </div>
        <div class="pnl-item-row">
          <span>＋ 營業收入 (店內/外送)</span>
          <span style="color:#34c759; font-weight:600;">+$${totalRevenue.toLocaleString()}</span>
        </div>
        <div class="pnl-item-row">
          <span>－ 銷售成本 (食材進貨)</span>
          <span style="color:#ff9500; font-weight:600;">-$${foodCost.toLocaleString()}</span>
        </div>
        <div class="pnl-item-row" style="background:rgba(255,255,255,0.02); padding:6px 8px; border-radius:6px;">
          <span>＝ 營業毛利</span>
          <span style="font-weight:700; color:#fff;">$${grossProfit.toLocaleString()}</span>
        </div>
        <div class="pnl-item-row">
          <span>－ 營業費用 (瓦斯/房租/水電/雜支)</span>
          <span style="color:#ff9500; font-weight:600;">-$${opExpense.toLocaleString()}</span>
        </div>
        <div class="pnl-item-row bold">
          <span>👉 麵店本月營業淨利</span>
          <span style="color:${operatingProfit >= 0 ? '#34c759' : '#ff3b30'}; font-size:16px;">
            $${operatingProfit.toLocaleString()}
          </span>
        </div>
      </div>

      <!-- 第二層：公私帳分流 (家庭收支與房貸) -->
      <div class="pnl-section-card">
        <div class="pnl-section-title">
          <span>🏠【第二層：家庭收支與總現金流】</span>
          <span style="font-size:12px; color:#8e8e93;">公私帳分流結算</span>
        </div>
        <div class="pnl-item-row">
          <span>＋ 麵店本業淨利</span>
          <span style="font-weight:600;">$${operatingProfit.toLocaleString()}</span>
        </div>
        <div class="pnl-item-row">
          <span>＋ 房屋租金收入</span>
          <span style="color:#34c759; font-weight:600;">+$${houseIncome.toLocaleString()}</span>
        </div>
        <div class="pnl-item-row">
          <span>－ 房貸支出 (116/118/潭子)</span>
          <span style="color:#ff9500; font-weight:600;">-$${mortgageExpense.toLocaleString()}</span>
        </div>
        <div class="pnl-item-row">
          <span>－ 個人家庭生活支出 (飲食/貓/車/旅)</span>
          <span style="color:#ff9500; font-weight:600;">-$${lifeExpense.toLocaleString()}</span>
        </div>
        <div class="pnl-item-row bold">
          <span>💰 全家實質淨存現金流</span>
          <span style="color:${netCashFlow >= 0 ? '#30d158' : '#ff9500'}; font-size:16px;">
            $${netCashFlow.toLocaleString()}
          </span>
        </div>
      </div>

      <!-- 食材成本前 5 大進貨項目 -->
      <div class="pnl-section-card">
        <div class="pnl-section-title">
          <span>🥩 本月食材成本排行 (Top 5)</span>
          <span style="font-size:12px; color:#8e8e93;">佔比最多</span>
        </div>
        ${topFoodsHtml}
      </div>

      <!-- 同步按鈕 -->
      <div style="margin-top:16px; margin-bottom:8px;">
        <button type="button" class="submit-btn" style="background:#0a84ff; font-weight:600;" onclick="app.syncCurrentMonthPnL()">
          📈 將本月數字同步寫入「損益表」Google Sheet
        </button>
      </div>
    `;
  }

  // 從 Google Sheet 後端同步指定月份的資料 (智慧合併，不覆蓋剛新增與已刪除的紀錄)
  async syncFromBackend(year = this.currentYear, month = this.currentMonth, showToast = true) {
    if (!showToast && this.pendingWriteCount > 0) {
      return;
    }
    const genBefore = this.writeGeneration;
    this.lastSyncTime = Date.now();

    const res = await api.getEntries(year, month);
    if (!showToast && (this.pendingWriteCount > 0 || this.writeGeneration !== genBefore)) {
      // 拉取期間有新的寫入或刪除發生，捨棄此次過時結果避免競態重複顯示
      return;
    }

    if (res && res.success && Array.isArray(res.entries)) {
      const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;
      console.log(`從 Google Sheet 同步 ${year}年${month}月 資料:`, res.entries.length, '筆');
      
      // 1. 智慧配對墓碑過濾已刪除紀錄 (每個墓碑最多扣抵 1 筆紀錄，絕不誤刪同日同金額的其他筆)
      const now = Date.now();
      const activeTombstones = (this.deletedItems || []).filter(d => (now - (d.time || 0)) < 86400000);
      const consumedTombstoneIndices = new Set();

      const rawValidServerEntries = [];
      for (const item of res.entries) {
        // 先嘗試精確 ID / rowId 匹配
        let matchedIdx = activeTombstones.findIndex((tb, idx) => {
          if (consumedTombstoneIndices.has(idx)) return false;
          return this.tombstoneIdMatch(tb, item);
        });

        // 若無精確 ID 匹配（例如剛新增時為 local_ ID 即刪除），則使用特徵配對，但 1 個墓碑僅能消耗 1 筆
        if (matchedIdx === -1) {
          matchedIdx = activeTombstones.findIndex((tb, idx) => {
            if (consumedTombstoneIndices.has(idx)) return false;
            if (tb.uid && item.uid) return false; // 雙方都有編號時只認編號
            if (tb.id && !tb.id.startsWith('local_') && tb.id !== item.id) return false;
            return tb.date === item.date &&
                   tb.category === item.category &&
                   Math.abs(Number(tb.amount) - Number(item.amount)) < 0.001 &&
                   (tb.account || '').trim().toLowerCase() === (item.account || '').trim().toLowerCase();
          });
        }

        if (matchedIdx !== -1) {
          consumedTombstoneIndices.add(matchedIdx);
        } else {
          rawValidServerEntries.push(item);
        }
      }

      // 1. 取得雲端最新有效資料 (移除任何背景自動刪除行為，避免誤刪同日相同金額的合法記帳)
      const validServerEntries = rawValidServerEntries;

      // 2. 保留本地尚未被後端收錄的「剛新增」紀錄 (local_ 開頭且在 15 分鐘內的項目)
      const matchedServerIndices = new Set();
      const pendingLocalEntries = this.entries.filter(e => {
        if (!e.date || !e.date.startsWith(monthPrefix)) return false;
        if (!String(e.id).startsWith('local_')) return false;
        if (this.isItemDeleted(e)) return false;

        const serverIdx = validServerEntries.findIndex((s, idx) => {
          if (matchedServerIndices.has(idx)) return false;
          return s.date === e.date &&
                 (s.type || '支出') === (e.type || '支出') &&
                 s.category === e.category &&
                 Math.abs(Number(s.amount) - Number(e.amount)) < 0.001 &&
                 (s.account || '').trim().toLowerCase() === (e.account || '').trim().toLowerCase();
        });

        if (serverIdx !== -1) {
          matchedServerIndices.add(serverIdx);
          return false;
        }
        return true;
      });

      // 3. 保留非本月份的本地既有資料
      const otherMonthsEntries = this.entries.filter(e => !(e.date && e.date.startsWith(monthPrefix)));

      // 4. 合併所有資料 (本地待同步 + 雲端最新有效資料 + 其他月份資料)
      this.entries = [...pendingLocalEntries, ...validServerEntries, ...otherMonthsEntries];
      
      this.saveLocalEntries();
      this.render();
      if (showToast) {
        this.showToast(`☁️ 已同步 ${year}年${month}月 (${validServerEntries.length} 筆)`);
      }
    }
  }

  // 提示訊息 (Toast)
  showToast(msg) {
    this.toast.textContent = msg;
    this.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toast.classList.remove('show');
    }, 2200);
  }
}

// 實例化全域應用程式
const app = new BookkeepingApp();
