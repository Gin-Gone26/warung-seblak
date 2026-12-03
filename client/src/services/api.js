const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const BACKEND_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

export function getAssetUrl(pathOrUrl) {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${BACKEND_ORIGIN}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

async function request(endpoint, { method = 'GET', body = null, token = null } = {}) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const headers = {};

  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${endpoint}`, {
    method,
    headers,
    body: body ? (isFormData ? body : JSON.stringify(body)) : null,
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.message || 'Terjadi kesalahan pada server');
  }

  return data;
}

export const publicApi = {
  getCatalog: () => request('/catalog'),
  getPaymentSettings: () => request('/payment-settings'),
  createOrder: (payload) => request('/orders', { method: 'POST', body: payload }),
  trackOrder: (code) => request(`/orders/track/${encodeURIComponent(code)}`),
  uploadPaymentProof: (code, formData) =>
    request(`/orders/${encodeURIComponent(code)}/payment-proof`, {
      method: 'POST',
      body: formData,
    }),
};

export const adminApi = {
  login: (credentials) => request('/admin/login', { method: 'POST', body: credentials }),
  getPaymentSettings: (token) => request('/admin/payment-settings', { token }),
  updatePaymentSettings: (token, payload) =>
    request('/admin/payment-settings', { method: 'PUT', body: payload, token }),
  getOrders: (token, status = 'ALL') =>
    request(`/admin/orders?status=${encodeURIComponent(status)}`, { token }),
getRecap(token, period = 'daily', onlyPaid = false, startDate = '', endDate = '') {
    const params = new URLSearchParams({
      period,
      onlyPaid: String(Boolean(onlyPaid)),
    });
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    return request(`/admin/recap?${params.toString()}`, { token });
  },
  updateOrderStatus: (token, orderId, payload) =>
    request(`/admin/orders/${orderId}/status`, { method: 'PATCH', body: payload, token }),
  updateOrderPayment: (token, orderId, payload) =>
    request(`/admin/orders/${orderId}/payment`, { method: 'PATCH', body: payload, token }),
  getCatalog: (token) => request('/admin/catalog', { token }),
  createMenu: (token, payload) =>
    request('/admin/menus', { method: 'POST', body: payload, token }),
  updateMenu: (token, menuId, payload) =>
    request(`/admin/menus/${menuId}`, { method: 'PUT', body: payload, token }),
  deleteMenu: (token, menuId) =>
    request(`/admin/menus/${menuId}`, { method: 'DELETE', token }),
  toggleMenu: (token, menuId) =>
    request(`/admin/menus/${menuId}/toggle`, { method: 'PATCH', token }),
  createTopping: (token, payload) =>
    request('/admin/toppings', { method: 'POST', body: payload, token }),
  updateTopping: (token, toppingId, payload) =>
    request(`/admin/toppings/${toppingId}`, { method: 'PUT', body: payload, token }),
  deleteTopping: (token, toppingId) =>
    request(`/admin/toppings/${toppingId}`, { method: 'DELETE', token }),
  toggleTopping: (token, toppingId) =>
    request(`/admin/toppings/${toppingId}/toggle`, { method: 'PATCH', token }),
  updateToppingStock: (token, toppingId, payload) =>
    request(`/admin/toppings/${toppingId}/stock`, { method: 'PATCH', body: payload, token }),
  resetDailyStocks: (token) =>
    request('/admin/toppings/reset-daily-stock', { method: 'POST', token }),
};