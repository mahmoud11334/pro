const API_URL = 'https://script.google.com/macros/s/AKfycbyUdV-G9zGuukZ15fk4oumg2R2dzKrA8pl5A_9UlMEzqSeiv4Sbj7xyjS5hiY3DkI4U/exec';
const RESTAURANT_PHONE = '01558143429';
const POLL_INTERVAL_MS = 25000;
const STORAGE_ORDER_KEY = 'tabarak_table_order_id';
const STORAGE_TABLE_KEY = 'tabarak_table_num';
const STORAGE_THEME_KEY = 'tabarak_table_theme';

let allCategories = [];
let allProducts = [];
let totalTables = 0;
let selectedTable = null;
let currentCategory = 'all';
let sortMode = 'default';
let cart = [];
let selectedSizesMap = {};
let isEditMode = false;
let editOrderId = null;
let trackingOrderData = null;
let pollingTimer = null;
let isSubmitting = false;

async function apiGet(action, params = {}) {
  const url = new URL(API_URL);
  url.searchParams.set('action', action);
  url.searchParams.set('ts', Date.now());
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url.toString(), { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data;
}

function generateOrderId() {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).substr(2, 6).toUpperCase();
  return `TBL-${ts}-${rand}`;
}

async function initApp() {
  document.getElementById('retryBtn').addEventListener('click', initApp);
  document.getElementById('themeBtn').addEventListener('click', toggleTheme);
  document.getElementById('changeTableBtn').addEventListener('click', changeTable);
  document.getElementById('trackBtn').addEventListener('click', () => {
    const savedId = localStorage.getItem(STORAGE_ORDER_KEY);
    if (savedId) openTracking(savedId);
  });
  document.getElementById('trackCloseBtn').addEventListener('click', closeTracking);
  document.getElementById('sortSel').addEventListener('change', (e) => {
    sortMode = e.target.value;
    renderProducts();
  });
  document.getElementById('cartOverlay').addEventListener('click', (e) => {
    if (e.target === document.getElementById('cartOverlay')) closeCartModal();
  });
  document.getElementById('trackOverlay').addEventListener('click', (e) => {
    if (e.target === document.getElementById('trackOverlay')) closeTracking();
  });

  const savedTheme = localStorage.getItem(STORAGE_THEME_KEY) || 'dark';
  applyTheme(savedTheme);

  try {
    const [cats, prods, tablesData] = await Promise.all([
      apiGet('getCategories'),
      apiGet('getProducts'),
      apiGet('getTables').catch(() => ({ num: 0 }))
    ]);

    allCategories = cats;
    allProducts = prods;
    totalTables = parseInt(tablesData.num) || 0;

    if (totalTables < 1) {
      showError('لم يتم إعداد طاولات بعد، تواصل مع الإدارة');
      return;
    }

    hideLoading();

    const savedTable = localStorage.getItem(STORAGE_TABLE_KEY);
    const savedOrderId = localStorage.getItem(STORAGE_ORDER_KEY);

    if (savedTable && parseInt(savedTable) >= 1 && parseInt(savedTable) <= totalTables) {
      selectedTable = parseInt(savedTable);
      showMainApp();
      if (savedOrderId) {
        document.getElementById('trackBtn').classList.remove('hidden');
      }
    } else {
      showTableSelect();
    }

  } catch (err) {
    showError(err.message || 'تعذّر الاتصال بالخادم');
  }
}

function hideLoading() {
  const ls = document.getElementById('loadingScreen');
  ls.style.opacity = '0';
  ls.style.transition = 'opacity 0.4s';
  setTimeout(() => ls.style.display = 'none', 400);
}

function showError(msg) {
  document.getElementById('loadingScreen').style.display = 'none';
  document.getElementById('errorMsg').textContent = msg;
  document.getElementById('errorScreen').classList.remove('hidden');
}

function showTableSelect() {
  document.getElementById('tableSelectScreen').classList.remove('hidden');
  document.getElementById('mainApp').classList.add('hidden');
  buildTablesGrid();
}

function showMainApp() {
  document.getElementById('tableSelectScreen').classList.add('hidden');
  document.getElementById('mainApp').classList.remove('hidden');
  document.getElementById('tableLabel').textContent = `طاولة ${selectedTable}`;
  document.getElementById('tableNumInCart').textContent = selectedTable;
  renderCategories();
  renderProducts();
}

