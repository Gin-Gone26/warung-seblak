import { createContext, useContext, useEffect, useState } from 'react';

const CartContext = createContext(null);

const CART_STORAGE_KEY = 'seblak_cart_v1';
const TRACK_HISTORY_KEY = 'seblak_track_codes_v1';

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [recentCodes, setRecentCodes] = useState(() => {
    try {
      const saved = localStorage.getItem(TRACK_HISTORY_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  }, [items]);

  useEffect(() => {
    localStorage.setItem(TRACK_HISTORY_KEY, JSON.stringify(recentCodes));
  }, [recentCodes]);

  function addItem(newItem) {
    const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setItems((prev) => [...prev, { ...newItem, uid }]);
  }

  function updateQuantity(uid, delta) {
    setItems((prev) =>
      prev
        .map((item) => {
          if (item.uid !== uid) return item;
          const nextQty = item.quantity + delta;
          return nextQty > 0 ? { ...item, quantity: nextQty } : null;
        })
        .filter(Boolean)
    );
  }

  function removeItem(uid) {
    setItems((prev) => prev.filter((item) => item.uid !== uid));
  }

  function clearCart() {
    setItems([]);
  }

  function saveOrderCode(orderInfo) {
    setRecentCodes((prev) => {
      const filtered = prev.filter((c) => c.order_code !== orderInfo.order_code);
      return [{ ...orderInfo, savedAt: new Date().toISOString() }, ...filtered].slice(0, 8);
    });
  }

  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const estimatedTotal = items.reduce((sum, item) => sum + item.estimatedUnitPrice * item.quantity, 0);

  return (
    <CartContext.Provider
      value={{
        items,
        totalCount,
        estimatedTotal,
        recentCodes,
        addItem,
        updateQuantity,
        removeItem,
        clearCart,
        saveOrderCode,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}