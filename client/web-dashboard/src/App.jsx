import { useState } from 'react';
import { Moon, Sun, Play, PlugZap, LogOut, Router } from 'lucide-react';
import { useTheme } from './context/ThemeContext.jsx';
import { useSession } from './context/SessionContext.jsx';
import { DIAGNOSTIC_COMMANDS } from './config/events.js';

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const {
    connected,
    session,
    statusMessage,
    results,
    auditFeed,
    joinSession,
    runCommand,
    requestRouterLogin,
    pushRouterConfig,
    endSession,
  } = useSession();

  const [sessionCodeInput, setSessionCodeInput] = useState('');
  const [joinError, setJoinError] = useState('');

  const [loginForm, setLoginForm] = useState({
    gatewayIp: '192.168.0.1',
    username: 'admin',
    password: '',
  });

  const [setupForm, setSetupForm] = useState({
    routerBrand: 'TP-Link',
    pppoeUsername: '',
    pppoePassword: '',
    wifiSsid: '',
    wifiPassword: '',
  });

  const handleJoin = async (e) => {
    e.preventDefault();
    setJoinError('');
    const res = await joinSession(sessionCodeInput);
    if (!res?.ok) {
      setJoinError(res?.error || 'Could not join session');
    }
  };

  const handleRouterLogin = (e) => {
    e.preventDefault();
    requestRouterLogin(loginForm);
    setLoginForm((prev) => ({ ...prev, password: '' }));
  };

  const handlePushSetup = (e) => {
    e.preventDefault();
    pushRouterConfig(setupForm);
    setSetupForm((prev) => ({ ...prev, pppoePassword: '', wifiPassword: '' }));
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1>ISP Remote Router Support</h1>
          <small style={{ color: 'var(--text-secondary)' }}>{statusMessage}</small>
        </div>
        <div className="row">
          <span className={`badge ${connected ? 'badge-success' : ''}`}>
            {connected ? 'Server Online' : 'Server Offline'}
          </span>
          <button className="btn btn-secondary" onClick={toggleTheme}>
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>
      </header>

      <section className="card" style={{ marginBottom: 16 }}>
        <h2>1. Connect to Customer Session</h2>
        {!session ? (
          <form onSubmit={handleJoin} className="row">
            <input
              style={{ maxWidth: 240 }}
              placeholder="6-digit Session Code"
              value={sessionCodeInput}
              onChange={(e) => setSessionCodeInput(e.target.value)}
              maxLength={6}
              required
            />
            <button type="submit" className="btn">
              <PlugZap size={15} /> Join Session
            </button>
            {joinError && (
              <span style={{ color: 'var(--danger)', fontSize: 13 }}>{joinError}</span>
            )}
          </form>
        ) : (
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row">
              <span className="badge badge-success">Code: {session.sessionCode}</span>
              <span className="badge">Type: {session.type}</span>
              <span className="badge">Gateway: {session.gatewayIp || 'Detecting...'}</span>
            </div>
            <button className="btn btn-danger" onClick={endSession}>
              <LogOut size={15} /> End Session
            </button>
          </div>
        )}
      </section>

      <div className="grid-2">
        <section className="card">
          <h2>2. Remote Router Login (via Customer App)</h2>
          <form onSubmit={handleRouterLogin}>
            <div className="field">
              <label>Router Gateway IP</label>
              <input
                value={loginForm.gatewayIp}
                onChange={(e) => setLoginForm({ ...loginForm, gatewayIp: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label>Admin Username</label>
              <input
                value={loginForm.username}
                onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label>Admin Password (DB-তে সেভ হবে না)</label>
              <input
                type="password"
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
              />
            </div>
            <button type="submit" className="btn" disabled={!session}>
              <Router size={15} /> Send Login Request
            </button>
          </form>
        </section>

        <section className="card">
          <h2>3. New Router Setup Push</h2>
          <form onSubmit={handlePushSetup}>
            <div className="field">
              <label>Router Brand</label>
              <select
                value={setupForm.routerBrand}
                onChange={(e) => setSetupForm({ ...setupForm, routerBrand: e.target.value })}
              >
                <option value="TP-Link">TP-Link</option>
                <option value="Tenda">Tenda</option>
                <option value="Mercusys">Mercusys</option>
                <option value="Xiaomi">Xiaomi</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="field">
              <label>PPPoE Username</label>
              <input
                value={setupForm.pppoeUsername}
                onChange={(e) => setSetupForm({ ...setupForm, pppoeUsername: e.target.value })}
              />
            </div>
            <div className="field">
              <label>PPPoE Password</label>
              <input
                type="password"
                value={setupForm.pppoePassword}
                onChange={(e) => setSetupForm({ ...setupForm, pppoePassword: e.target.value })}
              />
            </div>
            <div className="field">
              <label>New Wi-Fi Name (SSID)</label>
              <input
                value={setupForm.wifiSsid}
                onChange={(e) => setSetupForm({ ...setupForm, wifiSsid: e.target.value })}
              />
            </div>
            <div className="field">
              <label>New Wi-Fi Password</label>
              <input
                type="password"
                value={setupForm.wifiPassword}
                onChange={(e) => setSetupForm({ ...setupForm, wifiPassword: e.target.value })}
              />
            </div>
            <button type="submit" className="btn" disabled={!session}>
              Apply Setup Config
            </button>
          </form>
        </section>
      </div>

      <section className="card" style={{ marginBottom: 16 }}>
        <h2>4. Live Diagnostics</h2>
        <div className="row" style={{ marginBottom: 12 }}>
          {DIAGNOSTIC_COMMANDS.map((cmd) => (
            <button
              key={cmd.id}
              className="btn btn-secondary"
              disabled={!session}
              onClick={() => runCommand(cmd.id)}
            >
              <Play size={14} /> {cmd.label}
            </button>
          ))}
        </div>
        {Object.keys(results).length > 0 && (
          <div className="log-box">
            <pre>{JSON.stringify(results, null, 2)}</pre>
          </div>
        )}
      </section>

      <section className="card">
        <h2>5. Live Audit & Debug Feed</h2>
        <div className="log-box">
          {auditFeed.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)' }}>No events yet.</p>
          ) : (
            auditFeed.map((item) => (
              <div className="log-item" key={item.id}>
                <strong>[{item.time}] {item.title}</strong>
                {item.detail && <div>{JSON.stringify(item.detail)}</div>}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}