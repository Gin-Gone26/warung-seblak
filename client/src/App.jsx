import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import CartDrawer from './components/public/CartDrawer';
import Navbar from './components/public/Navbar';
import { CartProvider } from './context/CartContext';
import { ThemeProvider } from './context/ThemeContext';
import AdminDashboardPage from './pages/admin/AdminDashboardPage';
import AdminLoginPage from './pages/admin/AdminLoginPage';
import HomePage from './pages/public/HomePage';
import TrackOrderPage from './pages/public/TrackOrderPage';

function AppContent() {
  const { pathname } = useLocation();
  const [cartOpen, setCartOpen] = useState(false);

  const isAdminRoute = pathname.startsWith('/admin');

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 transition-colors">
      {!isAdminRoute && <Navbar onOpenCart={() => setCartOpen(true)} />}
      {!isAdminRoute && <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />}

      <Routes>
        <Route path="/" element={<HomePage onOpenCart={() => setCartOpen(true)} />} />
        <Route path="/track" element={<TrackOrderPage />} />
        <Route path="/track/:code" element={<TrackOrderPage />} />
        <Route path="/admin" element={<AdminLoginPage />} />
        <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <CartProvider>
          <AppContent />
        </CartProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}