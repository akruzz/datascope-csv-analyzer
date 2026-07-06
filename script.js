/* ==========================================================================
   DataScope — Application logic
   100% client-side CSV analytics dashboard. No network calls are made
   with user data at any point; every operation below runs in memory.
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Global state
   * ------------------------------------------------------------------ */
  const state = {
    fileName: '',
    fileSize: 0,
    uploadTime: null,
    headers: [],
    rows: [],
    originalHeaders: [],
    originalRows: [],
    columnTypes: {},      // header -> 'numeric' | 'date' | 'categorical'
    filters: [],          // [{ id, column, operator, value, value2 }]
    search: '',
    sortColumn: null,
    sortDir: 'asc',
    page: 1,
    rowsPerPage: 25,
    filteredRows: [],
    chartInstance: null,
    filterIdCounter: 0,
  };

  /* ------------------------------------------------------------------ *
   * DOM references
   * ------------------------------------------------------------------ */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const dropzone = $('#dropzone');
  const fileInput = $('#file-input');
  const chooseFileBtn = $('#choose-file-btn');
  const fileMeta = $('#file-meta');
  const newFileBtn = $('#new-file-btn');
  const dashboard = $('#dashboard');
  const noDataNote = $('#no-data-note');
  const toastStack = $('#toast-stack');

  /* ------------------------------------------------------------------ *
   * Utility: toasts
   * ------------------------------------------------------------------ */
  function showToast(message, type) {
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' error' : '');
    el.textContent = message;
    toastStack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'opacity .25s ease, transform .25s ease';
      setTimeout(() => el.remove(), 260);
    }, 2600);
  }

  /* ------------------------------------------------------------------ *
   * CSV parsing (RFC4180-ish: handles quoted fields, embedded commas,
   * embedded newlines, and doubled-quote escaping)
   * ------------------------------------------------------------------ */
  function parseCSV(text) {
    // Normalize line endings but keep embedded \n inside quotes intact
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    let i = 0;
    const len = text.length;

    while (i < len) {
      const char = text[i];

      if (inQuotes) {
        if (char === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i++;
          continue;
        }
        field += char;
        i++;
        continue;
      }

      if (char === '"') {
        inQuotes = true;
        i++;
        continue;
      }
      if (char === ',') {
        row.push(field);
        field = '';
        i++;
        continue;
      }
      if (char === '\r') {
        i++;
        continue;
      }
      if (char === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i++;
        continue;
      }
      field += char;
      i++;
    }
    // Push last field/row if file doesn't end with newline
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    // Remove fully-blank trailing rows produced by trailing newlines
    while (rows.length && rows[rows.length - 1].every((c) => c === '')) {
      rows.pop();
    }

    if (rows.length === 0) {
      return { headers: [], rows: [] };
    }

    const headers = rows[0].map((h, idx) => h.trim() || `Column ${idx + 1}`);
    // De-duplicate header names
    const seen = {};
    const uniqueHeaders = headers.map((h) => {
      if (seen[h] === undefined) {
        seen[h] = 0;
        return h;
      }
      seen[h]++;
      return `${h} (${seen[h]})`;
    });

    const dataRows = rows.slice(1).map((r) => {
      const obj = {};
      uniqueHeaders.forEach((h, idx) => {
        obj[h] = r[idx] !== undefined ? r[idx] : '';
      });
      return obj;
    });

    return { headers: uniqueHeaders, rows: dataRows };
  }

  /* ------------------------------------------------------------------ *
   * Type inference
   * ------------------------------------------------------------------ */
  function isNumericValue(v) {
    if (v === null || v === undefined || String(v).trim() === '') return false;
    return !isNaN(parseFloat(v)) && isFinite(String(v).trim());
  }

  function isDateValue(v) {
    if (v === null || v === undefined || String(v).trim() === '') return false;
    if (isNumericValue(v)) return false; // avoid treating plain numbers as dates
    const t = Date.parse(v);
    return !isNaN(t);
  }

  function inferColumnType(header) {
    const values = state.rows.map((r) => r[header]).filter((v) => v !== '' && v !== undefined && v !== null);
    if (values.length === 0) return 'categorical';
    const sample = values.slice(0, 300);
    const numericCount = sample.filter(isNumericValue).length;
    if (numericCount / sample.length >= 0.8) return 'numeric';
    const dateCount = sample.filter(isDateValue).length;
    if (dateCount / sample.length >= 0.8) return 'date';
    return 'categorical';
  }

  function recomputeColumnTypes() {
    state.columnTypes = {};
    state.headers.forEach((h) => {
      state.columnTypes[h] = inferColumnType(h);
    });
  }

  /* ------------------------------------------------------------------ *
   * File handling
   * ------------------------------------------------------------------ */
  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function handleFile(file) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      showToast('Please upload a .csv file.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target.result;
        const parsed = parseCSV(text);
        if (parsed.headers.length === 0) {
          showToast('That CSV file appears to be empty.', 'error');
          return;
        }
        state.fileName = file.name;
        state.fileSize = file.size;
        state.uploadTime = new Date();
        state.headers = parsed.headers;
        state.rows = parsed.rows;
        state.originalHeaders = [...parsed.headers];
        state.originalRows = parsed.rows.map((r) => ({ ...r }));
        state.filters = [];
        state.search = '';
        state.sortColumn = null;
        state.sortDir = 'asc';
        state.page = 1;

        renderFileMeta();
        recomputeColumnTypes();
        dashboard.hidden = false;
        noDataNote.hidden = true;
        refreshAll();
        showToast(`Loaded "${file.name}" successfully.`);
        dashboard.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) {
        console.error(err);
        showToast('Could not parse that file. Please check the CSV format.', 'error');
      }
    };
    reader.onerror = () => showToast('Failed to read the file.', 'error');
    reader.readAsText(file);
  }

  function renderFileMeta() {
    $('#meta-filename').textContent = state.fileName;
    $('#meta-rows').textContent = state.rows.length.toLocaleString();
    $('#meta-columns').textContent = state.headers.length;
    $('#meta-size').textContent = formatBytes(state.fileSize);
    $('#meta-time').textContent = state.uploadTime.toLocaleString();
    fileMeta.hidden = false;
  }

  /* ------------------------------------------------------------------ *
   * KPI computation
   * ------------------------------------------------------------------ */
  function renderKPIs() {
    const rows = state.rows;
    const headers = state.headers;
    let missing = 0;
    rows.forEach((r) => {
      headers.forEach((h) => {
        if (r[h] === '' || r[h] === undefined || r[h] === null) missing++;
      });
    });

    const seenRows = new Map();
    let duplicates = 0;
    rows.forEach((r) => {
      const key = headers.map((h) => r[h]).join('\u0001');
      const count = seenRows.get(key) || 0;
      if (count >= 1) duplicates++;
      seenRows.set(key, count + 1);
    });

    const numericCols = headers.filter((h) => state.columnTypes[h] === 'numeric').length;
    const categoricalCols = headers.filter((h) => state.columnTypes[h] !== 'numeric').length;

    $('#kpi-rows').textContent = rows.length.toLocaleString();
    $('#kpi-columns').textContent = headers.length;
    $('#kpi-missing').textContent = missing.toLocaleString();
    $('#kpi-duplicates').textContent = duplicates.toLocaleString();
    $('#kpi-numeric').textContent = numericCols;
    $('#kpi-categorical').textContent = categoricalCols;
  }

  /* ------------------------------------------------------------------ *
   * Filtering + search
   * ------------------------------------------------------------------ */
  function rowMatchesSearch(row, term) {
    if (!term) return true;
    const t = term.toLowerCase();
    return state.headers.some((h) => String(row[h] ?? '').toLowerCase().includes(t));
  }

  function rowMatchesFilter(row, filter) {
    const raw = row[filter.column];
    const value = raw === undefined || raw === null ? '' : String(raw);
    const type = state.columnTypes[filter.column];

    switch (filter.operator) {
      case 'contains':
        return value.toLowerCase().includes((filter.value || '').toLowerCase());
      case 'equals':
        return value.toLowerCase() === (filter.value || '').toLowerCase();
      case 'greater_than': {
        const a = parseFloat(value);
        const b = parseFloat(filter.value);
        if (isNaN(a) || isNaN(b)) return false;
        return a > b;
      }
      case 'less_than': {
        const a = parseFloat(value);
        const b = parseFloat(filter.value);
        if (isNaN(a) || isNaN(b)) return false;
        return a < b;
      }
      case 'between': {
        const a = parseFloat(value);
        const lo = parseFloat(filter.value);
        const hi = parseFloat(filter.value2);
        if (isNaN(a) || isNaN(lo) || isNaN(hi)) return false;
        return a >= Math.min(lo, hi) && a <= Math.max(lo, hi);
      }
      case 'date_equals': {
        const a = Date.parse(value);
        const b = Date.parse(filter.value);
        if (isNaN(a) || isNaN(b)) return false;
        return new Date(a).toDateString() === new Date(b).toDateString();
      }
      case 'date_before': {
        const a = Date.parse(value);
        const b = Date.parse(filter.value);
        if (isNaN(a) || isNaN(b)) return false;
        return a < b;
      }
      case 'date_after': {
        const a = Date.parse(value);
        const b = Date.parse(filter.value);
        if (isNaN(a) || isNaN(b)) return false;
        return a > b;
      }
      default:
        return true;
    }
  }

  function applyFiltersAndSearch() {
    let rows = state.rows;
    if (state.filters.length) {
      rows = rows.filter((row) => state.filters.every((f) => rowMatchesFilter(row, f)));
    }
    if (state.search) {
      rows = rows.filter((row) => rowMatchesSearch(row, state.search));
    }
    if (state.sortColumn) {
      const col = state.sortColumn;
      const type = state.columnTypes[col];
      const dir = state.sortDir === 'asc' ? 1 : -1;
      rows = [...rows].sort((a, b) => {
        let va = a[col], vb = b[col];
        if (type === 'numeric') {
          va = parseFloat(va); vb = parseFloat(vb);
          if (isNaN(va)) va = -Infinity;
          if (isNaN(vb)) vb = -Infinity;
          return (va - vb) * dir;
        }
        va = String(va ?? '').toLowerCase();
        vb = String(vb ?? '').toLowerCase();
        if (va < vb) return -1 * dir;
        if (va > vb) return 1 * dir;
        return 0;
      });
    }
    state.filteredRows = rows;
    if (state.page > totalPages()) state.page = Math.max(1, totalPages());
  }

  function totalPages() {
    return Math.max(1, Math.ceil(state.filteredRows.length / state.rowsPerPage));
  }

  /* ------------------------------------------------------------------ *
   * Table rendering
   * ------------------------------------------------------------------ */
  function renderTable() {
    const thead = $('#table-head');
    const tbody = $('#table-body');
    thead.innerHTML = '';
    tbody.innerHTML = '';

    const headerRow = document.createElement('tr');
    state.headers.forEach((h) => {
      const th = document.createElement('th');
      th.dataset.column = h;
      if (state.sortColumn === h) th.classList.add('sorted');
      const inner = document.createElement('div');
      inner.className = 'th-inner';
      const label = document.createElement('span');
      label.textContent = h;
      const sortIcon = document.createElement('span');
      sortIcon.className = 'sort-icon';
      sortIcon.textContent = state.sortColumn === h ? (state.sortDir === 'asc' ? '▲' : '▼') : '↕';
      inner.appendChild(label);
      inner.appendChild(sortIcon);
      th.appendChild(inner);

      const resizer = document.createElement('span');
      resizer.className = 'col-resizer';
      th.appendChild(resizer);

      th.addEventListener('click', (e) => {
        if (e.target === resizer) return;
        if (state.sortColumn === h) {
          state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sortColumn = h;
          state.sortDir = 'asc';
        }
        applyFiltersAndSearch();
        renderTable();
        renderPagination();
      });

      resizer.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const startX = e.clientX;
        const startWidth = th.offsetWidth;
        function onMove(ev) {
          const newWidth = Math.max(60, startWidth + (ev.clientX - startX));
          th.style.width = `${newWidth}px`;
          th.style.minWidth = `${newWidth}px`;
        }
        function onUp() {
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        }
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });

      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);

    const start = (state.page - 1) * state.rowsPerPage;
    const pageRows = state.filteredRows.slice(start, start + state.rowsPerPage);

    if (pageRows.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = state.headers.length || 1;
      td.style.textAlign = 'center';
      td.style.color = 'var(--text-tertiary)';
      td.style.padding = '32px';
      td.textContent = 'No rows match your current search and filters.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    pageRows.forEach((row) => {
      const tr = document.createElement('tr');
      state.headers.forEach((h) => {
        const td = document.createElement('td');
        const val = row[h];
        if (val === '' || val === undefined || val === null) {
          td.textContent = '—';
          td.className = 'cell-empty';
        } else {
          td.textContent = val;
          td.title = val;
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  function renderPagination() {
    const pagination = $('#pagination');
    pagination.innerHTML = '';
    const pages = totalPages();
    const current = state.page;

    function makeBtn(label, page, disabled, active) {
      const btn = document.createElement('button');
      btn.className = 'page-btn' + (active ? ' active' : '');
      btn.textContent = label;
      btn.disabled = !!disabled;
      btn.addEventListener('click', () => {
        state.page = page;
        renderTable();
        renderPagination();
      });
      return btn;
    }

    pagination.appendChild(makeBtn('‹ Prev', current - 1, current === 1));

    const windowSize = 2;
    const pageNums = new Set([1, pages]);
    for (let p = current - windowSize; p <= current + windowSize; p++) {
      if (p >= 1 && p <= pages) pageNums.add(p);
    }
    const sorted = Array.from(pageNums).sort((a, b) => a - b);
    let prev = 0;
    sorted.forEach((p) => {
      if (p - prev > 1) {
        const span = document.createElement('span');
        span.textContent = '…';
        span.style.color = 'var(--text-tertiary)';
        span.style.padding = '0 4px';
        pagination.appendChild(span);
      }
      pagination.appendChild(makeBtn(String(p), p, false, p === current));
      prev = p;
    });

    pagination.appendChild(makeBtn('Next ›', current + 1, current === pages));
  }

  /* ------------------------------------------------------------------ *
   * Filters UI
   * ------------------------------------------------------------------ */
  const OPERATORS_BY_TYPE = {
    numeric: [
      { value: 'equals', label: 'Equals' },
      { value: 'greater_than', label: 'Greater than' },
      { value: 'less_than', label: 'Less than' },
      { value: 'between', label: 'Between' },
      { value: 'contains', label: 'Contains' },
    ],
    date: [
      { value: 'date_equals', label: 'Date equals' },
      { value: 'date_before', label: 'Date before' },
      { value: 'date_after', label: 'Date after' },
      { value: 'contains', label: 'Contains' },
    ],
    categorical: [
      { value: 'contains', label: 'Contains' },
      { value: 'equals', label: 'Equals' },
    ],
  };

  function addFilter() {
    if (state.headers.length === 0) return;
    state.filters.push({
      id: ++state.filterIdCounter,
      column: state.headers[0],
      operator: 'contains',
      value: '',
      value2: '',
    });
    renderFilters();
  }

  function renderFilters() {
    const list = $('#filters-list');
    list.innerHTML = '';
    state.filters.forEach((filter) => {
      const type = state.columnTypes[filter.column] || 'categorical';
      const ops = OPERATORS_BY_TYPE[type] || OPERATORS_BY_TYPE.categorical;
      if (!ops.some((o) => o.value === filter.operator)) filter.operator = ops[0].value;

      const row = document.createElement('div');
      row.className = 'filter-row';

      const colSelect = document.createElement('select');
      state.headers.forEach((h) => {
        const opt = document.createElement('option');
        opt.value = h; opt.textContent = h;
        if (h === filter.column) opt.selected = true;
        colSelect.appendChild(opt);
      });
      colSelect.addEventListener('change', () => {
        filter.column = colSelect.value;
        renderFilters();
        applyFiltersAndSearch();
        renderTable();
        renderPagination();
        updateFilterResultCount();
      });

      const opSelect = document.createElement('select');
      ops.forEach((o) => {
        const opt = document.createElement('option');
        opt.value = o.value; opt.textContent = o.label;
        if (o.value === filter.operator) opt.selected = true;
        opSelect.appendChild(opt);
      });
      opSelect.addEventListener('change', () => {
        filter.operator = opSelect.value;
        renderFilters();
        applyFiltersAndSearch();
        renderTable();
        renderPagination();
        updateFilterResultCount();
      });

      const valueWrap = document.createElement('div');
      if (filter.operator === 'between') {
        valueWrap.className = 'filter-value-between';
        const v1 = document.createElement('input');
        v1.type = 'text'; v1.placeholder = 'Min'; v1.value = filter.value;
        v1.addEventListener('input', () => { filter.value = v1.value; applyFiltersAndSearch(); renderTable(); renderPagination(); updateFilterResultCount(); });
        const v2 = document.createElement('input');
        v2.type = 'text'; v2.placeholder = 'Max'; v2.value = filter.value2;
        v2.addEventListener('input', () => { filter.value2 = v2.value; applyFiltersAndSearch(); renderTable(); renderPagination(); updateFilterResultCount(); });
        valueWrap.appendChild(v1);
        valueWrap.appendChild(v2);
      } else {
        const v1 = document.createElement('input');
        v1.type = filter.operator.startsWith('date') ? 'date' : 'text';
        v1.placeholder = 'Value';
        v1.value = filter.value;
        v1.addEventListener('input', () => { filter.value = v1.value; applyFiltersAndSearch(); renderTable(); renderPagination(); updateFilterResultCount(); });
        valueWrap.appendChild(v1);
      }

      const removeBtn = document.createElement('button');
      removeBtn.className = 'filter-remove';
      removeBtn.innerHTML = '&times;';
      removeBtn.title = 'Remove filter';
      removeBtn.addEventListener('click', () => {
        state.filters = state.filters.filter((f) => f.id !== filter.id);
        renderFilters();
        applyFiltersAndSearch();
        renderTable();
        renderPagination();
        updateFilterResultCount();
      });

      row.appendChild(colSelect);
      row.appendChild(opSelect);
      row.appendChild(valueWrap);
      row.appendChild(document.createElement('div'));
      row.appendChild(removeBtn);
      list.appendChild(row);
    });
    updateFilterResultCount();
  }

  function updateFilterResultCount() {
    const el = $('#filters-result-count');
    if (!state.filters.length) {
      el.textContent = '';
      return;
    }
    el.textContent = `${state.filteredRows.length.toLocaleString()} of ${state.rows.length.toLocaleString()} rows match`;
  }

  /* ------------------------------------------------------------------ *
   * Statistics
   * ------------------------------------------------------------------ */
  function computeStats(column) {
    const type = state.columnTypes[column];
    const allValues = state.rows.map((r) => r[column]);
    const missing = allValues.filter((v) => v === '' || v === undefined || v === null).length;
    const nonEmpty = allValues.filter((v) => v !== '' && v !== undefined && v !== null);
    const unique = new Set(nonEmpty.map((v) => String(v))).size;

    if (type === 'numeric') {
      const nums = nonEmpty.map(Number).filter((n) => !isNaN(n));
      const n = nums.length;
      const sum = nums.reduce((a, b) => a + b, 0);
      const mean = n ? sum / n : 0;
      const sorted = [...nums].sort((a, b) => a - b);
      const median = n ? (n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) : 0;
      const freq = new Map();
      nums.forEach((v) => freq.set(v, (freq.get(v) || 0) + 1));
      let mode = null, modeCount = 0;
      freq.forEach((c, v) => { if (c > modeCount) { modeCount = c; mode = v; } });
      const min = n ? Math.min(...nums) : 0;
      const max = n ? Math.max(...nums) : 0;
      const variance = n ? nums.reduce((a, b) => a + (b - mean) ** 2, 0) / n : 0;
      const stddev = Math.sqrt(variance);
      return [
        { label: 'Mean', value: round(mean) },
        { label: 'Median', value: round(median) },
        { label: 'Mode', value: mode === null ? '—' : round(mode) },
        { label: 'Minimum', value: round(min) },
        { label: 'Maximum', value: round(max) },
        { label: 'Variance', value: round(variance) },
        { label: 'Std. Deviation', value: round(stddev) },
        { label: 'Unique Values', value: unique },
        { label: 'Missing Values', value: missing },
      ];
    }

    // Categorical / date fallback
    const freq = new Map();
    nonEmpty.forEach((v) => freq.set(String(v), (freq.get(String(v)) || 0) + 1));
    let mode = '—', modeCount = 0;
    freq.forEach((c, v) => { if (c > modeCount) { modeCount = c; mode = v; } });
    return [
      { label: 'Mode', value: mode },
      { label: 'Unique Values', value: unique },
      { label: 'Missing Values', value: missing },
      { label: 'Total Values', value: nonEmpty.length },
    ];
  }

  function round(n) {
    if (typeof n !== 'number' || isNaN(n)) return n;
    return Math.round(n * 1000) / 1000;
  }

  function renderStats() {
    const select = $('#stats-column-select');
    const column = select.value || state.headers[0];
    if (!column) return;
    const stats = computeStats(column);
    const grid = $('#stats-grid');
    grid.innerHTML = '';
    stats.forEach((s) => {
      const card = document.createElement('div');
      card.className = 'stat-card';
      card.innerHTML = `<span class="stat-label">${s.label}</span><span class="stat-value">${s.value}</span>`;
      grid.appendChild(card);
    });
  }

  /* ------------------------------------------------------------------ *
   * Column selector population (stats / charts / cleaning)
   * ------------------------------------------------------------------ */
  function populateSelect(select, headers, keepValue) {
    const prev = keepValue ? select.value : null;
    select.innerHTML = '';
    headers.forEach((h) => {
      const opt = document.createElement('option');
      opt.value = h; opt.textContent = h;
      select.appendChild(opt);
    });
    if (prev && headers.includes(prev)) select.value = prev;
  }

  function populateAllColumnSelectors() {
    populateSelect($('#stats-column-select'), state.headers, true);
    populateSelect($('#chart-x-select'), state.headers, true);
    populateSelect($('#chart-y-select'), state.headers, true);
    populateSelect($('#replace-column-select'), state.headers, true);
    populateSelect($('#rename-column-select'), state.headers, true);
    populateSelect($('#delete-column-select'), state.headers, true);
  }

  /* ------------------------------------------------------------------ *
   * Charts
   * ------------------------------------------------------------------ */
  const CHART_COLORS = ['#E8D2A8', '#c9a876', '#8f7654', '#f0dfb8', '#a68b5b', '#6f5b3e', '#d4bd8f', '#5c4b32'];

  function buildChartData(type, xCol, yCol) {
    const rows = state.rows;

    if (type === 'histogram') {
      const nums = rows.map((r) => parseFloat(r[xCol])).filter((n) => !isNaN(n));
      if (nums.length === 0) return null;
      const min = Math.min(...nums), max = Math.max(...nums);
      const bucketCount = Math.min(12, Math.max(5, Math.round(Math.sqrt(nums.length))));
      const width = (max - min) / bucketCount || 1;
      const buckets = new Array(bucketCount).fill(0);
      nums.forEach((n) => {
        let idx = Math.floor((n - min) / width);
        if (idx >= bucketCount) idx = bucketCount - 1;
        if (idx < 0) idx = 0;
        buckets[idx]++;
      });
      const labels = buckets.map((_, i) => `${round(min + i * width)}–${round(min + (i + 1) * width)}`);
      return {
        type: 'bar',
        data: { labels, datasets: [{ label: `${xCol} distribution`, data: buckets, backgroundColor: CHART_COLORS[0], borderRadius: 4 }] },
      };
    }

    if (type === 'pie' || type === 'doughnut') {
      const freq = new Map();
      rows.forEach((r) => {
        const v = String(r[xCol] ?? '').trim() || '(empty)';
        freq.set(v, (freq.get(v) || 0) + 1);
      });
      let entries = Array.from(freq.entries()).sort((a, b) => b[1] - a[1]);
      if (entries.length > 12) {
        const top = entries.slice(0, 11);
        const rest = entries.slice(11).reduce((sum, e) => sum + e[1], 0);
        entries = [...top, ['Other', rest]];
      }
      return {
        type,
        data: {
          labels: entries.map((e) => e[0]),
          datasets: [{ data: entries.map((e) => e[1]), backgroundColor: entries.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]) }],
        },
      };
    }

    if (type === 'scatter') {
      const points = rows
        .map((r) => ({ x: parseFloat(r[xCol]), y: parseFloat(r[yCol]) }))
        .filter((p) => !isNaN(p.x) && !isNaN(p.y));
      return {
        type: 'scatter',
        data: { datasets: [{ label: `${xCol} vs ${yCol}`, data: points, backgroundColor: CHART_COLORS[0] }] },
      };
    }

    // bar / line: group by X, aggregate Y (sum) or count
    const groups = new Map();
    rows.forEach((r) => {
      const key = String(r[xCol] ?? '').trim() || '(empty)';
      const yVal = yCol ? parseFloat(r[yCol]) : NaN;
      if (!groups.has(key)) groups.set(key, { sum: 0, count: 0 });
      const g = groups.get(key);
      g.count++;
      if (!isNaN(yVal)) g.sum += yVal;
    });
    let entries = Array.from(groups.entries());
    if (entries.length > 30) entries = entries.slice(0, 30);
    const useSum = !!yCol && state.columnTypes[yCol] === 'numeric';
    return {
      type,
      data: {
        labels: entries.map((e) => e[0]),
        datasets: [{
          label: useSum ? `Sum of ${yCol}` : 'Count',
          data: entries.map((e) => (useSum ? round(e[1].sum) : e[1].count)),
          backgroundColor: CHART_COLORS[0],
          borderColor: CHART_COLORS[0],
          borderRadius: type === 'bar' ? 4 : 0,
          tension: 0.3,
          fill: type === 'line' ? false : undefined,
        }],
      },
    };
  }

  function generateChart() {
    const type = $('#chart-type-select').value;
    const xCol = $('#chart-x-select').value;
    const yCol = $('#chart-y-select').value;
    const emptyState = $('#chart-empty-state');
    const canvas = $('#main-chart');

    if (!xCol) {
      showToast('Choose an X axis column first.', 'error');
      return;
    }
    if ((type === 'scatter') && !yCol) {
      showToast('Scatter plots need both an X and Y axis.', 'error');
      return;
    }

    const built = buildChartData(type, xCol, yCol);
    if (!built || (built.data.labels && built.data.labels.length === 0) || (built.data.datasets[0].data && built.data.datasets[0].data.length === 0)) {
      showToast('Not enough numeric data to build that chart.', 'error');
      return;
    }

    emptyState.hidden = true;
    canvas.hidden = false;

    if (state.chartInstance) {
      state.chartInstance.destroy();
    }

    const commonOptions = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#9a968c' } },
        tooltip: { backgroundColor: '#1b1a16', titleColor: '#E8D2A8', bodyColor: '#ffffff', borderColor: 'rgba(232,210,168,0.2)', borderWidth: 1 },
      },
      scales: (type === 'pie' || type === 'doughnut') ? {} : {
        x: { ticks: { color: '#9a968c' }, grid: { color: 'rgba(255,255,255,0.05)' } },
        y: { ticks: { color: '#9a968c' }, grid: { color: 'rgba(255,255,255,0.05)' } },
      },
    };

    state.chartInstance = new Chart(canvas.getContext('2d'), {
      type: built.type,
      data: built.data,
      options: commonOptions,
    });
  }

  function updateChartAxisVisibility() {
    const type = $('#chart-type-select').value;
    const yWrap = $('#chart-y-wrap');
    yWrap.style.display = (type === 'pie' || type === 'doughnut' || type === 'histogram') ? 'none' : 'flex';
  }

  /* ------------------------------------------------------------------ *
   * Data cleaning operations
   * ------------------------------------------------------------------ */
  function removeDuplicates() {
    const seen = new Set();
    const before = state.rows.length;
    state.rows = state.rows.filter((row) => {
      const key = state.headers.map((h) => row[h]).join('\u0001');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    showToast(`Removed ${before - state.rows.length} duplicate row(s).`);
    afterDataMutation();
  }

  function removeEmptyRows() {
    const before = state.rows.length;
    state.rows = state.rows.filter((row) => state.headers.some((h) => String(row[h] ?? '').trim() !== ''));
    showToast(`Removed ${before - state.rows.length} empty row(s).`);
    afterDataMutation();
  }

  function replaceMissing(column, value) {
    if (!column) return;
    let count = 0;
    state.rows.forEach((row) => {
      if (row[column] === '' || row[column] === undefined || row[column] === null) {
        row[column] = value;
        count++;
      }
    });
    showToast(`Replaced ${count} missing value(s) in "${column}".`);
    afterDataMutation();
  }

  function trimSpaces() {
    state.rows.forEach((row) => {
      state.headers.forEach((h) => {
        if (typeof row[h] === 'string') row[h] = row[h].trim();
      });
    });
    showToast('Trimmed whitespace from all text cells.');
    afterDataMutation();
  }

  function renameColumn(oldName, newName) {
    if (!oldName || !newName || !newName.trim()) return;
    const clean = newName.trim();
    if (state.headers.includes(clean) && clean !== oldName) {
      showToast('A column with that name already exists.', 'error');
      return;
    }
    state.headers = state.headers.map((h) => (h === oldName ? clean : h));
    state.rows.forEach((row) => {
      row[clean] = row[oldName];
      if (clean !== oldName) delete row[oldName];
    });
    state.filters.forEach((f) => { if (f.column === oldName) f.column = clean; });
    showToast(`Renamed "${oldName}" to "${clean}".`);
    afterDataMutation();
  }

  function deleteColumn(column) {
    if (!column) return;
    if (state.headers.length <= 1) {
      showToast('Cannot delete the only remaining column.', 'error');
      return;
    }
    state.headers = state.headers.filter((h) => h !== column);
    state.rows.forEach((row) => { delete row[column]; });
    state.filters = state.filters.filter((f) => f.column !== column);
    if (state.sortColumn === column) state.sortColumn = null;
    showToast(`Deleted column "${column}".`);
    afterDataMutation();
  }

  function resetDataset() {
    state.headers = [...state.originalHeaders];
    state.rows = state.originalRows.map((r) => ({ ...r }));
    state.filters = [];
    state.search = '';
    $('#table-search').value = '';
    state.sortColumn = null;
    state.page = 1;
    showToast('Dataset reset to original upload.');
    afterDataMutation();
  }

  function afterDataMutation() {
    recomputeColumnTypes();
    renderKPIs();
    populateAllColumnSelectors();
    renderFilters();
    applyFiltersAndSearch();
    renderTable();
    renderPagination();
    renderStats();
    updateFilterResultCount();
  }

  /* ------------------------------------------------------------------ *
   * Export
   * ------------------------------------------------------------------ */
  function rowsToCSVText() {
    const escape = (v) => {
      const s = v === undefined || v === null ? '' : String(v);
      if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    const lines = [state.headers.map(escape).join(',')];
    state.rows.forEach((row) => {
      lines.push(state.headers.map((h) => escape(row[h])).join(','));
    });
    return lines.join('\r\n');
  }

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportCSV() {
    downloadFile(rowsToCSVText(), 'datascope-export.csv', 'text/csv;charset=utf-8');
    showToast('CSV file downloaded.');
  }

  function exportJSON() {
    downloadFile(JSON.stringify(state.rows, null, 2), 'datascope-export.json', 'application/json;charset=utf-8');
    showToast('JSON file downloaded.');
  }

  function exportExcelCSV() {
    downloadFile('\uFEFF' + rowsToCSVText(), 'datascope-export-excel.csv', 'text/csv;charset=utf-8');
    showToast('Excel-compatible CSV downloaded.');
  }

  /* ------------------------------------------------------------------ *
   * Master refresh
   * ------------------------------------------------------------------ */
  function refreshAll() {
    renderKPIs();
    populateAllColumnSelectors();
    renderFilters();
    applyFiltersAndSearch();
    renderTable();
    renderPagination();
    renderStats();
    updateChartAxisVisibility();
  }

  /* ------------------------------------------------------------------ *
   * Event wiring
   * ------------------------------------------------------------------ */
  function initEvents() {
    // Upload
    chooseFileBtn.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('click', (e) => {
      if (e.target === chooseFileBtn) return;
      fileInput.click();
    });
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
    });
    fileInput.addEventListener('change', (e) => handleFile(e.target.files[0]));

    ['dragenter', 'dragover'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.remove('dragover'); });
    });
    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer.files[0];
      handleFile(file);
    });

    newFileBtn.addEventListener('click', () => {
      fileInput.value = '';
      fileInput.click();
    });

    // Tabs
    $$('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('.tab-btn').forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        $$('.tab-panel').forEach((p) => p.classList.remove('active'));
        $(`#panel-${btn.dataset.tab}`).classList.add('active');
      });
    });

    // Table toolbar
    $('#table-search').addEventListener('input', (e) => {
      state.search = e.target.value;
      state.page = 1;
      applyFiltersAndSearch();
      renderTable();
      renderPagination();
    });
    $('#rows-per-page').addEventListener('change', (e) => {
      state.rowsPerPage = parseInt(e.target.value, 10);
      state.page = 1;
      applyFiltersAndSearch();
      renderTable();
      renderPagination();
    });

    // Filters
    $('#add-filter-btn').addEventListener('click', addFilter);
    $('#clear-filters-btn').addEventListener('click', () => {
      state.filters = [];
      renderFilters();
      applyFiltersAndSearch();
      renderTable();
      renderPagination();
    });

    // Statistics
    $('#stats-column-select').addEventListener('change', renderStats);

    // Charts
    $('#chart-type-select').addEventListener('change', updateChartAxisVisibility);
    $('#generate-chart-btn').addEventListener('click', generateChart);

    // Cleaning
    $('#clean-duplicates-btn').addEventListener('click', removeDuplicates);
    $('#clean-empty-rows-btn').addEventListener('click', removeEmptyRows);
    $('#clean-replace-btn').addEventListener('click', () => {
      replaceMissing($('#replace-column-select').value, $('#replace-value-input').value);
    });
    $('#clean-trim-btn').addEventListener('click', trimSpaces);
    $('#clean-rename-btn').addEventListener('click', () => {
      renameColumn($('#rename-column-select').value, $('#rename-value-input').value);
      $('#rename-value-input').value = '';
    });
    $('#clean-delete-column-btn').addEventListener('click', () => {
      deleteColumn($('#delete-column-select').value);
    });
    $('#reset-dataset-btn').addEventListener('click', () => {
      if (confirm('Reset the dataset to the originally uploaded file? All cleaning changes and filters will be lost.')) {
        resetDataset();
      }
    });

    // Export
    $('#export-csv-btn').addEventListener('click', exportCSV);
    $('#export-json-btn').addEventListener('click', exportJSON);
    $('#export-excel-btn').addEventListener('click', exportExcelCSV);
  }

  document.addEventListener('DOMContentLoaded', initEvents);
})();
