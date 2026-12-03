import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import CartDrawer from './components/public/CartDrawer';
import Navbar from './components/public/Navbar';
import { CartProvider } from './context/CartContext';
import AdminDashboardPage from './pages/admin/AdminDashboardPage';
import AdminLoginPage from './pages/admin/AdminLoginPage';
import HomePage from './pages/public/HomePage';
import TrackOrderPage from './pages/public/TrackOrderPage';

export default function App() {
  const [cartOpen, setCartOpen] = useState(false);

  return (
    <BrowserRouter>
      <CartProvider>
        <div className="min-h-screen bg-zinc-50 text-zinc-900">
          <Navbar onOpenCart={() => setCartOpen(true)} />
          <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />

          <Routes>
            <Route path="/" element={<HomePage onOpenCart={() => setCartOpen(true)} />} />
            <Route path="/track" element={<TrackOrderPage />} />
            <Route path="/track/:code" element={<TrackOrderPage />} />
            <Route path="/admin" element={<AdminLoginPage />} />
            <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </CartProvider>
    </BrowserRouter>
  );
}