// API 模組：與 Google Apps Script (GAS) 進行通訊
const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbxS8cTM0kOmzwqvIXqF6a5vMnnVGht3Xy-0IRebsJi5kdnKsbpEVQdvzOQbGXEV7YAzeQ/exec';

class ApiService {
  constructor() {
    const saved = localStorage.getItem('xiangkou_gas_url');
    // 如果快取是舊的失效網址，強制更新
    if (!saved || saved.indexOf('AKfycby6') !== -1) {
      this.apiUrl = DEFAULT_GAS_URL;
      localStorage.setItem('xiangkou_gas_url', DEFAULT_GAS_URL);
    } else {
      this.apiUrl = saved;
    }
    this.inFlightAdd = new Map();
    this.writeQueue = Promise.resolve();
  }

  setApiUrl(url) {
    this.apiUrl = url.trim();
    localStorage.setItem('xiangkou_gas_url', this.apiUrl);
  }

  getApiUrl() {
    return this.apiUrl;
  }

  // 取得某年月的記帳紀錄 (不帶參數則拉取全體記錄)
  async getEntries(year, month) {
    if (!this.apiUrl) {
      return { success: false, entries: [] };
    }

    try {
      let url = `${this.apiUrl}?action=getEntries&_t=${Date.now()}`;
      if (year && month) {
        url += `&year=${year}&month=${month}`;
      }
      const res = await fetch(url);
      const data = await res.json();
      return data;
    } catch (err) {
      console.warn('API 取得失敗，使用本地資料:', err);
      return { success: false, error: err.message };
    }
  }

  // 僅取得未結清代墊紀錄 (輕量版，開帳戶畫面秒開)
  async getUnreimbursedEntries() {
    if (!this.apiUrl) {
      return { success: false, entries: [] };
    }

    try {
      const url = `${this.apiUrl}?action=getEntries&unreimbursedOnly=1&_t=${Date.now()}`;
      const res = await fetch(url);
      const data = await res.json();
      return data;
    } catch (err) {
      console.warn('未結清代墊 API 取得失敗:', err);
      return { success: false, error: err.message };
    }
  }

  // 新增記帳紀錄 (使用 POST 防止瀏覽器底層在切換 App 或網路延遲時自動重試 GET 導致重複寫入兩筆，並以佇列依序執行)
  async addEntry(payload) {
    if (!this.apiUrl) {
      return { success: false, message: '尚未設定 API 網址' };
    }

    const key = (payload && payload.id) ? payload.id : JSON.stringify(payload);
    if (this.inFlightAdd.has(key)) {
      return this.inFlightAdd.get(key);
    }

    const runWrite = async () => {
      try {
        const res = await fetch(this.apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'addEntry',
            payload: payload
          })
        });
        const data = await res.json();
        return data;
      } catch (err) {
        console.error('API 寫入失敗 (不重送以避免重複記帳):', err);
        return { success: false, uncertain: true, message: '連線中斷: ' + err.message };
      } finally {
        setTimeout(() => this.inFlightAdd.delete(key), 5000);
      }
    };

    const task = this.writeQueue.then(runWrite, runWrite);
    this.writeQueue = task.catch(() => {});
    this.inFlightAdd.set(key, task);
    return task;
  }

  // 刪除記帳紀錄 (支援 GET deleteEntryGet 與完整特徵參數，排入寫入佇列避免衝突)
  async deleteEntry(itemOrRowId) {
    if (!this.apiUrl) {
      return { success: false, message: '尚未設定 API 網址' };
    }

    const runDelete = async () => {
      try {
        let payload = {};
        if (typeof itemOrRowId === 'object' && itemOrRowId !== null) {
          payload = itemOrRowId;
        } else {
          payload = { rowId: itemOrRowId };
        }
        const url = `${this.apiUrl}?action=deleteEntryGet&payload=${encodeURIComponent(JSON.stringify(payload))}&_t=${Date.now()}`;
        const res = await fetch(url);
        const data = await res.json();
        return data;
      } catch (err) {
        console.error('刪除 API 呼叫失敗:', err);
        return { success: false, message: err.message };
      }
    };

    const task = this.writeQueue.then(runDelete, runDelete);
    this.writeQueue = task.catch(() => {});
    return task;
  }

  // 修改記帳紀錄 (覆蓋寫入屬冪等操作，重送也不會產生重複資料；同樣排入寫入佇列)
  async updateEntry(payload) {
    if (!this.apiUrl) {
      return { success: false, message: '尚未設定 API 網址' };
    }

    const runUpdate = async () => {
      try {
        const url = `${this.apiUrl}?action=updateEntryGet&payload=${encodeURIComponent(JSON.stringify(payload))}&_t=${Date.now()}`;
        const res = await fetch(url);
        return await res.json();
      } catch (err) {
        console.error('修改 API 呼叫失敗:', err);
        return { success: false, message: err.message };
      }
    };

    const task = this.writeQueue.then(runUpdate, runUpdate);
    this.writeQueue = task.catch(() => {});
    return task;
  }

  // 取得代墊未還款清單
  async getUnreimbursed() {
    try {
      const url = `${this.apiUrl}?action=getUnreimbursed&_t=${Date.now()}`;
      const res = await fetch(url);
      return await res.json();
    } catch (err) {
      return { success: false, items: [] };
    }
  }

  // 標記已還款 (全數結清)
  async markReimbursed(personName) {
    try {
      const res = await fetch(this.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'markReimbursed',
          personName: personName
        })
      });
      return await res.json();
    } catch (err) {
      return { success: false, message: err.message };
    }
  }

  // 標記指定多筆項目已還款 (單筆勾選結清)
  async markItemsReimbursed(items) {
    try {
      const res = await fetch(this.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'markItemsReimbursed',
          items: items
        })
      });
      return await res.json();
    } catch (err) {
      return { success: false, message: err.message };
    }
  }

  // 同步指定月份至損益表
  async syncPnL(year, month) {
    try {
      const res = await fetch(this.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'syncPnL',
          year: year,
          month: month
        })
      });
      return await res.json();
    } catch (err) {
      try {
        const getUrl = `${this.apiUrl}?action=syncPnL&year=${year}&month=${month}`;
        const res2 = await fetch(getUrl);
        return await res2.json();
      } catch (err2) {
        return { success: false, message: '連線失敗: ' + err2.message };
      }
    }
  }
}

const api = new ApiService();
