import { createContext, useContext, useEffect, useState } from 'react';
import { PortalApi } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [account, setAccount] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('na_portal_token');
    if (!token) {
      setLoading(false);
      return;
    }
    PortalApi.me()
      .then((data) => setAccount(data.account))
      .catch(() => {
        localStorage.removeItem('na_portal_token');
        setAccount(null);
      })
      .finally(() => setLoading(false));
  }, []);

  async function login(identifier, password) {
    const data = await PortalApi.login(identifier, password);
    localStorage.setItem('na_portal_token', data.token);
    setAccount(data.account);
    return data.account;
  }

  function logout() {
    localStorage.removeItem('na_portal_token');
    setAccount(null);
  }

  function refreshAccount(next) {
    setAccount(next);
  }

  return (
    <AuthContext.Provider value={{ account, loading, login, logout, refreshAccount }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