function buildTablesGrid() {
  const grid = document.getElementById('tablesGrid');
  grid.innerHTML = '';
  for (let i = 1; i <= totalTables; i++) {
    const btn = document.createElement('button');
    btn.className = 'table-btn';
    btn.innerHTML = `
      <i class="fas fa-chair"></i>
      <span class="tb-num">${i}</span>
      <span class="tb-label">طاولة</span>
    `;
    btn.addEventListener('click', () => selectTable(i));
    grid.appendChild(btn);
  }

  const logoImg = document.querySelector('.ts-logo-img');
  if (logoImg) {
    logoImg.addEventListener('error', () => {
      logoImg.style.display = 'none';
      const fallback = document.getElementById('tsLogoFallback');
      if (fallback) fallback.style.display = 'block';
    });
  }
}

function selectTable(num) {
  selectedTable = num;
  localStorage.setItem(STORAGE_TABLE_KEY, String(num));
  showToast(`تم اختيار طاولة ${num}`, 'success');
  showMainApp();
}

function changeTable() {
  const savedOrderId = localStorage.getItem(STORAGE_ORDER_KEY);
  if (savedOrderId) {
    if (!confirm('لو غيّرت الطاولة، لازم تكمل الطلب الحالي الأول. هل تريد المتابعة؟')) return;
  }
  localStorage.removeItem(STORAGE_TABLE_KEY);
  localStorage.removeItem(STORAGE_ORDER_KEY);
  cart = [];
  updateCartFab();
  trackingOrderData = null;
  stopPolling();
  document.getElementById('trackBtn').classList.add('hidden');
  closeCartModal();
  closeTracking();
  showTableSelect();
}

function toggleTheme() {
  const isLight = document.body.classList.contains('light');
  applyTheme(isLight ? 'dark' : 'light');
}

function applyTheme(theme) {
  document.body.classList.toggle('light', theme === 'light');
  const icon = document.getElementById('themeIcon');
  icon.className = theme === 'light' ? 'fas fa-moon' : 'fas fa-sun';
  localStorage.setItem(STORAGE_THEME_KEY, theme);
}

function renderCategories() {
  const nav = document.getElementById('catsNav');
  nav.innerHTML = '';

  const allBtn = document.createElement('button');
  allBtn.className = 'cat-btn' + (currentCategory === 'all' ? ' active' : '');
  allBtn.textContent = 'الكل';
  allBtn.onclick = () => setCategory('all');
  nav.appendChild(allBtn);

  allCategories.forEach(cat => {
    const btn = document.createElement('button');
    btn.className = 'cat-btn' + (currentCategory === cat.value ? ' active' : '');
    btn.textContent = cat.label;
    btn.onclick = () => setCategory(cat.value);
    nav.appendChild(btn);
  });
}

function setCategory(val) {
  currentCategory = val;
  renderCategories();
  renderProducts();
}

function hasSizes(p) {
  return p.s !== null || p.m !== null || p.l !== null || p.xl !== null;
}

function getSizeList(p) {
  const list = [];
  if (p.s !== null && p.s !== '') list.push({ key: 'S', price: parseFloat(p.s) });
  if (p.m !== null && p.m !== '') list.push({ key: 'M', price: parseFloat(p.m) });
  if (p.l !== null && p.l !== '') list.push({ key: 'L', price: parseFloat(p.l) });
  if (p.xl !== null && p.xl !== '') list.push({ key: 'XL', price: parseFloat(p.xl) });
  return list;
}

function getProductMinPrice(p) {
  if (!hasSizes(p)) return parseFloat(p.price) || 0;
  const sizes = getSizeList(p);
  if (!sizes.length) return parseFloat(p.price) || 0;
  return Math.min(...sizes.map(s => s.price));
}

function getSelectedSizePrice(p, sizeKey) {
  const map = { S: p.s, M: p.m, L: p.l, XL: p.xl };
  return parseFloat(map[sizeKey]) || 0;
}

function sortProducts(list) {
  const copy = [...list];
  if (sortMode === 'name-asc') return copy.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  if (sortMode === 'name-desc') return copy.sort((a, b) => b.name.localeCompare(a.name, 'ar'));
  if (sortMode === 'price-asc') return copy.sort((a, b) => getProductMinPrice(a) - getProductMinPrice(b));
  if (sortMode === 'price-desc') return copy.sort((a, b) => getProductMinPrice(b) - getProductMinPrice(a));
  if (sortMode === 'category') return copy.sort((a, b) => (a.category || '').localeCompare(b.category || '', 'ar'));
  return copy;
}

