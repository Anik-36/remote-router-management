import { useState } from 'react';
import { Moon, Sun, Play, PlugZap, LogOut, Router, Eye, EyeOff, RefreshCw, ExternalLink } from 'lucide-react';
import { useTheme } from './context/ThemeContext.jsx';
import { useSession } from './context/SessionContext.jsx';
import { DIAGNOSTIC_COMMANDS } from './config/events.js';

function PasswordInput({ value, onChange, placeholder = '' }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        style={{ flex: 1 }}
      />
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        title={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}

function ThemeToggle({ theme, onToggle }) {
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      onClick={onToggle}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        padding: '4px 10px 4px 6px',
        borderRadius: 999,
        border: '1px solid var(--border, #CBD5E1)',
        background: isDark ? '#0EA5E9' : '#E2E8F0',
        color: isDark ? '#FFFFFF' : '#0F172A',
        cursor: 'pointer',
        fontWeight: 600,
        fontSize: 12,
      }}
    >
      <span
        style={{
          width: 22,
          height: 22,
          borderRadius: '50%',
          background: '#FFFFFF',
          color: '#0F172A',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {isDark ? <Moon size={13} /> : <Sun size={13} />}
      </span>
      {isDark ? 'Dark' : 'Light'}
    </button>
  );
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const {
    connected,
    session,
    statusMessage,
    routerLoginState,
    routerSnapshot,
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
    requireUsername: false,
    username: '',
    password: '',
  });

  const [setupForm, setSetupForm] = useState({
    pppoeUsername: '',
    pppoePassword: '',
    wifiSsid: '',
    wifiPassword: '',
  });

  const netInfo = results.GET_NETWORK_INFO;
  const pingRouter = results.RUN_PING_GATEWAY;
  const pingInternet = results.RUN_PING_INTERNET;
  const speedTest = results.RUN_SPEED_TEST;
  const deviceScan = results.SCAN_DEVICES;

  const routerDevice = deviceScan?.devices?.find((d) => d.role === 'ROUTER' || d.ip === deviceScan?.gatewayIp);
  const clientDevices = deviceScan?.devices?.filter((d) => d.role !== 'ROUTER' && d.ip !== deviceScan?.gatewayIp) || [];

  const handleJoin = async (e) => {
    e.preventDefault();
    setJoinError('');
    const res = await joinSession(sessionCodeInput);
    if (!res?.ok) {
      setJoinError(res?.error || 'Could not join session');
    }
  };

  const handleOpenLoginPage = () => {
    runCommand('router_open_login', { gatewayIp: loginForm.gatewayIp });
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
          <ThemeToggle theme={theme} onToggle={toggleTheme} />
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
            <button type="submit" className="btn" disabled={!connected}>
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

      <section className="card" style={{ marginBottom: 16 }}>
        <h2>Live Telemetry Summary</h2>
        <div className="grid-2" style={{ marginBottom: 0 }}>
          <div className="log-box">
            <strong>Network & Phone Wi-Fi Band</strong>
            <div>
              {netInfo
                ? `Wi-Fi: ${netInfo.wifiReady ? netInfo.wifiLocalIp || 'ON' : 'OFF'} (${netInfo.wifiHasInternet ? 'Internet' : 'No Internet'}) | Band: ${netInfo.wifiBand || 'Unknown'}${netInfo.wifiLinkSpeedMbps ? ` (${netInfo.wifiLinkSpeedMbps} Mbps link)` : ''}`
                : 'Not run yet'}
            </div>
            {netInfo && (
              <small style={{ color: 'var(--text-secondary)' }}>
                Data Setting: {netInfo.mobileDataEnabled ? 'ON' : 'OFF'} | Cellular: {netInfo.cellularReady ? 'READY' : 'INACTIVE'}
              </small>
            )}
          </div>
          <div className="log-box">
            <strong>Router Ping (ICMP LAN)</strong>
            <div>
              {pingRouter
                ? pingRouter.ok
                  ? `${pingRouter.rttMs} ms avg (min ${pingRouter.minMs} / max ${pingRouter.maxMs}, jitter ${pingRouter.jitterMs ?? '-'} ms, loss ${pingRouter.packetLossPercent}%)`
                  : `FAILED (loss ${pingRouter.packetLossPercent ?? 100}%)`
                : 'Not run yet'}
            </div>
          </div>
          <div className="log-box">
            <strong>Internet Ping (8.8.8.8 ICMP)</strong>
            <div>
              {pingInternet
                ? pingInternet.ok
                  ? `${pingInternet.rttMs} ms avg (min ${pingInternet.minMs} / max ${pingInternet.maxMs}, jitter ${pingInternet.jitterMs ?? '-'} ms, loss ${pingInternet.packetLossPercent}%)`
                  : `FAILED (loss ${pingInternet.packetLossPercent ?? 100}%)`
                : 'Not run yet'}
            </div>
          </div>
          <div className="log-box">
            <strong>Speed Test</strong>
            <div>
              {speedTest
                ? speedTest.ok
                  ? `DL: ${speedTest.approxDownloadMbps} Mbps | UL: ${speedTest.uploadMbps} Mbps${speedTest.uploadError ? ` (UL err: ${speedTest.uploadError})` : ''}${speedTest.serverPingMs ? ` | Server Ping: ${speedTest.serverPingMs} ms` : ''}`
                  : `FAILED: ${speedTest.error || 'Unknown'}`
                : 'Not run yet'}
            </div>
            {speedTest?.serverUrl && (
              <small style={{ color: 'var(--text-secondary)' }}>Server: {speedTest.serverUrl}</small>
            )}
          </div>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <h2>2. Remote Router Login & Panel Control</h2>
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
              <label className="row" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  style={{ width: 'auto' }}
                  checked={loginForm.requireUsername}
                  onChange={(e) =>
                    setLoginForm((prev) => ({
                      ...prev,
                      requireUsername: e.target.checked,
                      username: e.target.checked ? prev.username : '',
                    }))
                  }
                />
                <span>Require Username (off = Password only)</span>
              </label>
            </div>
            {loginForm.requireUsername && (
              <div className="field">
                <label>Admin Username</label>
                <input
                  value={loginForm.username}
                  onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                  required
                />
              </div>
            )}
            <div className="field">
              <label>Admin Password (stored only for active bridge)</label>
              <PasswordInput
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
              />
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-secondary" disabled={!session} onClick={handleOpenLoginPage}>
                <ExternalLink size={15} /> Open Login Page
              </button>
              <button type="submit" className="btn" disabled={!session}>
                <Router size={15} /> Auto Login & Sync Data
              </button>
            </div>
          </form>

          {routerLoginState && (
            <div className="log-box" style={{ marginTop: 12 }}>
              <strong>
                Status:{' '}
                {routerLoginState.pending
                  ? 'Logging in...'
                  : routerLoginState.ok
                    ? 'Verified (Logged In)'
                    : 'Failed'}
              </strong>
              <div>Detail: {routerLoginState.message || '-'}</div>
            </div>
          )}

          <div className="row" style={{ marginTop: 12, flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="btn btn-secondary" disabled={!session} onClick={() => runCommand('router_refresh_snapshot')}>
              <RefreshCw size={14} /> Refresh Data
            </button>
            <button type="button" className="btn btn-secondary" disabled={!session} onClick={() => runCommand('router_nav_clients')}>
              Clients / DHCP
            </button>
            <button type="button" className="btn btn-secondary" disabled={!session} onClick={() => runCommand('router_nav_wireless')}>
              Wireless / Wi-Fi
            </button>
            <button type="button" className="btn btn-secondary" disabled={!session} onClick={() => runCommand('router_nav_wan')}>
              WAN Status
            </button>
            <button type="button" className="btn btn-danger" disabled={!session} onClick={() => runCommand('router_logout')}>
              Logout Router
            </button>
          </div>

          {routerSnapshot && (
            <div className="log-box" style={{ marginTop: 12 }}>
              <strong>Router Live Snapshot ({routerSnapshot.receivedAt})</strong>
              <div>Title: {routerSnapshot.title || '-'}</div>
              <div>URL: {routerSnapshot.url || '-'}</div>
              <div>
                Extracted Clients: {routerSnapshot.clients?.length || 0}
              </div>
              {routerSnapshot.clients?.length > 0 && (
                <pre>{JSON.stringify(routerSnapshot.clients, null, 2)}</pre>
              )}
            </div>
          )}
        </section>

        <section className="card">
          <h2>3. Router Setup Push</h2>
          <form onSubmit={handlePushSetup}>
            <div className="field">
              <label>PPPoE Username</label>
              <input
                value={setupForm.pppoeUsername}
                onChange={(e) => setSetupForm({ ...setupForm, pppoeUsername: e.target.value })}
              />
            </div>
            <div className="field">
              <label>PPPoE Password</label>
              <PasswordInput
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
              <PasswordInput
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
        {deviceScan?.devices && (
          <div className="log-box" style={{ marginBottom: 12 }}>
            <div>
              <strong>Router (Gateway):</strong>{' '}
              {routerDevice ? `${routerDevice.ip} [${routerDevice.method}]` : deviceScan.gatewayIp}
            </div>
            <div style={{ marginTop: 4 }}>
              <strong>Connected Client Hosts ({clientDevices.length}):</strong>{' '}
              {clientDevices.map((d) => `${d.ip} [${d.role || d.method}]`).join(' | ') || 'None'}
            </div>
          </div>
        )}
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