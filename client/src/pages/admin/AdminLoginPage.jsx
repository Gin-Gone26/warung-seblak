import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminApi } from '../../services/api';

export default function AdminLoginPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleLogin(e) {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);

    try {
      const data = await adminApi.login({ username, password });
      localStorage.setItem('seblak_admin_token', data.token);
      localStorage.setItem('seblak_admin_name', data.admin?.name || 'Admin');
      navigate('/admin/dashboard');
    } catch (err) {
      setErrorMsg(err.message || 'Login gagal');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[75vh] max-w-md items-center px-4">
      <form
        onSubmit={handleLogin}
        className="w-full rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm"
      >
        <h1 className="text-xl font-extrabold text-zinc-900">Login Admin Warung</h1>
        <p className="mt-1 text-xs text-zinc-500">
          Kelola antrean pesanan, status tracking, serta stok menu & topping.
        </p>

        {errorMsg && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
            {errorMsg}
          </div>
        )}

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-700">Username</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              className="w-full rounded-xl border border-zinc-300 px-3.5 py-2 text-sm outline-none focus:border-orange-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-700">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-zinc-300 px-3.5 py-2 text-sm outline-none focus:border-orange-500"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="mt-5 w-full rounded-xl bg-zinc-900 py-2.5 text-sm font-bold text-white hover:bg-orange-600 disabled:opacity-60"
        >
          {loading ? 'Masuk...' : 'Masuk ke Dashboard'}
        </button>
      </form>
    </main>
  );
}