function renderProducts() {
  const grid = document.getElementById('productsGrid');
  const noEl = document.getElementById('noProducts');
  grid.innerHTML = '';
  selectedSizesMap = {};

  let filtered = currentCategory === 'all'
    ? allProducts
    : allProducts.filter(p => p.category === currentCategory);

  filtered = sortProducts(filtered);

  if (filtered.length === 0) {
    noEl.classList.remove('hidden');
    return;
  }

  noEl.classList.add('hidden');

  filtered.forEach((product, idx) => {
    const card = buildProductCard(product);
    card.style.animationDelay = `${idx * 0.05}s`;
    grid.appendChild(card);
  });
}

function buildProductCard(product) {
  const card = document.createElement('div');
  card.className = 'product-card';

  const sizes = hasSizes(product) ? getSizeList(product) : [];
  const inCart = cart.some(c => c.product.id === product.id);

  let topHtml = `<div class="card-top">
    <span class="cat-badge"><i class="fas fa-tag"></i> ${product.category || ''}</span>
  </div>`;

  let bodyHtml = `<div class="card-body">
    <div class="product-name">${product.name}</div>`;

  if (product.ingredients) {
    bodyHtml += `<div class="product-ingredients">
      <i class="fas fa-pepper-hot"></i>
      <span>${product.ingredients}</span>
    </div>`;
  }

  if (product.notes) {
    bodyHtml += `<div class="product-notes-badge">
      <i class="fas fa-circle-info"></i>
      ${product.notes}
    </div>`;
  }

  if (sizes.length > 0) {
    bodyHtml += `<div class="sizes-grid" id="szgrid-${product.id}">`;
    sizes.forEach(sz => {
      bodyHtml += `<div class="size-chip" data-product="${product.id}" data-size="${sz.key}" onclick="selectSize('${product.id}', '${sz.key}', this)">
        <span class="sz-label">${sz.key}</span>
        <span class="sz-price">${sz.price} ج</span>
      </div>`;
    });
    bodyHtml += `</div>`;
  } else {
    bodyHtml += `<div class="single-price-wrap">
      <span class="single-price">${product.price}</span>
      <span class="price-unit">ج.م</span>
    </div>`;
  }

  const addedContent = inCart
    ? `<i class="fas fa-check"></i> في السلة`
    : `<i class="fas fa-plus"></i> أضف للسلة`;

  bodyHtml += `<button class="add-to-cart-btn ${inCart ? 'added' : ''}" id="addbtn-${product.id}" onclick="addToCart('${product.id}')">
    ${addedContent}
  </button></div>`;

  card.innerHTML = topHtml + bodyHtml;
  return card;
}

function selectSize(productId, sizeKey, el) {
  const grid = document.getElementById(`szgrid-${productId}`);
  if (!grid) return;
  grid.querySelectorAll('.size-chip').forEach(c => c.classList.remove('selected'));
  el.classList.add('selected');
  selectedSizesMap[productId] = sizeKey;
}

function addToCart(productId) {
  const product = allProducts.find(p => p.id === productId);
  if (!product) return;

  if (hasSizes(product)) {
    const chosen = selectedSizesMap[productId];
    if (!chosen) {
      showToast('اختار الحجم الأول من الكارت', 'warn');
      const grid = document.getElementById(`szgrid-${productId}`);
      if (grid) {
        grid.style.animation = 'none';
        grid.offsetHeight;
        grid.style.animation = 'shake 0.4s ease';
      }
      return;
    }

    const existing = cart.find(c => c.product.id === productId && c.selectedSize === chosen);
    if (existing) {
      existing.qty++;
      showToast(`زودنا ${product.name} (${chosen})`, 'info');
    } else {
      cart.push({ product, selectedSize: chosen, qty: 1 });
      showToast(`تم إضافة ${product.name} (${chosen})`, 'success');
    }
  } else {
    const existing = cart.find(c => c.product.id === productId && !c.selectedSize);
    if (existing) {
      existing.qty++;
      showToast(`زودنا ${product.name}`, 'info');
    } else {
      cart.push({ product, selectedSize: null, qty: 1 });
      showToast(`تم إضافة ${product.name}`, 'success');
    }
  }

  updateCartFab();
  refreshAddButtons();
}

function refreshAddButtons() {
  allProducts.forEach(p => {
    const btn = document.getElementById(`addbtn-${p.id}`);
    if (!btn) return;
    const inCart = cart.some(c => c.product.id === p.id);
    btn.className = `add-to-cart-btn ${inCart ? 'added' : ''}`;
    btn.innerHTML = inCart
      ? `<i class="fas fa-check"></i> في السلة`
      : `<i class="fas fa-plus"></i> أضف للسلة`;
  });
}

function updateCartFab() {
  const fab = document.getElementById('cartFab');
  const badge = document.getElementById('fabBadge');
  const total = cart.reduce((s, c) => s + c.qty, 0);
  if (total === 0) {
    fab.classList.add('hidden');
  } else {
    fab.classList.remove('hidden');
    badge.textContent = total;
  }
}

function calcCartItemPrice(entry) {
  if (!hasSizes(entry.product)) return parseFloat(entry.product.price) || 0;
  if (!entry.selectedSize) return 0;
  return getSelectedSizePrice(entry.product, entry.selectedSize);
}

function calcCartTotal() {
  return cart.reduce((sum, entry) => sum + calcCartItemPrice(entry) * entry.qty, 0);
}

function openCartModal() {
  if (!isEditMode) {
    document.getElementById('cartModalTitle').textContent = 'سلتك';
    document.getElementById('confirmBtnTxt').textContent = 'تأكيد الطلب';
  }
  document.getElementById('tableNumInCart').textContent = selectedTable || '—';
  renderCartList();
  updateGrandTotal();
  document.getElementById('cartOverlay').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeCartModal() {
  document.getElementById('cartOverlay').classList.add('hidden');
  document.body.style.overflow = '';
  document.getElementById('formMsg').className = 'form-msg hidden';
  if (isEditMode) {
    isEditMode = false;
    editOrderId = null;
  }
}

function renderCartList() {
  const listEl = document.getElementById('cartItemsList');
  listEl.innerHTML = '';

  if (cart.length === 0) {
    listEl.innerHTML = `<div class="cart-empty-msg">
      <i class="fas fa-basket-shopping"></i>
      <span>السلة فاضية، أضف أصناف من القائمة</span>
    </div>`;
    updateGrandTotal();
    return;
  }

  cart.forEach((entry, idx) => {
    const itemEl = document.createElement('div');
    itemEl.className = 'cart-item';

    const pricePerUnit = calcCartItemPrice(entry);
    const lineTotal = pricePerUnit * entry.qty;

    let sizesHtml = '';
    if (hasSizes(entry.product)) {
      const sizes = getSizeList(entry.product);
      sizesHtml = `<div class="cart-sizes-row">` +
        sizes.map(sz => `
          <button class="cart-sz-btn ${entry.selectedSize === sz.key ? 'sel' : ''}"
            onclick="setCartSize(${idx}, '${sz.key}')">
            ${sz.key} — ${sz.price} ج
          </button>
        `).join('') +
        `</div>`;
    }

    const priceDisplay = entry.selectedSize || !hasSizes(entry.product)
      ? `<span>السعر: </span><strong>${lineTotal} ج.م</strong>`
      : `<span style="color:var(--danger)">اختار الحجم الأول</span>`;

    itemEl.innerHTML = `
      <div class="cart-item-header">
        <span class="cart-item-name">${entry.product.name}</span>
        <button class="remove-item-btn" onclick="removeFromCart(${idx})">
          <i class="fas fa-trash"></i>
        </button>
      </div>
      <div class="cart-item-cat"><i class="fas fa-folder"></i> ${entry.product.category}</div>
      ${sizesHtml}
      <div class="cart-item-price">${priceDisplay}</div>
      <div class="qty-row">
        <span class="qty-label">الكمية</span>
        <div class="qty-controls">
          <button class="qty-btn" onclick="updateQty(${idx}, -1)">
            <i class="fas fa-minus" style="font-size:11px"></i>
          </button>
          <span class="qty-value">${entry.qty}</span>
          <button class="qty-btn" onclick="updateQty(${idx}, 1)">
            <i class="fas fa-plus" style="font-size:11px"></i>
          </button>
        </div>
        ${pricePerUnit > 0 ? `<span style="font-size:11px;color:var(--text-muted)">× ${pricePerUnit} ج</span>` : ''}
      </div>
    `;

    listEl.appendChild(itemEl);
  });

  updateGrandTotal();
}

function setCartSize(idx, sizeKey) {
  cart[idx].selectedSize = sizeKey;
  renderCartList();
}

function removeFromCart(idx) {
  const name = cart[idx].product.name;
  cart.splice(idx, 1);
  renderCartList();
  updateCartFab();
  refreshAddButtons();
  showToast(`تم حذف ${name}`, 'info');
  if (cart.length === 0 && isEditMode) closeCartModal();
}

function updateQty(idx, delta) {
  cart[idx].qty = Math.max(1, cart[idx].qty + delta);
  renderCartList();
}

function updateGrandTotal() {
  document.getElementById('orderGrandTotal').textContent = `${calcCartTotal()} ج.م`;
}

function showFormMsg(msg, type = 'error') {
  const el = document.getElementById('formMsg');
  const icons = { error: 'fa-circle-xmark', success: 'fa-circle-check', warn: 'fa-triangle-exclamation' };
  el.className = `form-msg ${type}`;
  el.innerHTML = `<i class="fas ${icons[type] || 'fa-circle-info'}"></i> ${msg}`;
}

async function handleSubmitOrder() {
  if (isSubmitting) return;

  if (!selectedTable) {
    showFormMsg('اختار الطاولة الأول');
    return;
  }

  if (cart.length === 0) {
    showFormMsg('السلة فاضية، أضف أصناف الأول');
    return;
  }

  for (let i = 0; i < cart.length; i++) {
    if (hasSizes(cart[i].product) && !cart[i].selectedSize) {
      showFormMsg(`اختار الحجم لـ "${cart[i].product.name}" الأول`);
      return;
    }
  }

  const notes = document.getElementById('fNotes').value.trim();

  const productsid = cart.map(c => c.product.id);
  const productsnum = cart.map(c => String(c.qty));
  const size = cart.map(c => c.selectedSize || '');
  const total = calcCartTotal();
  const orderId = isEditMode ? editOrderId : generateOrderId();

  isSubmitting = true;
  const confirmBtn = document.getElementById('confirmBtn');
  confirmBtn.disabled = true;
  confirmBtn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> جارٍ الإرسال...`;

  try {
    const action = isEditMode ? 'editTableOrder' : 'submitTableOrder';
    await apiGet(action, {
      id: orderId,
      tablesnum: String(selectedTable),
      notes,
      productsid: productsid.join('|'),
      productsnum: productsnum.join('|'),
      size: size.join('|'),
      total: String(total),
    });

    if (!isEditMode) {
      localStorage.setItem(STORAGE_ORDER_KEY, orderId);
      document.getElementById('trackBtn').classList.remove('hidden');
    }

    showFormMsg(isEditMode ? 'تم حفظ التعديلات بنجاح' : 'تم استلام طلبك بنجاح', 'success');

    const wasEdit = isEditMode;
    isEditMode = false;
    editOrderId = null;

    setTimeout(() => {
      closeCartModal();
      openTracking(orderId);
      if (!wasEdit) {
        cart = [];
        updateCartFab();
        refreshAddButtons();
      }
    }, 900);

  } catch (err) {
    showFormMsg(err.message || 'حدث خطأ أثناء الإرسال، حاول تاني');
  } finally {
    isSubmitting = false;
    confirmBtn.disabled = false;
    confirmBtn.innerHTML = `<i class="fas fa-paper-plane"></i><span id="confirmBtnTxt">${isEditMode ? 'حفظ التعديلات' : 'تأكيد الطلب'}</span>`;
  }
}

function openTracking(orderId) {
  document.getElementById('trackOverlay').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  loadTrackingData(orderId);
  startPolling(orderId);
}

function closeTracking() {
  document.getElementById('trackOverlay').classList.add('hidden');
  document.body.style.overflow = '';
  stopPolling();
}

function startPolling(orderId) {
  stopPolling();
  pollingTimer = setInterval(() => loadTrackingData(orderId), POLL_INTERVAL_MS);
}

function stopPolling() {
  if (pollingTimer) { clearInterval(pollingTimer); pollingTimer = null; }
}

async function loadTrackingData(orderId) {
  const body = document.getElementById('trackBody');

  if (!trackingOrderData) {
    body.innerHTML = `<div class="track-loading">
      <i class="fas fa-spinner fa-spin"></i>
      جارٍ تحميل الطلب...
    </div>`;
  }

  try {
    const data = await apiGet('getTableOrder', { id: orderId });
    trackingOrderData = data;
    renderTrackingView(data);

    if (data.condition === 'do') {
      stopPolling();
      localStorage.removeItem(STORAGE_ORDER_KEY);
      document.getElementById('trackBtn').classList.add('hidden');
    }
  } catch (err) {
    if (!trackingOrderData) {
      body.innerHTML = `<div class="track-loading">
        <i class="fas fa-triangle-exclamation" style="color:var(--danger)"></i>
        ${err.message || 'تعذّر تحميل الطلب'}
      </div>`;
    } else {
      showToast('فشل تحديث الحالة', 'warn');
    }
  }
}

const TABLE_STATUS_STEPS = [
  { key: 'pe', label: 'التحضير',    icon: 'fa-clock' },
  { key: 'co', label: 'الطهي',      icon: 'fa-fire-burner' },
  { key: 'do', label: 'تم التقديم', icon: 'fa-circle-check' },
];

function renderTrackingView(order) {
  const body = document.getElementById('trackBody');
  const currentStepIdx = TABLE_STATUS_STEPS.findIndex(s => s.key === order.condition);

  let stepperHtml = `<div class="status-stepper">`;
  TABLE_STATUS_STEPS.forEach((step, idx) => {
    let cls = 'status-step';
    if (idx < currentStepIdx) cls += ' done';
    if (idx === currentStepIdx) cls += ' active';
    stepperHtml += `<div class="${cls}">
      <div class="step-circle"><i class="fas ${step.icon}"></i></div>
      <span class="step-label">${step.label}</span>
    </div>`;
  });
  stepperHtml += `</div>`;

  const productsids = Array.isArray(order.productsid) ? order.productsid : String(order.productsid || '').split('|').filter(Boolean);
  const productsnums = Array.isArray(order.productsnum) ? order.productsnum : String(order.productsnum || '').split('|').filter(Boolean);
  const sizes = Array.isArray(order.size) ? order.size : String(order.size || '').split('|');

  let invoiceItems = '';
  let computedTotal = 0;

  productsids.forEach((pid, i) => {
    const prod = allProducts.find(p => p.id === String(pid));
    const qty = parseInt(productsnums[i]) || 1;
    const sizeKey = sizes[i] || '';
    let unitPrice = 0;

    if (prod) {
      if (sizeKey && hasSizes(prod)) {
        unitPrice = getSelectedSizePrice(prod, sizeKey);
      } else {
        unitPrice = parseFloat(prod.price) || 0;
      }
    }

    const lineTotal = unitPrice * qty;
    computedTotal += lineTotal;

    const prodName = prod ? prod.name : `منتج (${pid})`;
    const metaParts = [];
    if (qty > 1) metaParts.push(`الكمية: ${qty}`);
    if (sizeKey) metaParts.push(`الحجم: ${sizeKey}`);

    invoiceItems += `<div class="invoice-item">
      <div class="inv-item-left">
        <span class="inv-item-name">${prodName}</span>
        ${metaParts.length ? `<span class="inv-item-meta">${metaParts.join(' | ')}</span>` : ''}
      </div>
      <span class="inv-item-price">${lineTotal || unitPrice} ج.م</span>
    </div>`;
  });

  const totalDisplay = parseFloat(order.total) || computedTotal;

  const tableNum = order.tablesnum || selectedTable || '—';

  let actionsHtml = '';
  if (order.condition === 'pe') {
    actionsHtml = `<div class="track-actions">
      <button class="edit-order-btn" onclick="startEditOrder()">
        <i class="fas fa-pen-to-square"></i> تعديل الطلب
      </button>
    </div>`;
  } else if (order.condition !== 'do') {
    actionsHtml = `<div class="track-actions">
      <a class="call-restaurant-btn" href="">
        <i class="fa-solid fa-fire-flame-curved"></i> طلبك علنار
      </a>
    </div>
    <p style="font-size:12px;color:var(--text-muted);text-align:center">
      الطلب قيد الطهي — للتعديل اطلب المساعدة من احد الموظفين
    </p>`;
  }

  let doneBanner = '';
  if (order.condition === 'do') {
    doneBanner = `<div class="delivered-banner">
      <i class="fas fa-circle-check"></i>
      <h3>طلبك جاهز!</h3>
      <p>استمتع بوجبتك الشهية</p>
      <button class="new-order-btn" onclick="clearAndClose()">
        <i class="fas fa-plus"></i> طلب جديد
      </button>
    </div>`;
  }

  let notesHtml = '';
  if (order.notes) {
    notesHtml = `<div class="track-info-cell" style="grid-column:1/-1">
      <span class="info-cell-label"><i class="fas fa-note-sticky"></i> ملحوظات</span>
      <span class="info-cell-val">${order.notes}</span>
    </div>`;
  }

  body.innerHTML = `<div class="track-content">
    <div class="track-id-bar">
      <span class="track-id-label"><i class="fas fa-hashtag"></i> رقم الطلب</span>
      <span class="track-id-val">${order.id}</span>
    </div>

    <div class="track-table-badge">
      <i class="fas fa-chair"></i>
      <span>طاولة رقم <strong>${tableNum}</strong></span>
    </div>

    ${stepperHtml}
    ${doneBanner}

    <div class="invoice-section">
      <div class="invoice-title">
        <i class="fas fa-list-check"></i>
        تفاصيل الطلب
      </div>
      <div class="invoice-items">${invoiceItems}</div>
      <div class="invoice-total-row">
        <span class="inv-total-label">الإجمالي</span>
        <span class="inv-total-val">${totalDisplay} ج.م</span>
      </div>
    </div>

    ${notesHtml ? `<div class="track-info-grid">${notesHtml}</div>` : ''}

    ${actionsHtml}

    <button class="refresh-track-btn" onclick="loadTrackingData('${order.id}')">
      <i class="fas fa-rotate-right"></i>
      تحديث الحالة
    </button>
  </div>`;
}

function startEditOrder() {
  if (!trackingOrderData) return;
  const order = trackingOrderData;

  if (order.condition !== 'pe') {
    showToast('لا يمكن التعديل الآن، اتصل بالمطعم', 'warn');
    return;
  }

  const productsids = Array.isArray(order.productsid) ? order.productsid : String(order.productsid || '').split('|').filter(Boolean);
  const productsnums = Array.isArray(order.productsnum) ? order.productsnum : String(order.productsnum || '').split('|').filter(Boolean);
  const sizes = Array.isArray(order.size) ? order.size : String(order.size || '').split('|');

  cart = [];
  productsids.forEach((pid, i) => {
    const prod = allProducts.find(p => p.id === String(pid));
    if (!prod) return;
    cart.push({
      product: prod,
      selectedSize: sizes[i] || null,
      qty: parseInt(productsnums[i]) || 1,
    });
  });

  if (order.notes) {
    document.getElementById('fNotes').value = order.notes;
  }

  isEditMode = true;
  editOrderId = order.id;
  document.getElementById('cartModalTitle').textContent = 'تعديل الطلب';
  document.getElementById('confirmBtnTxt').textContent = 'حفظ التعديلات';

  closeTracking();
  openCartModal();
}

function clearAndClose() {
  cart = [];
  updateCartFab();
  refreshAddButtons();
  trackingOrderData = null;
  closeTracking();
  localStorage.removeItem(STORAGE_ORDER_KEY);
  document.getElementById('trackBtn').classList.add('hidden');
  showToast('يمكنك الطلب من جديد', 'success');
}

function showToast(msg, type = 'info') {
  const wrap = document.getElementById('toastsWrap');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  const icons = {
    success: 'fa-circle-check',
    error: 'fa-circle-xmark',
    warn: 'fa-triangle-exclamation',
    info: 'fa-circle-info',
  };

  toast.innerHTML = `<i class="fas ${icons[type] || 'fa-circle-info'}"></i> ${msg}`;
  wrap.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('toast-out');
    setTimeout(() => toast.remove(), 200);
  }, 3000);
}

document.head.insertAdjacentHTML('beforeend', `<style>
@keyframes shake {
  0%,100% { transform: translateX(0); }
  20% { transform: translateX(-6px); }
  40% { transform: translateX(6px); }
  60% { transform: translateX(-4px); }
  80% { transform: translateX(4px); }
}
</style>`);

initApp();